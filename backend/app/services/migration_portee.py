"""
Migration vers un graphe par projet (phase 3) : à lancer une fois, après le déploiement du code.

Les données déjà écrites pour les sources d'un projet étaient rattachées au graphe personnel de leur
auteur. Elles passent sous la portée du projet : relations et entités dans Neo4j, liens de contenu
entre sources, et propositions dans la base.

Ce qui n'est pas déplacé : les décisions du Critic Agent et les alias déjà enregistrés (ils ne savent
pas à quel projet ils se rapportent). Les liens entre une source de projet et une source personnelle
sont supprimés : il faut relancer le calcul des liens du projet.

Usage, dans le conteneur backend :
    python -m app.services.migration_portee               simulation : compte, n'écrit rien
    python -m app.services.migration_portee --appliquer   écrit les changements

Idempotent : une seconde exécution ne trouve plus rien à déplacer.
"""
import argparse

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.knowledge import KnowledgeProposal
from app.models.project import Project
from app.models.source import Source
from app.services import knowledge_graph as kg
from app.services.portee import de_projet

# Relations à déplacer, avec le type d'entité attendu (même schéma que ENTITES dans knowledge_graph).
COUPLES = (("USES", "Method"), ("USES", "Dataset"), ("EVALUATES", "Result"), ("MENTIONS", "Concept"))


def _compter_relations(relation: str, etiquette: str) -> str:
    return (f"MATCH (d)-[r:{relation}]->(e:{etiquette}) "
            "WHERE r.document_key IN $keys AND r.owner <> $portee RETURN count(r) AS n")


def _deplacer_relations(relation: str, etiquette: str) -> str:
    """Recopie chaque relation et son entité sous la portée du projet, puis supprime l'ancienne relation."""
    return (f"MATCH (d)-[r:{relation}]->(e:{etiquette}) "
            "WHERE r.document_key IN $keys AND r.owner <> $portee "
            f"MERGE (e2:{etiquette} {{nom_normal: e.nom_normal, owner: $portee}}) "
            "ON CREATE SET e2.nom = e.nom "
            f"MERGE (d)-[n:{relation} {{owner: $portee, location: r.location}}]->(e2) "
            "ON CREATE SET n.phrase = r.phrase, n.verification = r.verification, n.date = r.date, "
            "n.document_key = r.document_key "
            "DELETE r")


COMPTER_LIENS = ("MATCH (a:Document)-[s:SIMILAR_TO]->(b:Document) "
                 "WHERE a.cle IN $keys AND b.cle IN $keys AND s.owner <> $portee RETURN count(s) AS n")
DEPLACER_LIENS = ("MATCH (a:Document)-[s:SIMILAR_TO]->(b:Document) "
                  "WHERE a.cle IN $keys AND b.cle IN $keys AND s.owner <> $portee SET s.owner = $portee")
SUPPRIMER_LIENS_MIXTES = ("MATCH (a:Document)-[s:SIMILAR_TO]->(b:Document) "
                          "WHERE (a.cle IN $keys AND NOT b.cle IN $keys) OR (b.cle IN $keys AND NOT a.cle IN $keys) "
                          "DELETE s")
# Entités devenues orphelines après le déplacement (personnelles, sans plus aucune relation).
NETTOYER_ORPHELINES = ("MATCH (x) WHERE (x:Method OR x:Dataset OR x:Result OR x:Concept) "
                       "AND x.owner IS NOT NULL AND NOT (x.owner STARTS WITH 'projet:') AND NOT (x)--() DELETE x")


def _sources_du_projet(db: Session, projet_id: str) -> tuple[str, list[str]]:
    keys = [f"source:{s_id}" for s_id in db.scalars(select(Source.id).where(Source.project_id == projet_id)).all()]
    return de_projet(projet_id), keys


def _propositions_a_deplacer(db: Session, portee: str, keys: list[str]) -> list[KnowledgeProposal]:
    return list(db.scalars(select(KnowledgeProposal).where(
        KnowledgeProposal.document_key.in_(keys), KnowledgeProposal.user_id != portee)).all())


def _deplacer_propositions(db: Session, portee: str, keys: list[str]) -> None:
    """
    Propositions sous la portée du projet. Une proposition déjà présente sous cette portée (réextraction
    après le déploiement) est supprimée plutôt que copiée, pour respecter la contrainte d'unicité.
    """
    for p in _propositions_a_deplacer(db, portee, keys):
        existe = db.scalar(select(KnowledgeProposal.id).where(
            KnowledgeProposal.user_id == portee, KnowledgeProposal.document_key == p.document_key,
            KnowledgeProposal.entity_type == p.entity_type, KnowledgeProposal.normalized_name == p.normalized_name,
            KnowledgeProposal.location == p.location))
        if existe:
            db.delete(p)
        else:
            p.user_id = portee
        db.flush()
    db.commit()


def _appliquer_projet(db: Session, driver, projet_id: str) -> dict:
    portee, keys = _sources_du_projet(db, projet_id)
    parametres = {"keys": keys, "portee": portee}
    with driver.session() as session:
        for relation, etiquette in COUPLES:
            session.run(_deplacer_relations(relation, etiquette), parametres).consume()
        session.run(DEPLACER_LIENS, parametres).consume()
        session.run(SUPPRIMER_LIENS_MIXTES, parametres).consume()
    _deplacer_propositions(db, portee, keys)
    return {"projet": projet_id}


def plan(db: Session, driver) -> list[dict]:
    """Ce qui serait déplacé, projet par projet (lecture seule)."""
    bilan = []
    for projet in db.scalars(select(Project)).all():
        portee, keys = _sources_du_projet(db, projet.id)
        if not keys:
            continue
        parametres = {"keys": keys, "portee": portee}
        with driver.session() as session:
            relations = sum(session.run(_compter_relations(rel, lab), parametres).single()["n"] for rel, lab in COUPLES)
            liens = session.run(COMPTER_LIENS, parametres).single()["n"]
        propositions = db.scalar(select(func.count()).select_from(KnowledgeProposal).where(
            KnowledgeProposal.document_key.in_(keys), KnowledgeProposal.user_id != portee)) or 0
        bilan.append({"projet": projet.id, "titre": projet.title, "sources": len(keys),
                      "relations": relations, "liens": liens, "propositions": propositions})
    return bilan


def migrer(db: Session, driver, appliquer: bool) -> list[dict]:
    """Simule (appliquer=False) ou applique la migration, puis renvoie le bilan par projet."""
    bilan = plan(db, driver)
    if not appliquer:
        return bilan
    for ligne in bilan:
        _appliquer_projet(db, driver, ligne["projet"])
    with driver.session() as session:
        session.run(NETTOYER_ORPHELINES).consume()
    return bilan


def main() -> None:
    parser = argparse.ArgumentParser(description="Migration des graphes de projet (phase 3).")
    parser.add_argument("--appliquer", action="store_true",
                        help="écrit les changements (sans cette option, la migration est seulement simulée)")
    args = parser.parse_args()
    driver = kg.pilote()
    db = SessionLocal()
    try:
        bilan = migrer(db, driver, args.appliquer)
    finally:
        db.close()
        driver.close()
    if not bilan:
        print("Aucun projet avec des sources : rien à migrer.")
    for ligne in bilan:
        print(f"{ligne['titre']} ({ligne['sources']} sources) : {ligne['relations']} relations, "
              f"{ligne['liens']} liens, {ligne['propositions']} propositions à déplacer")
    print("Migration appliquée." if args.appliquer else "Simulation : rien n'a été écrit. Relancez avec --appliquer.")


if __name__ == "__main__":
    main()
