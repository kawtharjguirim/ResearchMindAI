"""
Articles de la bibliothèque rattachés aux projets (phase 7).

    GET    /projects/{id}/papers                 articles du projet (lecteur)
    POST   /projects/{id}/papers                 rattache un article au projet (éditeur)
    DELETE /projects/{id}/papers/{doc_id}        retire un article du projet (éditeur)
    GET    /me/papers/summary                    nombre de projets et d'articles dans mes projets
    GET    /me/papers/{doc_id}/projets           mes projets, avec l'état de rattachement de cet article
"""
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.project_paper import ProjectPaper
from app.schemas.project_papers import AttachBody, MyPapersSummary, ProjectPaperRead, ProjetArticleChoix
from app.services import activity, arxiv_docs
from app.services import collaboration as service

router = APIRouter(tags=["papers"])


def _lire(lien: ProjectPaper) -> dict:
    d = arxiv_docs.document(lien.doc_id) or {}
    return {"doc_id": lien.doc_id, "title": d.get("title", lien.doc_id), "domain": d.get("domain", ""),
            "added_at": lien.created_at}


@router.get("/projects/{project_id}/papers", response_model=list[ProjectPaperRead])
def project_papers(project_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    service.acces(db, project_id, user, "reader")
    liens = db.scalars(select(ProjectPaper).where(ProjectPaper.project_id == project_id)
                       .order_by(ProjectPaper.created_at.desc())).all()
    return [_lire(l) for l in liens]


@router.post("/projects/{project_id}/papers", response_model=ProjectPaperRead, status_code=status.HTTP_201_CREATED)
def attach_paper(project_id: str, body: AttachBody, db: Session = Depends(get_db),
                 user: CurrentUser = Depends(get_current_user)):
    projet, _ = service.acces(db, project_id, user, "editor")
    document = arxiv_docs.document(body.doc_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found")
    deja = db.scalar(select(ProjectPaper.id).where(ProjectPaper.project_id == projet.id,
                                                   ProjectPaper.doc_id == body.doc_id))
    if deja:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This paper is already in the project.")
    lien = ProjectPaper(project_id=projet.id, doc_id=body.doc_id, added_by=user.id)
    db.add(lien)
    activity.journaliser(db, projet.id, user.id, "paper_added",
                         f"Added the paper « {document.get('title', body.doc_id)} »")
    db.commit()
    db.refresh(lien)
    return _lire(lien)


@router.delete("/projects/{project_id}/papers/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def detach_paper(project_id: str, doc_id: str, db: Session = Depends(get_db),
                 user: CurrentUser = Depends(get_current_user)):
    projet, _ = service.acces(db, project_id, user, "editor")
    lien = db.scalar(select(ProjectPaper).where(ProjectPaper.project_id == projet.id, ProjectPaper.doc_id == doc_id))
    if lien is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found in this project")
    titre = (arxiv_docs.document(doc_id) or {}).get("title", doc_id)
    activity.journaliser(db, projet.id, user.id, "paper_removed", f"Removed the paper « {titre} »")
    db.delete(lien)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me/papers/summary", response_model=MyPapersSummary)
def my_papers_summary(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    ids = [p.id for p, _ in service.projets_accessibles(db, user)]
    if not ids:
        return {"projects": 0, "papers": 0}
    nombre = db.scalar(select(func.count(distinct(ProjectPaper.doc_id))).where(ProjectPaper.project_id.in_(ids))) or 0
    return {"projects": len(ids), "papers": nombre}


@router.get("/me/papers/{doc_id}/projets", response_model=list[ProjetArticleChoix])
def my_projects_for_paper(doc_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    accessibles = service.projets_accessibles(db, user)
    ids = [p.id for p, _ in accessibles]
    deja = set(db.scalars(select(ProjectPaper.project_id).where(
        ProjectPaper.doc_id == doc_id, ProjectPaper.project_id.in_(ids))).all()) if ids else set()
    return [{"project_id": p.id, "title": p.title, "role": role, "attached": p.id in deja}
            for p, role in accessibles]
