"""
Partage d'un projet : membres, invitations et rôles (phase 1).

    GET    /projects/{id}/members                  membres et invitations (tout membre)
    POST   /projects/{id}/members                  invite une personne par email (propriétaire)
    PATCH  /projects/{id}/members/{membre_id}      change le rôle d'un membre (propriétaire)
    DELETE /projects/{id}/members/{membre_id}      retire un membre, annule une invitation, ou quitte (propriétaire, ou le membre lui-même)
    GET    /me/invitations                         invitations reçues, en attente
    POST   /me/invitations/{id}/accept             accepte une invitation
    POST   /me/invitations/{id}/decline            refuse une invitation
"""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.collaboration import ProjectMember
from app.models.project import Project
from app.schemas.collaboration import ActivityRead, InvitationRead, MemberInvite, MemberInvited, MemberRead, MemberUpdate
from app.services import activity
from app.services import collaboration as service
from app.services import courriel, notifications

router = APIRouter(tags=["collaboration"])


def _lire_membre(m: ProjectMember) -> dict:
    return {"id": m.id, "email": m.email, "role": m.role, "status": m.status, "invited_at": m.created_at}


def _lire_invitation(membre: ProjectMember, projet: Project) -> dict:
    return {"id": membre.id, "project_id": projet.id, "project_title": projet.title,
            "role": membre.role, "invited_at": membre.created_at}


def _membre(db: Session, project_id: str, membre_id: str) -> ProjectMember:
    membre = db.scalar(select(ProjectMember).where(ProjectMember.id == membre_id,
                                                   ProjectMember.project_id == project_id))
    if membre is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    return membre


@router.get("/projects/{project_id}/members", response_model=list[MemberRead])
def list_members(project_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    service.acces(db, project_id, user, "reader")
    lignes = db.scalars(select(ProjectMember).where(ProjectMember.project_id == project_id)
                        .order_by(ProjectMember.created_at)).all()
    return [_lire_membre(m) for m in lignes]


@router.post("/projects/{project_id}/members", response_model=MemberInvited, status_code=status.HTTP_201_CREATED)
def invite(project_id: str, body: MemberInvite, background: BackgroundTasks, db: Session = Depends(get_db),
           user: CurrentUser = Depends(get_current_user)):
    projet, _ = service.acces(db, project_id, user, "owner")
    if user.email and body.email == user.email.lower():
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="You already own this project.")
    deja = db.scalar(select(ProjectMember.id).where(ProjectMember.project_id == projet.id,
                                                    ProjectMember.email == body.email))
    if deja:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This person is already invited to the project.")
    membre = ProjectMember(project_id=projet.id, email=body.email, role=body.role, status="pending",
                           invited_by=user.id)
    db.add(membre)
    activity.journaliser(db, projet.id, user.id, "member_invited", f"Invited {membre.email} as {membre.role}")
    destinataire = notifications.utilisateur_par_email(db, membre.email)
    if destinataire:
        notifications.notifier(db, destinataire, "invitation_received", f"Invitation to « {projet.title} »",
                               f"You are invited to collaborate as {membre.role}. Accept or decline it on the invitations page.",
                               "/invitations")
    db.commit()
    db.refresh(membre)
    # Email envoyé après la réponse : un SMTP lent ou en panne ne bloque pas l'invitation.
    background.add_task(courriel.envoyer_invitation, membre.email, projet.title, membre.role)
    return _lire_membre(membre) | {"courriel_configure": courriel.configure()}


@router.patch("/projects/{project_id}/members/{membre_id}", response_model=MemberRead)
def change_role(project_id: str, membre_id: str, body: MemberUpdate, db: Session = Depends(get_db),
                user: CurrentUser = Depends(get_current_user)):
    projet, _ = service.acces(db, project_id, user, "owner")
    membre = _membre(db, project_id, membre_id)
    membre.role = body.role
    if membre.user_id:
        notifications.notifier(db, membre.user_id, "member_role_changed", f"Your role on « {projet.title} » changed",
                               f"You are now {membre.role} on this project.", f"/research-twin?project={project_id}")
    activity.journaliser(db, project_id, user.id, "member_role", f"Changed {membre.email} to {membre.role}")
    db.commit()
    db.refresh(membre)
    return _lire_membre(membre)


@router.delete("/projects/{project_id}/members/{membre_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove(project_id: str, membre_id: str, db: Session = Depends(get_db),
           user: CurrentUser = Depends(get_current_user)):
    projet, role = service.acces(db, project_id, user, "reader")
    membre = _membre(db, project_id, membre_id)
    if role != "owner" and membre.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the owner can remove other members.")
    if membre.status == "pending":
        activity.journaliser(db, project_id, user.id, "invitation_cancelled", f"Cancelled the invitation for {membre.email}")
    elif role == "owner":
        activity.journaliser(db, project_id, user.id, "member_removed", f"Removed {membre.email}")
    else:
        activity.journaliser(db, project_id, user.id, "member_left", "Left the project")
    if membre.status == "active" and membre.user_id:
        if role == "owner":
            notifications.notifier(db, membre.user_id, "member_removed", f"Removed from « {projet.title} »",
                                   "The owner removed you from this project.", "/team")
        else:
            notifications.notifier(db, projet.user_id, "member_left", f"{membre.email} left « {projet.title} »", "", "/team")
    db.delete(membre)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me/invitations", response_model=list[InvitationRead])
def my_invitations(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return [_lire_invitation(m, p) for m, p in service.invitations_de(db, user)]


@router.post("/me/invitations/{invitation_id}/accept", response_model=InvitationRead)
def accept(invitation_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    membre, projet = service.invitation_de(db, invitation_id, user)
    membre.user_id = user.id
    membre.status = "active"
    activity.journaliser(db, membre.project_id, user.id, "member_joined", f"Joined as {membre.role}")
    notifications.notifier(db, projet.user_id, "invitation_accepted", f"{membre.email} joined « {projet.title} »",
                           f"Joined as {membre.role}.", "/team")
    db.commit()
    db.refresh(membre)
    return _lire_invitation(membre, projet)


@router.post("/me/invitations/{invitation_id}/decline", status_code=status.HTTP_204_NO_CONTENT)
def decline(invitation_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    membre, projet = service.invitation_de(db, invitation_id, user)
    notifications.notifier(db, projet.user_id, "invitation_declined", f"{membre.email} declined « {projet.title} »", "", "/team")
    db.delete(membre)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/projects/{project_id}/activity", response_model=list[ActivityRead])
def project_activity(project_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Qui a fait quoi sur le projet, du plus récent au plus ancien. Lecture pour tout membre."""
    service.acces(db, project_id, user, "reader")
    return activity.lire(db, project_id)
