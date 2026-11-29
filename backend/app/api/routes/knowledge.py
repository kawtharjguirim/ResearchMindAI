"""
Propositions du graphe de connaissances : extraction, suivi, validation et historique.

Chaque proposition appartient à une portée : le graphe personnel de son auteur, ou le graphe partagé
du projet de sa source (phase 3). Les routes acceptent `project` pour choisir le graphe d'un projet.

    POST /knowledge/extract/source/{source_id}   lance l'extraction d'un document importé (tâche, graphe de son projet)
    POST /knowledge/extract/corpus?limit=N       lance l'extraction de N articles du corpus (tâche, graphe personnel)
    GET  /knowledge/jobs/{job_id}                état et progression d'une tâche
    GET  /knowledge/proposals?status=pending     propositions en attente (ou approved, rejected), &project=ID
    POST /knowledge/proposals/{id}/approve       approuve et écrit dans Neo4j
    POST /knowledge/proposals/{id}/reject        rejette, sans rien écrire
    POST /knowledge/proposals/approve-verified   approuve les VERIFIED en attente, &project=ID
    GET  /knowledge/history                      propositions déjà décidées, &project=ID
"""
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.knowledge import KnowledgeJob, KnowledgeProposal
from app.models.source import Source
from app.services import collaboration, critic
from app.services import knowledge_graph as kg
from app.services import activity, knowledge_jobs, portee

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


def _lire_proposition(p: KnowledgeProposal) -> dict:
    return {
        "id": p.id, "document_key": p.document_key, "document_title": p.document_title,
        "entity_type": p.entity_type, "name": p.name, "excerpt": p.excerpt, "location": p.location,
        "verification_status": p.verification_status, "status": p.status,
        "extraction_date": p.extraction_date, "decided_at": p.decided_at,
    }


def _lire_job(j: KnowledgeJob) -> dict:
    return {"id": j.id, "kind": j.kind, "target": j.target, "status": j.status, "progress": j.progress,
            "total": j.total, "message": j.message, "created_at": j.created_at, "updated_at": j.updated_at}


def _nouvelle_tache(db: Session, cible: str, kind: str, target: str) -> KnowledgeJob:
    """Tâche rattachée à une portée (utilisateur ou projet) : c'est elle qui décide qui peut la suivre."""
    job = KnowledgeJob(user_id=cible, kind=kind, target=target)
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def _tache_visible(db: Session, job: KnowledgeJob, user: CurrentUser) -> bool:
    """Sa propre tâche, ou une tâche du graphe d'un projet auquel l'utilisateur a accès."""
    if job.user_id == user.id:
        return True
    if portee.projet_de(job.user_id) is None:
        return False
    try:
        portee.controler(db, job.user_id, user, "reader", "Job not found")
    except HTTPException:
        return False
    return True


def _proposition_accessible(db: Session, proposition_id: str, user: CurrentUser, minimum: str) -> KnowledgeProposal:
    p = db.get(KnowledgeProposal, proposition_id)
    if p is None:
        # 404 et non 403 : on ne révèle pas l'existence des propositions d'un autre graphe.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found")
    portee.controler(db, p.user_id, user, minimum, "Proposal not found")
    return p


def _journaliser_decision(db: Session, p: KnowledgeProposal, user_id: str, decision: str) -> None:
    """Décision sur une proposition d'un graphe de projet, notée dans le journal du projet."""
    projet = portee.projet_de(p.user_id)
    if projet:
        activity.journaliser(db, projet, user_id, f"proposal_{decision}",
                             f"{decision.capitalize()} « {p.name} » from « {p.document_title} »")


@router.post("/extract/source/{source_id}", status_code=status.HTTP_202_ACCEPTED)
def extract_source(source_id: str, background: BackgroundTasks, db: Session = Depends(get_db),
                   user: CurrentUser = Depends(get_current_user)):
    """Extraction d'une source : elle alimente le graphe de son projet (éditeur), ou le graphe personnel."""
    source = db.get(Source, source_id)
    if source is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source not found")
    collaboration.acces_source(db, source, user, "editor")
    if source.status.value != "ready":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Source is not ready")
    cible = portee.de_source(source)
    if portee.projet_de(cible):
        activity.journaliser(db, portee.projet_de(cible), user.id, "extraction_started",
                             f"Started the extraction of « {source.title} »")
    job = _nouvelle_tache(db, cible, "source", source_id)
    background.add_task(knowledge_jobs.executer_source, job.id, cible, source_id)
    return _lire_job(job)


@router.post("/extract/corpus", status_code=status.HTTP_202_ACCEPTED)
def extract_corpus(background: BackgroundTasks, limit: int = Query(default=3, ge=1, le=80),
                   db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Articles du corpus, un par un (graphe personnel). Chaque article prend plusieurs minutes sur CPU : limite faible par défaut."""
    identifiants = knowledge_jobs.ids_corpus(limit)
    if not identifiants:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No corpus PDF found")
    job = _nouvelle_tache(db, user.id, "corpus", f"{len(identifiants)} articles")
    background.add_task(knowledge_jobs.executer_corpus, job.id, user.id, identifiants)
    return _lire_job(job)


@router.get("/jobs/{job_id}")
def job(job_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    j = db.get(KnowledgeJob, job_id)
    if j is None or not _tache_visible(db, j, user):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    return _lire_job(j)


@router.get("/proposals")
def proposals(status_filtre: str = Query(default="pending", alias="status", pattern="^(pending|approved|rejected)$"),
              document_key: str | None = None, project: str | None = None, db: Session = Depends(get_db),
              user: CurrentUser = Depends(get_current_user)):
    cible = portee.pour(db, user, project, "reader")
    requete = select(KnowledgeProposal).where(KnowledgeProposal.user_id == cible,
                                              KnowledgeProposal.status == status_filtre)
    if document_key:
        requete = requete.where(KnowledgeProposal.document_key == document_key)
    lignes = db.scalars(requete.order_by(KnowledgeProposal.extraction_date.desc())).all()
    return [_lire_proposition(p) for p in lignes]


def _a_ecrire(db: Session, p: KnowledgeProposal, cible: str) -> dict:
    """Données écrites dans Neo4j pour une proposition approuvée, sous la portée `cible`."""
    donnees = _lire_proposition(p) | {"normalized_name": p.normalized_name}
    # Nom fusionné par le Critic Agent : la proposition rejoint l'entité gardée, sans recréer le doublon.
    alias = critic.alias_de(db, cible, p.entity_type, p.normalized_name)
    if alias is not None:
        donnees |= {"entity_type": alias.canonical_type, "normalized_name": alias.canonical_normalized,
                    "name": alias.canonical_name}
    return donnees


@router.post("/proposals/approve-verified")
def approve_verified(project: str | None = None, db: Session = Depends(get_db),
                     user: CurrentUser = Depends(get_current_user)):
    """
    Approuve d'un coup les propositions en attente dont la phrase a été retrouvée mot pour mot dans
    le passage (VERIFIED). Les propositions « à relire » restent en attente.
    """
    cible = portee.pour(db, user, project, "editor")
    attente = db.scalars(select(KnowledgeProposal).where(
        KnowledgeProposal.user_id == cible, KnowledgeProposal.status == "pending",
        KnowledgeProposal.verification_status == "VERIFIED").order_by(KnowledgeProposal.extraction_date)).all()
    faites = 0
    try:
        driver = kg.pilote()
        try:
            for p in attente:
                kg.ajouter_proposition(driver, _a_ecrire(db, p, cible), cible)
                p.status, p.decided_at = "approved", datetime.now(timezone.utc)
                faites += 1
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001 : celles déjà écrites restent approuvées, les autres en attente
        db.commit()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail=f"Neo4j unavailable ({type(e).__name__}) after {faites} approvals. "
                                   "The other proposals stay pending.") from e
    if faites and portee.projet_de(cible):
        activity.journaliser(db, portee.projet_de(cible), user.id, "proposals_approved",
                             f"Approved {faites} verified proposal(s)")
    db.commit()
    return {"approved": faites}


@router.post("/proposals/{proposal_id}/approve")
def approve(proposal_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    p = _proposition_accessible(db, proposal_id, user, "editor")
    if p.status != "pending":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Proposal already {p.status}")
    donnees = _a_ecrire(db, p, p.user_id)
    try:
        driver = kg.pilote()
        try:
            kg.ajouter_proposition(driver, donnees, p.user_id)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001 : Neo4j absent : la proposition reste en attente
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail=f"Neo4j unavailable ({type(e).__name__}). The proposal stays pending.") from e
    p.status = "approved"
    p.decided_at = datetime.now(timezone.utc)
    _journaliser_decision(db, p, user.id, "approved")
    db.commit()
    return _lire_proposition(p)


@router.post("/proposals/{proposal_id}/reject")
def reject(proposal_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    p = _proposition_accessible(db, proposal_id, user, "editor")
    if p.status != "pending":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Proposal already {p.status}")
    p.status = "rejected"
    p.decided_at = datetime.now(timezone.utc)
    _journaliser_decision(db, p, user.id, "rejected")
    db.commit()
    return _lire_proposition(p)


@router.get("/history")
def history(project: str | None = None, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    cible = portee.pour(db, user, project, "reader")
    lignes = db.scalars(select(KnowledgeProposal).where(
        KnowledgeProposal.user_id == cible, KnowledgeProposal.status != "pending"
    ).order_by(KnowledgeProposal.decided_at.desc())).all()
    return [_lire_proposition(p) for p in lignes]
