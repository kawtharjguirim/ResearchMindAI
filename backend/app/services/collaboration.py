"""
Accès aux projets partagés (phase 1).

Le propriétaire est celui de Project.user_id : il a tous les droits, sans ligne dans project_members.
Un membre actif a le rôle de son invitation. Les autres n'ont aucun accès et reçoivent la même réponse
404 qu'un projet inexistant, pour ne pas révéler quels identifiants de projets existent.

Ordre des rôles : reader (consulte) < editor (modifie) < owner (gère les membres et supprime le projet).
"""
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser
from app.models.collaboration import ProjectMember
from app.models.project import Project

ORDRE = {"reader": 1, "editor": 2, "owner": 3}


def role_de(db: Session, projet: Project, user: CurrentUser) -> str | None:
    """Rôle de l'utilisateur sur le projet, ou None s'il n'y a pas accès."""
    if projet.user_id == user.id:
        return "owner"
    membre = db.scalar(select(ProjectMember).where(
        ProjectMember.project_id == projet.id, ProjectMember.user_id == user.id, ProjectMember.status == "active"))
    return membre.role if membre else None


def acces(db: Session, project_id: str, user: CurrentUser, minimum: str) -> tuple[Project, str]:
    """Projet et rôle de l'utilisateur. 404 sans accès, 403 si le rôle ne suffit pas à l'action."""
    projet = db.scalar(select(Project).where(Project.id == project_id))
    role = role_de(db, projet, user) if projet is not None else None
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    if ORDRE[role] < ORDRE[minimum]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Your role on this project does not allow this action.")
    return projet, role


def projets_accessibles(db: Session, user: CurrentUser) -> list[tuple[Project, str]]:
    """Projets dont l'utilisateur est propriétaire ou membre actif, avec son rôle, du plus récent au plus ancien."""
    possedes = [(p, "owner") for p in db.scalars(select(Project).where(Project.user_id == user.id)).all()]
    partages = db.execute(
        select(Project, ProjectMember.role).join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user.id, ProjectMember.status == "active")
    ).all()
    vus = {p.id for p, _ in possedes}
    tous = possedes + [(p, role) for p, role in partages if p.id not in vus]
    return sorted(tous, key=lambda pr: pr[0].updated_at, reverse=True)


def invitations_de(db: Session, user: CurrentUser) -> list[tuple[ProjectMember, Project]]:
    """Invitations en attente adressées à l'email de l'utilisateur, les plus récentes d'abord."""
    if not user.email:
        return []
    lignes = db.execute(
        select(ProjectMember, Project).join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.email == user.email.lower(), ProjectMember.status == "pending")
        .order_by(ProjectMember.created_at.desc())
    ).all()
    return [(m, p) for m, p in lignes]


def invitation_de(db: Session, invitation_id: str, user: CurrentUser) -> tuple[ProjectMember, Project]:
    """Une invitation en attente adressée à cet utilisateur. 404 si elle n'existe pas ou n'est pas pour lui."""
    for membre, projet in invitations_de(db, user):
        if membre.id == invitation_id:
            return membre, projet
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found")
