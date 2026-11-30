"""
Journal d'activité d'un projet (phase 5) : qui a fait quoi.

L'annuaire retient l'email et le nom de chaque utilisateur vu par l'API (à chaque requête, seulement
si ce n'est pas déjà enregistré tel quel). Il permet d'afficher un auteur à partir de son identifiant.
Le journal garde pour chaque action sur un projet : l'auteur, l'action et un résumé lisible.
"""
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.activity import ActivityEvent, UserDirectory

PERSONNE_INCONNUE = "A member"


def memoriser_utilisateur(db: Session, user_id: str, email: str | None, full_name: str | None) -> None:
    """Enregistre ou met à jour l'annuaire ; ne touche la base que si quelque chose a changé."""
    email, full_name = email or "", full_name or ""
    ligne = db.get(UserDirectory, user_id)
    if ligne is None:
        db.add(UserDirectory(user_id=user_id, email=email, full_name=full_name))
        try:
            db.commit()
            return
        except IntegrityError:
            # Deux requêtes arrivées en même temps ont voulu créer la même ligne : l'autre a gagné.
            db.rollback()
            ligne = db.get(UserDirectory, user_id)
            if ligne is None:
                return
    if (ligne.email, ligne.full_name) != (email, full_name):
        ligne.email, ligne.full_name = email, full_name
        db.commit()


def libelle(db: Session, user_id: str) -> str:
    """Nom affiché d'un auteur : son email (ou son nom), ou « A member » s'il n'est pas connu."""
    ligne = db.get(UserDirectory, user_id)
    return (ligne.email or ligne.full_name or PERSONNE_INCONNUE) if ligne else PERSONNE_INCONNUE


def journaliser(db: Session, projet_id: str, acteur: str, action: str, resume: str) -> None:
    """Ajoute un événement à la session ; l'appelant valide (commit) avec le reste de son action."""
    db.add(ActivityEvent(project_id=projet_id, actor_id=acteur, action=action, summary=resume[:2000]))


def lire(db: Session, projet_id: str, limite: int = 200) -> list[dict]:
    """Événements d'un projet, du plus récent au plus ancien, avec le nom de leur auteur."""
    lignes = db.execute(
        select(ActivityEvent, UserDirectory)
        .outerjoin(UserDirectory, UserDirectory.user_id == ActivityEvent.actor_id)
        .where(ActivityEvent.project_id == projet_id)
        .order_by(ActivityEvent.created_at.desc())
        .limit(limite)
    ).all()
    return [{"id": e.id, "actor": (d.email or d.full_name or PERSONNE_INCONNUE) if d else PERSONNE_INCONNUE,
             "action": e.action, "summary": e.summary, "created_at": e.created_at} for e, d in lignes]
