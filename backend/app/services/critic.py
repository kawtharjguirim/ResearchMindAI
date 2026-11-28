"""
Critic Agent : repère les incohérences du graphe de connaissances validé, et applique seulement
les corrections que l'utilisateur choisit.

Contrôles (déterministes, sur le graphe de l'utilisateur uniquement) :
- duplicate      : deux entités du même type qui désignent sans doute la même chose (espaces ou
                   tirets, singulier et pluriel, sigle et forme complète, orthographe très proche).
                   Des noms qui ne diffèrent que par leurs nombres (ResNet-50, ResNet-101) ne sont
                   pas signalés : ce sont des versions différentes.
- type_conflict  : le même nom enregistré sous deux types (méthode et concept, par exemple).
- contradiction  : deux documents qui associent la même méthode et le même jeu de données à des
                   valeurs différentes pour la même mesure. Signalé à relire, sans conclure : les
                   réglages des expériences peuvent expliquer l'écart.
- weak_evidence  : une relation approuvée alors que sa phrase était seulement proche du passage.

Décisions : fusionner deux entités (le nom retiré devient un alias), supprimer une relation, ou
écarter le signalement. Chaque décision est enregistrée ; un problème décidé n'est plus signalé.
"""
import logging
import re
from difflib import SequenceMatcher
from itertools import combinations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.knowledge import CriticDecision, EntityAlias
from app.services import extraction
from app.services import knowledge_graph as kg
from app.services.reasoning import Graphe

logger = logging.getLogger(__name__)

MOTS_VIDES = {"of", "for", "the", "and", "a", "an", "in", "on", "with", "to", "by",
              "de", "des", "du", "la", "le", "les", "et", "pour", "en", "d", "l", "par", "a"}
SEUIL_ORTHOGRAPHE = 0.92
LONGUEUR_MIN_ORTHOGRAPHE = 6
MAX_PROBLEMES = 60
ORDRE = {"contradiction": 0, "duplicate": 1, "type_conflict": 2, "weak_evidence": 3}


# ---------- Comparaison de noms ----------

def _compact(nom: str) -> str:
    return extraction.normaliser(nom).replace(" ", "")


def _nombres(nom: str) -> list[str]:
    return re.findall(r"\d+", extraction.normaliser(nom))


def _singulier(c: str) -> str:
    return c[:-1] if len(c) > 3 and c.endswith("s") and not c.endswith("ss") else c


def _initiales(nom: str) -> str:
    mots = [m for m in extraction.normaliser(nom).split() if m not in MOTS_VIDES]
    return "".join(m[0] for m in mots) if len(mots) >= 2 else ""


def _est_sigle(nom: str) -> bool:
    n = extraction.normaliser(nom)
    return " " not in n and 2 <= len(n) <= 8 and n.isalpha()


def raison_doublon(a: str, b: str) -> str | None:
    """Pourquoi deux noms désignent sans doute la même chose, ou None."""
    ca, cb = _compact(a), _compact(b)
    if not ca or not cb or _nombres(a) != _nombres(b):
        return None
    if ca == cb:
        return "the same name written differently (spaces, hyphens or capitals)"
    if _singulier(ca) == _singulier(cb):
        return "the singular and plural of the same name"
    if (_est_sigle(a) and _initiales(b) == ca) or (_est_sigle(b) and _initiales(a) == cb):
        return "an acronym and its full form"
    if min(len(ca), len(cb)) >= LONGUEUR_MIN_ORTHOGRAPHE and SequenceMatcher(None, ca, cb).ratio() >= SEUIL_ORTHOGRAPHE:
        return "nearly identical spellings"
    return None


# ---------- Valeurs des résultats ----------

def mesure_et_valeur(nom: str) -> tuple[str, float] | None:
    """
    « Accuracy 0,91 » → (« accuracy », 0.91) ; « F1 score of 85 % » → (« f score », 0.85).
    La valeur est le dernier nombre du nom (le « 1 » de « F1 » fait partie de la mesure).
    None s'il manque le nombre ou la mesure.
    """
    nombres = list(re.finditer(r"(\d+(?:[.,]\d+)?)\s*(%?)", nom))
    nombre = nombres[-1] if nombres else None
    mots = [m for m in extraction.normaliser(re.sub(r"\d+(?:[.,]\d+)?", " ", nom)).split()
            if m.isalpha() and m not in MOTS_VIDES]
    if not nombre or not mots:
        return None
    valeur = float(nombre.group(1).replace(",", "."))
    if nombre.group(2) == "%":
        valeur /= 100
    return " ".join(mots), valeur


# ---------- Analyse ----------

def _noeud(g: Graphe, i: str) -> dict:
    return {"id": i, "label": g.nom(i), "type": g.type(i), "documents": len(g.voisins(i)) if not g.est_document(i) else 0}


def _liens_entite(g: Graphe, x: str, n: int = 2) -> list[dict]:
    return [g.lien(d, x) for d in g.trier(g.docs_de_l_entite.get(x, set()))[:n]]


def _probleme(cle: str, kind: str, title: str, explanation: str, nodes: list[dict], links: list[dict],
              actions: list[str], keep: str | None = None, target: dict | None = None) -> dict:
    return {"key": cle[:700], "kind": kind, "title": title, "explanation": explanation, "nodes": nodes,
            "links": links, "actions": actions, "suggested_keep": keep, "target": target}


def doublons(g: Graphe) -> list[dict]:
    problemes = []
    entites = g.trier(g.entites())
    for a, b in combinations(entites, 2):
        raison = raison_doublon(g.nom(a), g.nom(b))
        if raison is None:
            continue
        cle = f"{'duplicate' if g.type(a) == g.type(b) else 'type_conflict'}:{min(a, b)}|{max(a, b)}"
        # Entité proposée : la plus présente ; à égalité, le nom le plus explicite (forme complète).
        garder = max((a, b), key=lambda i: (len(g.voisins(i)), len(g.nom(i))))
        liens = _liens_entite(g, a) + _liens_entite(g, b)
        if g.type(a) == g.type(b):
            problemes.append(_probleme(
                cle, "duplicate", f"« {g.nom(a)} » and « {g.nom(b)} » may be the same {g.type(a).lower()}",
                f"These names look like {raison}. Merging keeps one entity with the relations and sentences of both.",
                [_noeud(g, a), _noeud(g, b)], liens, ["merge", "dismiss"], garder))
        elif raison.startswith("the same name") or raison.startswith("the singular"):
            problemes.append(_probleme(
                cle, "type_conflict", f"« {g.nom(a)} » is recorded as a {g.type(a).lower()} and as a {g.type(b).lower()}",
                "The same name has two types. Keep one type by merging, or keep both if they really are different things.",
                [_noeud(g, a), _noeud(g, b)], liens, ["merge", "dismiss"], garder))
    return problemes


def contradictions(g: Graphe) -> list[dict]:
    """Même méthode, même jeu de données, même mesure, mais des valeurs différentes selon les documents."""
    valeurs: dict[tuple[str, str, str], list[tuple[str, str, float]]] = {}
    for d in g.trier(g.entites_du_doc):
        entites = g.entites_du_doc[d]
        methodes = [y for y in entites if g.type(y) == "Method"]
        jeux = [y for y in entites if g.type(y) == "Dataset"]
        for r in (y for y in entites if g.type(y) == "Result"):
            lu = mesure_et_valeur(g.nom(r))
            if lu is None:
                continue
            for m in methodes:
                for j in jeux:
                    valeurs.setdefault((m, j, lu[0]), []).append((d, r, lu[1]))
    problemes = []
    for (m, j, mesure), lignes in sorted(valeurs.items()):
        docs = {d for d, _, _ in lignes}
        if len(docs) < 2 or len({round(v, 6) for _, _, v in lignes}) < 2:
            continue
        resultats = sorted({r for _, r, _ in lignes})
        detail = "; ".join(f"{g.nom(d)}: « {g.nom(r)} »" for d, r, _ in lignes[:4])
        liens = [lien for d, r, _ in lignes[:4] for lien in (g.lien(d, m), g.lien(d, j), g.lien(d, r))]
        problemes.append(_probleme(
            f"contradiction:{m}|{j}|{mesure}|{','.join(resultats)}", "contradiction",
            f"Different {mesure} reported for « {g.nom(m)} » on « {g.nom(j)} »",
            f"{detail}. The documents may use different settings: read the sentences before drawing a conclusion.",
            [_noeud(g, m), _noeud(g, j), *[_noeud(g, r) for r in resultats]], liens, ["dismiss"]))
    return problemes


def preuves_faibles(g: Graphe) -> list[dict]:
    """Relations approuvées dont la phrase n'était que proche du passage (NEEDS_REVIEW)."""
    problemes = []
    for (d, x), preuves in sorted(g.preuves.items()):
        for p in preuves:
            if p.get("verification") != extraction.NEEDS_REVIEW:
                continue
            lien = g.lien(d, x)
            lien["evidences"] = [{"phrase": p["phrase"], "location": p["location"]}]
            problemes.append(_probleme(
                f"weak_evidence:{d}|{x}|{p['location']}", "weak_evidence",
                f"Uncertain sentence for « {g.nom(x)} » in « {g.nom(d)} »",
                "This relation was approved although its sentence was only close to the passage, not found word for "
                "word. Check it against the document, then keep it or remove it.",
                [_noeud(g, d), _noeud(g, x)], [lien], ["remove", "dismiss"],
                target={"document_id": d, "entity_id": x, "location": p["location"]}))
    return problemes


def analyser(vue: dict, decides: set[str]) -> dict:
    """Problèmes du graphe validé, hors ceux que l'utilisateur a déjà tranchés."""
    g = Graphe(vue)
    tous = doublons(g) + contradictions(g) + preuves_faibles(g)
    ouverts = [p for p in tous if p["key"] not in decides]
    ouverts.sort(key=lambda p: (ORDRE[p["kind"]], p["title"].lower()))
    par_type = {k: sum(1 for p in ouverts if p["kind"] == k) for k in ORDRE}
    nb_entites = len(g.entites())
    steps = [
        f"Read your validated graph: {len(g.entites_du_doc)} documents, {nb_entites} entities, {g.nb_relations} relations.",
        f"Compared the names of {nb_entites * (nb_entites - 1) // 2} pairs of entities (spelling, plural, acronym, type).",
        "Compared the results reported for the same method on the same dataset across documents.",
        "Checked how each approved relation was verified.",
        f"Found {len(ouverts)} issue{'s' if len(ouverts) != 1 else ''} to review"
        + (f" ({len(tous) - len(ouverts)} already decided)." if len(tous) > len(ouverts) else "."),
    ]
    logger.info("Critic Agent : %d problèmes ouverts, %d déjà décidés", len(ouverts), len(tous) - len(ouverts))
    return {"counts": par_type, "issues": ouverts[:MAX_PROBLEMES], "total": len(ouverts), "steps": steps}


# ---------- Décisions ----------

def _decoupe(noeud: str) -> tuple[str, str]:
    """« Method:resnet 50 » → (« Method », « resnet 50 »)."""
    etiquette, nom = noeud.split(":", 1)
    return etiquette, nom


def decides(db: Session, user_id: str) -> set[str]:
    return set(db.scalars(select(CriticDecision.issue_key).where(CriticDecision.user_id == user_id)).all())


def appliquer(db: Session, driver, user_id: str, vue: dict, cle: str, action: str, garder: str | None) -> dict:
    """
    Applique la décision de l'utilisateur sur un problème signalé. Le problème est recalculé ici :
    seuls les nœuds d'un problème réel de cet utilisateur peuvent être modifiés.
    """
    probleme = next((p for p in analyser(vue, decides(db, user_id))["issues"] if p["key"] == cle), None)
    if probleme is None:
        raise LookupError("This issue no longer exists, or was already decided.")
    if action not in probleme["actions"]:
        raise ValueError(f"Action '{action}' is not possible for this issue.")
    noms = {n["id"]: n["label"] for n in probleme["nodes"]}

    if action == "merge":
        ids = [n["id"] for n in probleme["nodes"]]
        if garder not in ids:
            raise ValueError("Choose which of the two entities to keep.")
        retirer = next(i for i in ids if i != garder)
        (eg, ng), (er, nr) = _decoupe(garder), _decoupe(retirer)
        deplacees = kg.fusionner_entites(driver, user_id, (eg, ng), (er, nr))
        # Le nom retiré devient un alias ; les alias qui pointaient vers lui suivent la fusion.
        for alias in db.scalars(select(EntityAlias).where(EntityAlias.user_id == user_id, EntityAlias.canonical_type == er,
                                                          EntityAlias.canonical_normalized == nr)).all():
            alias.canonical_type, alias.canonical_normalized, alias.canonical_name = eg, ng, noms[garder]
        existant = db.scalar(select(EntityAlias).where(EntityAlias.user_id == user_id, EntityAlias.entity_type == er,
                                                       EntityAlias.alias_normalized == nr))
        if existant is None:
            db.add(EntityAlias(user_id=user_id, entity_type=er, alias_normalized=nr, canonical_type=eg,
                               canonical_normalized=ng, canonical_name=noms[garder]))
        decision = "merged"
        resume = f"« {noms[retirer]} » merged into « {noms[garder]} » ({deplacees} relation{'s' if deplacees != 1 else ''} moved)."
    elif action == "remove":
        cible = probleme["target"]
        etiquette, nom = _decoupe(cible["entity_id"])
        kg.supprimer_relation(driver, user_id, cible["document_id"].removeprefix("doc:"), etiquette, nom, cible["location"])
        decision = "removed"
        resume = f"Relation removed: {noms[cible['document_id']]} → {noms[cible['entity_id']]}" \
                 + (f" ({cible['location']})." if cible["location"] else ".")
    else:
        decision, resume = "dismissed", f"Kept as is: {probleme['title']}."

    db.add(CriticDecision(user_id=user_id, issue_key=cle, kind=probleme["kind"], decision=decision, summary=resume))
    db.commit()
    logger.info("Critic Agent : %s (%s) pour %s", decision, probleme["kind"], user_id)
    return {"key": cle, "kind": probleme["kind"], "decision": decision, "summary": resume}


def alias_de(db: Session, user_id: str, entity_type: str, normalized_name: str) -> EntityAlias | None:
    """Entité gardée lors d'une fusion, si ce nom a été fusionné."""
    return db.scalar(select(EntityAlias).where(EntityAlias.user_id == user_id, EntityAlias.entity_type == entity_type,
                                               EntityAlias.alias_normalized == normalized_name))

