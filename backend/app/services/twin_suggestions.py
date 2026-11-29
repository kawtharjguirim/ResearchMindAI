"""
Suggestions du Research Twin, tirées des sources liées au projet.

Pour chaque passage utile d'une source du projet, le LLM propose des méthodes, jeux de données,
résultats, limitations ou pistes de recherche, avec la phrase exacte qui les justifie. Un contrôle
déterministe vérifie que la phrase existe dans le passage : sinon la suggestion est écartée.
Rien n'entre dans le Twin sans validation de l'utilisateur (accepter, modifier ou rejeter).
"""
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.knowledge import KnowledgeJob
from app.models.project import Project
from app.models.source import Source, SourceStatus
from app.models.twin import TwinSuggestion
from app.services import extraction
from app.services.collaboration import role_de
from app.services.knowledge_jobs import passages_source
from app.services.video import llm

logger = logging.getLogger(__name__)

SECTIONS_IA = ("method", "dataset", "result", "limitation", "gap")
PASSAGES_PAR_SOURCE = 10   # limite le temps de calcul sur CPU

SCHEMA = {
    "type": "object",
    "properties": {
        "elements": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "section": {"type": "string", "enum": list(SECTIONS_IA)},
                    "titre": {"type": "string"},
                    "description": {"type": "string"},
                    "phrase": {"type": "string"},
                },
                "required": ["section", "titre", "description", "phrase"],
            },
        }
    },
    "required": ["elements"],
}


def systeme(project: Project) -> str:
    return (
        "Tu aides un chercheur à tenir la fiche de son projet de recherche.\n"
        f"Question de recherche : {project.research_question or '(non renseignée)'}\n"
        f"Objectifs : {project.objectives.replace(chr(10), ' ; ') or '(non renseignés)'}\n"
        "Dans le passage, repère seulement les informations utiles à ce projet : method (méthode, modèle, "
        "algorithme), dataset (jeu de données), result (résultat chiffré ou constat), limitation (limite citée "
        "par les auteurs), gap (question ouverte ou piste de recherche citée dans le passage). Pour chaque "
        "élément, donne un titre court, une description fidèle en une phrase, et la phrase exacte copiée mot "
        "pour mot du passage. N'invente rien : si le passage ne contient rien d'utile, renvoie une liste vide."
    )


def verifier_extrait(phrase: str, passage: str) -> str:
    """VERIFIED si la phrase est dans le passage, NEEDS_REVIEW si elle en est très proche, REJECTED sinon."""
    p, t = extraction.normaliser(phrase), extraction.normaliser(passage)
    if not p:
        return extraction.REJECTED
    if p in t:
        return extraction.VERIFIED
    mots = set(p.split())
    couverture = len(mots & set(t.split())) / len(mots)
    return extraction.NEEDS_REVIEW if couverture >= extraction.SEUIL_PROCHE else extraction.REJECTED


def _enregistrer(db: Session, project: Project, user_id: str, source: Source, passage: dict, e: dict,
                 statut: str) -> bool:
    titre_normal = extraction.normaliser(e["titre"])[:300]
    existe = db.scalar(select(TwinSuggestion.id).where(
        TwinSuggestion.project_id == project.id, TwinSuggestion.section == e["section"],
        TwinSuggestion.normalized_title == titre_normal, TwinSuggestion.document_key == f"source:{source.id}",
        TwinSuggestion.location == passage.get("location", "")[:40],
    ))
    if existe:
        return False
    db.add(TwinSuggestion(
        project_id=project.id, user_id=user_id, section=e["section"], title=e["titre"].strip()[:300],
        normalized_title=titre_normal, description=e.get("description", "").strip()[:5000],
        document_key=f"source:{source.id}", document_title=source.title[:300],
        location=passage.get("location", "")[:40], excerpt=" ".join(e["phrase"].split()),
        verification_status=statut,
    ))
    db.flush()   # visible tout de suite pour la vérification de doublon suivante
    return True


def sources_du_projet(db: Session, project: Project) -> list[Source]:
    return list(db.scalars(select(Source).where(Source.project_id == project.id,
                                                Source.status == SourceStatus.ready)).all())


def generer(db: Session, project: Project, user_id: str, progres=None) -> dict:
    """Parcourt les sources prêtes du projet et enregistre les suggestions vérifiables."""
    a_traiter = []
    for source in sources_du_projet(db, project):
        for passage in extraction.selectionner(passages_source(db, source))[:PASSAGES_PAR_SOURCE]:
            a_traiter.append((source, passage))
    bilan = {"sources": len({s.id for s, _ in a_traiter}), "passages_lus": len(a_traiter),
             "proposees": 0, "a_relire": 0, "rejetees": 0, "doublons": 0}
    for fait, (source, passage) in enumerate(a_traiter):
        if progres:
            progres(fait, len(a_traiter))
        try:
            reponse = llm.chat([{"role": "system", "content": systeme(project)},
                                {"role": "user", "content": f"Passage :\n{passage['text']}"}], SCHEMA, etape="twin")
        except llm.OllamaIndisponible:
            raise
        except Exception:  # noqa: BLE001 : un passage mal traité ne doit pas arrêter la génération
            logger.exception("Suggestion ignorée pour un passage de %s", source.id)
            continue
        for e in reponse.get("elements", []):
            if e.get("section") not in SECTIONS_IA or not extraction.nom_utile(e.get("titre", "")):
                bilan["rejetees"] += 1
                continue
            statut = verifier_extrait(e.get("phrase", ""), passage["text"])
            if statut == extraction.REJECTED:
                bilan["rejetees"] += 1
                continue
            if _enregistrer(db, project, user_id, source, passage, e, statut):
                bilan["proposees"] += 1
                bilan["a_relire"] += statut == extraction.NEEDS_REVIEW
            else:
                bilan["doublons"] += 1
        db.commit()
    if progres:
        progres(len(a_traiter), len(a_traiter))
    return bilan


def executer(job_id: str, user_id: str, project_id: str) -> None:
    """Tâche de fond : suggestions pour un projet. Ne lève jamais : l'erreur va dans la tâche."""
    with SessionLocal() as db:
        job = db.get(KnowledgeJob, job_id)
        project = db.scalar(select(Project).where(Project.id == project_id))
        if project is not None and role_de(db, project, user_id) is None:
            project = None      # plus accès au projet (retiré entre-temps, ou projet supprimé)
        if job is None:
            return

        def maj(**champs):
            for cle, valeur in champs.items():
                setattr(job, cle, valeur)
            db.commit()

        if project is None:
            maj(status="failed", message="Project not found.")
            return
        try:
            maj(status="running", message="Reading the project sources.")
            bilan = generer(db, project, user_id, progres=lambda f, t: maj(progress=f, total=t))
            if bilan["sources"] == 0:
                maj(status="done", message="No ready source is linked to this project yet.")
            else:
                maj(status="done", message=(
                    f"{bilan['proposees']} suggestions ({bilan['a_relire']} to review), {bilan['rejetees']} rejected, "
                    f"{bilan['doublons']} already known, from {bilan['sources']} sources."))
        except llm.OllamaIndisponible as e:
            db.rollback()
            maj(status="failed", message=str(e))
        except Exception as e:  # noqa: BLE001
            logger.exception("Suggestions du Twin en échec pour %s", project_id)
            db.rollback()
            maj(status="failed", message=f"{type(e).__name__}: {e}"[:2000])
