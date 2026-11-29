"""
Research Twin d'un projet : fiche, éléments par section, suggestions de l'IA et chronologie.

    GET    /projects/{id}/twin                          fiche complète, compteurs et éléments
    PATCH  /projects/{id}/twin                          modifie la fiche (et titre, problématique, question…)
    POST   /projects/{id}/twin/items                    ajoute un élément à une section
    PATCH  /projects/{id}/twin/items/{item_id}          modifie un élément
    DELETE /projects/{id}/twin/items/{item_id}          supprime un élément
    POST   /projects/{id}/twin/items/from-answer        ajoute la citation d'une réponse de l'assistant
    POST   /projects/{id}/twin/suggestions/generate     lance les suggestions (tâche, suivie par /knowledge/jobs)
    GET    /projects/{id}/twin/suggestions              suggestions en attente (ou acceptées, rejetées)
    POST   /projects/{id}/twin/suggestions/{sid}/accept accepte, éventuellement après modification
    POST   /projects/{id}/twin/suggestions/{sid}/reject rejette
    GET    /projects/{id}/twin/history                  chronologie (changements validés, sources ajoutées)

Droits : tout membre lit le Twin ; seul le propriétaire et les éditeurs le modifient.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.knowledge import KnowledgeJob
from app.models.project import Project
from app.models.source import Source
from app.models.twin import TwinHistory, TwinItem, TwinSuggestion
from app.schemas.twin import (
    DETAILS,
    STATUTS,
    AnswerToTwin,
    HistoryRead,
    SuggestionAccept,
    SuggestionRead,
    TwinItemCreate,
    TwinItemRead,
    TwinItemUpdate,
    TwinRead,
    TwinUpdate,
    statut_par_defaut,
)
from app.services import activity, collaboration
from app.services import twin as service
from app.services import twin_suggestions

router = APIRouter(prefix="/projects/{project_id}/twin", tags=["research-twin"])

NOMS_SECTIONS = {"objective": "Objective", "hypothesis": "Hypothesis", "method": "Method", "dataset": "Dataset",
                 "experiment": "Experiment", "result": "Result", "limitation": "Limitation", "gap": "Research gap"}


def _element(db: Session, project: Project, item_id: str) -> TwinItem:
    item = db.scalar(select(TwinItem).where(TwinItem.id == item_id, TwinItem.project_id == project.id))
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    return item


def _suggestion(db: Session, project: Project, suggestion_id: str) -> TwinSuggestion:
    s = db.scalar(select(TwinSuggestion).where(TwinSuggestion.id == suggestion_id,
                                               TwinSuggestion.project_id == project.id))
    if s is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Suggestion not found")
    if s.status != "pending":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Suggestion already {s.status}")
    return s


def _lire_suggestion(s: TwinSuggestion) -> dict:
    return {"id": s.id, "section": s.section, "title": s.title, "description": s.description,
            "document_key": s.document_key, "document_title": s.document_title, "location": s.location,
            "excerpt": s.excerpt, "verification_status": s.verification_status, "status": s.status,
            "created_at": s.created_at, "decided_at": s.decided_at}


@router.get("", response_model=TwinRead)
def get_twin(project_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    project, role = collaboration.acces(db, project_id, user, "reader")
    return {**service.lire(db, project, service.obtenir_twin(db, project, user.id)), "role": role}


@router.patch("", response_model=TwinRead)
def update_twin(project_id: str, body: TwinUpdate, db: Session = Depends(get_db),
                user: CurrentUser = Depends(get_current_user)):
    project, role = collaboration.acces(db, project_id, user, "editor")
    twin = service.obtenir_twin(db, project, user.id)
    changes = body.model_dump(exclude_unset=True)
    if "title" in changes and changes["title"] is not None:
        changes["title"] = changes["title"].strip()
    for champ in ("title", "problem", "research_question", "status", "progress"):
        if champ in changes and changes[champ] is not None:
            setattr(project, champ, changes[champ])
    for champ in ("description", "related_questions", "context", "challenges", "main_objective"):
        if champ in changes and changes[champ] is not None:
            setattr(twin, champ, changes[champ])
    if "research_question" in changes or "related_questions" in changes:
        service.historiser(db, project, user.id, "question_updated", "Research question updated", "question")
    if {"problem", "context", "challenges"} & changes.keys():
        service.historiser(db, project, user.id, "overview_updated", "Problem statement updated", "problem")
    if {"title", "description", "status", "progress", "main_objective"} & changes.keys():
        service.historiser(db, project, user.id, "overview_updated", "Project overview updated", "overview")
    db.commit()
    return {**service.lire(db, project, twin), "role": role}


@router.post("/items", response_model=TwinItemRead, status_code=status.HTTP_201_CREATED)
def create_item(project_id: str, body: TwinItemCreate, db: Session = Depends(get_db),
                user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "editor")
    service.obtenir_twin(db, project, user.id)
    item = TwinItem(project_id=project.id, user_id=user.id, section=body.section, title=body.title,
                    description=body.description, status=body.status or statut_par_defaut(body.section),
                    progress=body.progress, details=body.details,
                    sources=[s.model_dump() for s in body.sources],
                    position=service.position_suivante(db, project, body.section))
    db.add(item)
    db.flush()
    service.historiser(db, project, user.id, "item_created",
                       f"{NOMS_SECTIONS[body.section]} added: {body.title}", body.section)
    service.synchroniser_projet(db, project)
    db.commit()
    db.refresh(item)
    return service.lire_element(item)


@router.patch("/items/{item_id}", response_model=TwinItemRead)
def update_item(project_id: str, item_id: str, body: TwinItemUpdate, db: Session = Depends(get_db),
                user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "editor")
    item = _element(db, project, item_id)
    changes = body.model_dump(exclude_unset=True)
    statut = changes.get("status")
    if statut and statut not in STATUTS.get(item.section, ()):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=f"Invalid status '{statut}' for {item.section}")
    details = changes.get("details")
    if details and set(details) - set(DETAILS.get(item.section, ())):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=f"Unknown fields for {item.section}")
    resume = []
    for champ, valeur in changes.items():
        if valeur is None:
            continue
        if champ == "title":
            valeur = valeur.strip()
        if champ == "status" and valeur != item.status:
            resume.append(f"status {item.status or '—'} → {valeur}")
        setattr(item, champ, valeur)
    service.historiser(db, project, user.id, "item_updated",
                       f"{NOMS_SECTIONS[item.section]} updated: {item.title}" + (f" ({', '.join(resume)})" if resume else ""),
                       item.section)
    service.synchroniser_projet(db, project)
    db.commit()
    db.refresh(item)
    return service.lire_element(item)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(project_id: str, item_id: str, db: Session = Depends(get_db),
                user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "editor")
    item = _element(db, project, item_id)
    service.historiser(db, project, user.id, "item_deleted",
                       f"{NOMS_SECTIONS[item.section]} removed: {item.title}", item.section)
    db.delete(item)
    db.flush()
    service.synchroniser_projet(db, project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


MAX_SOURCES_PAR_ELEMENT = 20


@router.post("/items/from-answer", response_model=TwinItemRead, status_code=status.HTTP_201_CREATED)
def add_from_answer(project_id: str, body: AnswerToTwin, response: Response, db: Session = Depends(get_db),
                    user: CurrentUser = Depends(get_current_user)):
    """
    Ajoute au Twin la citation d'une réponse de l'assistant : nouvel élément (201), ou preuve
    jointe à un élément existant (200). La citation doit se trouver dans la source : sinon 422.
    """
    project, _ = collaboration.acces(db, project_id, user, "editor")
    service.obtenir_twin(db, project, user.id)
    source = db.get(Source, body.source_id)
    if source is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source not found")
    collaboration.acces_source(db, source, user, "reader")   # la citation peut venir d'une source partagée
    extrait = " ".join(body.excerpt.split())
    if not service.citation_dans_la_source(db, source, extrait):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="The quote was not found in this source")
    ref = {"document_key": f"source:{source.id}", "document_title": source.title[:300],
           "location": body.location.strip()[:40], "excerpt": extrait}

    if body.item_id:
        item = _element(db, project, body.item_id)
        sources = list(item.sources or [])
        response.status_code = status.HTTP_200_OK
        if any(s.get("document_key") == ref["document_key"] and s.get("excerpt") == extrait for s in sources):
            return service.lire_element(item)          # déjà jointe : rien à faire
        if len(sources) >= MAX_SOURCES_PAR_ELEMENT:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail=f"This item already has {MAX_SOURCES_PAR_ELEMENT} sources")
        item.sources = [*sources, ref]                 # nouvelle liste : la colonne JSON n'est pas suivie en place
        service.historiser(db, project, user.id, "answer_added",
                           f"Evidence added to {NOMS_SECTIONS[item.section].lower()} « {item.title} » from {source.title}",
                           item.section)
    else:
        item = TwinItem(project_id=project.id, user_id=user.id, section=body.section, title=body.title,
                        description=body.description, status=statut_par_defaut(body.section), origin="assistant",
                        sources=[ref], position=service.position_suivante(db, project, body.section))
        db.add(item)
        db.flush()
        service.historiser(db, project, user.id, "answer_added",
                           f"{NOMS_SECTIONS[body.section]} added from the assistant: {body.title}", body.section)
        service.synchroniser_projet(db, project)
    db.commit()
    db.refresh(item)
    return service.lire_element(item)


@router.post("/suggestions/generate", status_code=status.HTTP_202_ACCEPTED)
def generate_suggestions(project_id: str, background: BackgroundTasks, db: Session = Depends(get_db),
                         user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "editor")
    service.obtenir_twin(db, project, user.id)
    job = KnowledgeJob(user_id=user.id, kind="twin", target=project.id)
    db.add(job)
    db.commit()
    db.refresh(job)
    background.add_task(twin_suggestions.executer, job.id, user.id, project.id)
    return {"id": job.id, "kind": job.kind, "target": job.target, "status": job.status, "progress": job.progress,
            "total": job.total, "message": job.message, "created_at": job.created_at, "updated_at": job.updated_at}


@router.get("/suggestions", response_model=list[SuggestionRead])
def list_suggestions(project_id: str,
                     status_filtre: str = Query(default="pending", alias="status", pattern="^(pending|accepted|rejected)$"),
                     db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "reader")
    lignes = db.scalars(select(TwinSuggestion).where(TwinSuggestion.project_id == project.id,
                                                     TwinSuggestion.status == status_filtre)
                        .order_by(TwinSuggestion.created_at.desc())).all()
    return [_lire_suggestion(s) for s in lignes]


@router.post("/suggestions/{suggestion_id}/accept", response_model=TwinItemRead)
def accept_suggestion(project_id: str, suggestion_id: str, body: SuggestionAccept | None = None,
                      db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "editor")
    s = _suggestion(db, project, suggestion_id)
    body = body or SuggestionAccept()
    section = body.section or s.section
    titre = (body.title or s.title).strip()
    item = TwinItem(project_id=project.id, user_id=user.id, section=section, title=titre,
                    description=body.description if body.description is not None else s.description,
                    status=statut_par_defaut(section), origin="suggestion",
                    sources=[{"document_key": s.document_key, "document_title": s.document_title,
                              "location": s.location, "excerpt": s.excerpt}],
                    position=service.position_suivante(db, project, section))
    db.add(item)
    s.status, s.decided_at = "accepted", datetime.now(timezone.utc)
    service.historiser(db, project, user.id, "suggestion_accepted",
                       f"{NOMS_SECTIONS[section]} added from {s.document_title}: {titre}", section)
    db.flush()
    service.synchroniser_projet(db, project)
    db.commit()
    db.refresh(item)
    return service.lire_element(item)


@router.post("/suggestions/{suggestion_id}/reject", response_model=SuggestionRead)
def reject_suggestion(project_id: str, suggestion_id: str, db: Session = Depends(get_db),
                      user: CurrentUser = Depends(get_current_user)):
    project, _ = collaboration.acces(db, project_id, user, "editor")
    s = _suggestion(db, project, suggestion_id)
    s.status, s.decided_at = "rejected", datetime.now(timezone.utc)
    service.historiser(db, project, user.id, "suggestion_rejected", f"Suggestion rejected: {s.title}", s.section)
    db.commit()
    return _lire_suggestion(s)


@router.get("/history", response_model=list[HistoryRead])
def history(project_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Changements validés du Twin, et sources ajoutées au projet, du plus récent au plus ancien."""
    project, _ = collaboration.acces(db, project_id, user, "reader")
    evenements = [{"id": h.id, "action": h.action, "section": h.section, "summary": h.summary,
                   "created_at": h.created_at, "actor": activity.libelle(db, h.user_id)}
                  for h in db.scalars(select(TwinHistory).where(TwinHistory.project_id == project.id)).all()]
    evenements += [{"id": s.id, "action": "source_added", "section": "", "summary": f"Source added: {s.title}",
                    "created_at": s.created_at, "actor": activity.libelle(db, s.user_id)}
                   for s in db.scalars(select(Source).where(Source.project_id == project.id)).all()]
    return sorted(evenements, key=lambda e: e["created_at"], reverse=True)
