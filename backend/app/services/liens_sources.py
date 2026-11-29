"""
Liens automatiques entre les sources d'un utilisateur, par proximité de contenu.

Chaque source a déjà les vecteurs (E5) de ses passages, calculés à l'import. Deux sources sont
reliées si le centre de leurs passages utiles est assez proche (cosinus). Les bibliographies, les
tables des matières et les passages trop courts sont écartés : ils rapprochent des documents sans
rapport. Une source qui a moins de MIN_PASSAGES passages utiles (une page anti-robot, par exemple)
n'est reliée à rien.

Chaque lien garde sa justification : la paire de passages que le reranker juge la plus proche,
parmi les paires les plus proches selon E5. Le lien est automatique, donc à vérifier : il est
présenté avec ces deux passages, et son niveau (very close, close, related).

Calibrage (SEUIL_LIEN) : sur les sources de test du projet, les sources d'un même domaine
(relativité : cours vidéo, page web, article) sont entre 0,906 et 0,964, et une page sans
contenu scientifique reste sous 0,871.
"""
import hashlib
import logging
import re
from itertools import combinations

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.knowledge import KnowledgeJob
from app.models.source import Chunk, Source, SourceStatus
from app.services import knowledge_graph as kg
from app.services.documents import est_bibliographie
from app.services.portee import projet_de

logger = logging.getLogger(__name__)

SEUIL_LIEN = 0.89
NIVEAUX = ((0.95, "very close"), (0.92, "close"), (SEUIL_LIEN, "related"))
MIN_MOTS = 25
MIN_PASSAGES = 3
MAX_LIENS_PAR_SOURCE = 5
REFERENCES_WIKI = re.compile(r"^\s*[-•*]?\s*\((?:en|fr|de|es|it)\)\s", re.MULTILINE)
CANDIDATS = 30          # paires E5 les plus proches, soumises au reranker pour choisir la justification


def passage_utile(texte: str) -> bool:
    """Passage qui porte du contenu : assez long, ni bibliographie, ni table des matières, surtout des lettres."""
    if len(texte.split()) < MIN_MOTS or est_bibliographie(texte) or re.search(r"(\.\s?){5,}", texte):
        return False
    if REFERENCES_WIKI.search(texte):      # « - (en) Auteur, « Titre » » : liste de références d'une page web
        return False
    lettres = sum(c.isalpha() for c in texte)
    return lettres / max(len(texte), 1) >= 0.6


def niveau(score: float) -> str:
    return next(nom for seuil, nom in NIVEAUX if score >= seuil)


def signature(sources: list[Source]) -> str:
    """Empreinte de l'ensemble des sources prêtes : les liens sont à recalculer quand elle change."""
    return hashlib.sha1("|".join(sorted(s.id for s in sources)).encode()).hexdigest()


def sources_pretes(db: Session, portee: str) -> list[Source]:
    """Sources prêtes d'une portée : toutes celles du projet, ou les sources personnelles (sans projet) de l'utilisateur."""
    requete = select(Source).where(Source.status == SourceStatus.ready)
    projet_id = projet_de(portee)
    if projet_id is not None:
        requete = requete.where(Source.project_id == projet_id)
    else:
        requete = requete.where(Source.user_id == portee, Source.project_id.is_(None))
    return list(db.scalars(requete.order_by(Source.created_at)).all())


def passages(db: Session, source: Source) -> tuple[np.ndarray, list[str], list[str]]:
    """Vecteurs, textes et emplacements des passages utiles d'une source."""
    chunks = list(db.scalars(select(Chunk).where(Chunk.source_id == source.id).order_by(Chunk.position)).all())
    if any(c.embedding is None for c in chunks):
        # Vecteurs absents (ancienne source) : recalculés et enregistrés par l'index de recherche.
        from app.services.video.pipeline import index_pour
        vecteurs = np.asarray(index_pour(source, chunks).emb, dtype=np.float32)
    else:
        vecteurs = np.asarray([c.embedding for c in chunks], dtype=np.float32)
    garde = [i for i, c in enumerate(chunks) if passage_utile(c.text)]
    if not garde:
        return np.zeros((0, vecteurs.shape[1] if vecteurs.ndim == 2 else 0), dtype=np.float32), [], []
    return vecteurs[garde], [chunks[i].text for i in garde], [chunks[i].timestamp for i in garde]


def _scores_reranker(paires: list[tuple[str, str]]) -> np.ndarray:
    """Probabilités du reranker (même modèle que l'assistant) pour des paires de textes."""
    from app.services.video import search  # noqa: F401 : ajoute rag/ au chemin d'import
    from recherche import modele_reranker, probas
    return np.asarray(probas(modele_reranker().predict(paires, show_progress_bar=False)), dtype=float)


def _justification(A: np.ndarray, xa: list[str], la: list[str], B: np.ndarray, xb: list[str], lb: list[str]) -> dict:
    """La paire de passages la plus proche : les meilleures paires E5, départagées par le reranker (dans les deux sens)."""
    S = A @ B.T
    n = min(CANDIDATS, S.size)
    meilleures = [np.unravel_index(k, S.shape) for k in np.argsort(-S, axis=None)[:n]]
    scores = _scores_reranker([(xa[i], xb[j]) for i, j in meilleures] + [(xb[j], xa[i]) for i, j in meilleures])
    k = int(np.argmax((scores[:n] + scores[n:]) / 2))
    i, j = meilleures[k]
    return {"passage_a": xa[i][:1500], "location_a": la[i], "passage_b": xb[j][:1500], "location_b": lb[j]}


def calculer(db: Session, user_id: str, progres=None) -> tuple[list[Source], list[dict]]:
    """Sources prêtes de l'utilisateur et liens retenus entre elles."""
    sources = sources_pretes(db, user_id)
    donnees = {}
    for s in sources:
        A, textes, lieux = passages(db, s)
        if len(textes) >= MIN_PASSAGES:
            donnees[s.id] = (A, textes, lieux)
    candidats = []
    for a, b in combinations(donnees, 2):
        ca, cb = donnees[a][0].mean(axis=0), donnees[b][0].mean(axis=0)
        score = float(ca @ cb / (np.linalg.norm(ca) * np.linalg.norm(cb)))
        if score >= SEUIL_LIEN:
            candidats.append((score, a, b))
    # Les liens les plus forts d'abord ; au plus MAX_LIENS_PAR_SOURCE par source, pour garder un graphe lisible.
    retenus, nombre = [], {}
    for score, a, b in sorted(candidats, reverse=True):
        if nombre.get(a, 0) < MAX_LIENS_PAR_SOURCE and nombre.get(b, 0) < MAX_LIENS_PAR_SOURCE:
            retenus.append((score, a, b))
            nombre[a], nombre[b] = nombre.get(a, 0) + 1, nombre.get(b, 0) + 1
    liens = []
    for k, (score, a, b) in enumerate(retenus):
        if progres:
            progres(k, len(retenus))
        liens.append({"source_a": a, "source_b": b, "score": round(score, 4), "level": niveau(score),
                      **_justification(*donnees[a], *donnees[b])})
    return sources, liens


def executer(job_id: str, user_id: str) -> None:
    """Tâche de fond : calcule les liens et les écrit dans Neo4j. Ne lève jamais : l'erreur va dans la tâche."""
    with SessionLocal() as db:
        job = db.get(KnowledgeJob, job_id)
        if job is None:
            return

        def maj(**champs):
            for cle, valeur in champs.items():
                setattr(job, cle, valeur)
            db.commit()

        try:
            maj(status="running", message="Comparing the content of your sources.")
            sources, liens = calculer(db, user_id, progres=lambda f, t: maj(progress=f, total=t))
            driver = kg.pilote()
            try:
                kg.ecrire_liens_sources(driver, user_id, [{"cle": f"source:{s.id}", "titre": s.title[:300],
                                                           "type": s.source_type.value} for s in sources],
                                        [{**l, "a": f"source:{l['source_a']}", "b": f"source:{l['source_b']}"} for l in liens])
            finally:
                driver.close()
            maj(status="done", progress=len(liens), total=len(liens), target=signature(sources),
                message=f"{len(liens)} content link{'s' if len(liens) != 1 else ''} between your {len(sources)} sources.")
        except Exception as e:  # noqa: BLE001
            logger.exception("Liens entre sources en échec pour %s", user_id)
            db.rollback()
            maj(status="failed", message=f"{type(e).__name__}: {e}"[:2000])


def a_recalculer(db: Session, user_id: str) -> bool:
    """Vrai si les sources prêtes ont changé depuis le dernier calcul réussi (ou s'il n'y en a jamais eu)."""
    dernier = db.scalar(select(KnowledgeJob).where(KnowledgeJob.user_id == user_id, KnowledgeJob.kind == "links",
                                                   KnowledgeJob.status == "done")
                        .order_by(KnowledgeJob.created_at.desc()))
    sources = sources_pretes(db, user_id)
    if not sources:
        return False
    return dernier is None or dernier.target != signature(sources)


def completer_vue(vue: dict, sources: list[Source], similaires: list[dict], a_jour: bool = True) -> dict:
    """
    Vue du graphe complétée : toutes les sources prêtes (même sans entité validée), leur type,
    et les liens de contenu entre elles (ceux d'une source supprimée sont ignorés).
    """
    types = {f"doc:source:{s.id}": s.source_type.value for s in sources}
    noeuds = {n["id"]: dict(n) for n in vue["nodes"]}
    for s in sources:
        i = f"doc:source:{s.id}"
        noeuds.setdefault(i, {"id": i, "type": "Document", "label": s.title, "document_key": f"source:{s.id}", "domain": ""})
        noeuds[i]["source_type"] = types[i]
    similar = [l for l in similaires if l["source"] in types and l["target"] in types]
    return {"nodes": list(noeuds.values()), "edges": vue["edges"], "similar": similar, "links_stale": not a_jour}
