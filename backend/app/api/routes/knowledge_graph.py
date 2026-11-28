"""
Graphe de connaissances (Neo4j) : reconstruction depuis le corpus et lecture des effectifs.

    POST /knowledge-graph/build   -> lit data_latex/ et écrit le graphe dans Neo4j
    GET  /knowledge-graph         -> nombre de nœuds et de relations par type
    GET  /knowledge-graph/view    -> graphe validé, toutes les sources prêtes et leurs liens de contenu
    POST /knowledge-graph/links   -> recalcule les liens de contenu entre les sources (tâche)
    POST /knowledge-graph/reason  -> Reasoning Agent : question sur le graphe validé, réponse tracée
    GET  /knowledge-graph/critic          -> Critic Agent : problèmes à relire dans le graphe validé
    POST /knowledge-graph/critic/decide   -> fusionner, supprimer une relation ou écarter un problème
    GET  /knowledge-graph/critic/history  -> décisions prises
"""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.knowledge import CriticDecision, KnowledgeJob
from app.schemas.critic import CriticDecide, CriticDecisionRead, CriticReport
from app.schemas.reasoning import ReasonRequest, ReasonResponse
from app.services import critic
from app.services import knowledge_graph as kg
from app.services import liens_sources, reasoning

router = APIRouter(prefix="/knowledge-graph", tags=["knowledge-graph"])


def _erreur_neo4j(e: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                         detail=f"Neo4j unavailable ({type(e).__name__}). Is the neo4j container running?")


@router.post("/build")
def build(user: CurrentUser = Depends(get_current_user)):
    """Reconstruit le graphe. Les requêtes MERGE ne créent pas de doublons : l'opération peut être relancée."""
    articles = kg.lire_corpus()
    try:
        driver = kg.pilote()
        try:
            resultat = kg.construire(articles, driver)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001 : connexion refusée, authentification ou requête
        raise _erreur_neo4j(e) from e
    return {"articles_lus": len(articles), **resultat}


@router.get("")
def stats(user: CurrentUser = Depends(get_current_user)):
    try:
        driver = kg.pilote()
        try:
            return kg.statistiques(driver)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e


@router.get("/view")
def view(limit: int = Query(default=300, ge=1, le=2000), db: Session = Depends(get_db),
         user: CurrentUser = Depends(get_current_user)):
    """
    Graphe de l'utilisateur : entités approuvées et leurs relations (avec provenance), toutes ses
    sources prêtes (même sans entité validée), et les liens de contenu entre ces sources.
    """
    sources = liens_sources.sources_pretes(db, user.id)
    try:
        driver = kg.pilote()
        try:
            vue = kg.vue_utilisateur(driver, user.id, limit)
            similaires = kg.liens_sources(driver, user.id)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e
    return liens_sources.completer_vue(vue, sources, similaires, not liens_sources.a_recalculer(db, user.id))


@router.post("/links", status_code=status.HTTP_202_ACCEPTED)
def compute_links(background: BackgroundTasks, db: Session = Depends(get_db),
                  user: CurrentUser = Depends(get_current_user)):
    """Recalcule les liens de contenu entre les sources ; renvoie la tâche déjà en cours s'il y en a une."""
    job = db.scalar(select(KnowledgeJob).where(KnowledgeJob.user_id == user.id, KnowledgeJob.kind == "links",
                                               KnowledgeJob.status.in_(("queued", "running"))))
    if job is None:
        job = KnowledgeJob(user_id=user.id, kind="links", target="")
        db.add(job)
        db.commit()
        db.refresh(job)
        background.add_task(liens_sources.executer, job.id, user.id)
    return {"id": job.id, "kind": job.kind, "target": job.target, "status": job.status, "progress": job.progress,
            "total": job.total, "message": job.message, "created_at": job.created_at, "updated_at": job.updated_at}


def _graphe_valide(user_id: str) -> dict:
    """Graphe validé complet de l'utilisateur (lecture seule, filtrée sur son identifiant)."""
    try:
        driver = kg.pilote()
        try:
            return kg.vue_utilisateur(driver, user_id, reasoning.LIMITE_RELATIONS)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e


@router.post("/reason", response_model=ReasonResponse)
def reason(body: ReasonRequest, user: CurrentUser = Depends(get_current_user)):
    """Reasoning Agent : répond par un parcours du graphe validé ; chaque résultat porte ses phrases sources."""
    return reasoning.raisonner(_graphe_valide(user.id), body.question, body.intent, body.entities, body.entity_type)


@router.get("/critic", response_model=CriticReport)
def critic_report(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Critic Agent : doublons, conflits de type, résultats divergents et preuves faibles encore à trancher."""
    return critic.analyser(_graphe_valide(user.id), critic.decides(db, user.id))


@router.post("/critic/decide", response_model=CriticDecisionRead)
def critic_decide(body: CriticDecide, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Applique la décision de l'utilisateur. Rien n'est modifié dans le graphe sans cette décision."""
    try:
        driver = kg.pilote()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e
    try:
        vue = kg.vue_utilisateur(driver, user.id, reasoning.LIMITE_RELATIONS)
        return critic.appliquer(db, driver, user.id, vue, body.key, body.action, body.keep)
    except LookupError as e:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:  # noqa: BLE001 : Neo4j indisponible ou requête refusée : rien n'est enregistré
        db.rollback()
        raise _erreur_neo4j(e) from e
    finally:
        driver.close()


@router.get("/critic/history", response_model=list[CriticDecisionRead])
def critic_history(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    lignes = db.scalars(select(CriticDecision).where(CriticDecision.user_id == user.id)
                        .order_by(CriticDecision.created_at.desc())).all()
    return [{"key": d.issue_key, "kind": d.kind, "decision": d.decision, "summary": d.summary,
             "created_at": d.created_at} for d in lignes]
