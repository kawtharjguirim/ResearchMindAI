"""
Portée d'un graphe de connaissances (phase 3) : un graphe par projet partagé, et un graphe personnel.

La portée est stockée dans les colonnes qui identifient aujourd'hui le propriétaire du graphe :
  - la propriété `owner` des entités, relations et liens entre sources, dans Neo4j ;
  - la colonne `user_id` des propositions, décisions du Critic Agent, alias et tâches du graphe.

Valeur de la portée :
  - un identifiant utilisateur : graphe personnel (sources sans projet, corpus d'articles) ;
  - « projet:<id> » : graphe partagé du projet, lu et modifié selon le rôle sur ce projet.
"""
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser
from app.models.project import Project
from app.models.source import Source
from app.services import collaboration

PREFIXE = "projet:"


def de_projet(project_id: str) -> str:
    return f"{PREFIXE}{project_id}"


def projet_de(portee: str) -> str | None:
    """Identifiant du projet d'une portée, ou None pour un graphe personnel."""
    return portee[len(PREFIXE):] if portee.startswith(PREFIXE) else None


def de_source(source: Source) -> str:
    """Portée à laquelle contribue une source : celle de son projet, ou celle de son auteur si elle n'en a pas."""
    return de_projet(source.project_id) if source.project_id else source.user_id


def pour(db: Session, user: CurrentUser, project_id: str | None, minimum: str) -> str:
    """Portée demandée : le graphe du projet (si le rôle suffit à l'action), ou le graphe personnel."""
    if project_id:
        collaboration.acces(db, project_id, user, minimum)
        return de_projet(project_id)
    return user.id


def controler(db: Session, portee: str, user: CurrentUser, minimum: str, introuvable: str) -> None:
    """
    Contrôle l'accès à une portée déjà connue (proposition, tâche). 404 sans accès, pour ne pas révéler
    l'existence des données ; 403 si le rôle existe mais ne suffit pas à l'action.
    """
    projet_id = projet_de(portee)
    if projet_id is None:
        if portee != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=introuvable)
        return
    projet = db.get(Project, projet_id)
    role = collaboration.role_de(db, projet, user.id) if projet is not None else None
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=introuvable)
    if collaboration.ORDRE[role] < collaboration.ORDRE[minimum]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Your role on this project does not allow this action.")
