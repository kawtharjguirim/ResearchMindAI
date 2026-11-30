"""
Notifications (phase 6) : ce qui concerne une personne, à lire dans la cloche de la barre supérieure.

Une notification est créée par l'action d'une autre personne (invitation, réponse, changement de
rôle…). Elle n'est montrée qu'à son destinataire.
"""
from datetime import datetime, timezone

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models.activity import UserDirectory
from app.models.notification import Notification

LIMITE_LISTE = 30


def utilisateur_par_email(db: Session, email: str) -> str | None:
    """Identifiant de la personne déjà connue sous cet email (annuaire), ou None si elle ne s'est jamais connectée."""
    return db.scalar(select(UserDirectory.user_id).where(func.lower(UserDirectory.email) == email.strip().lower()))


def notifier(db: Session, user_id: str, kind: str, titre: str, corps: str = "", lien: str = "") -> None:
    """Ajoute une notification à la session ; l'appelant valide (commit) avec le reste de son action."""
    db.add(Notification(user_id=user_id, kind=kind, title=titre[:200], body=corps[:2000], link=lien[:300]))


def lister(db: Session, user_id: str) -> list[Notification]:
    """Les plus récentes d'abord."""
    return list(db.scalars(select(Notification).where(Notification.user_id == user_id)
                           .order_by(Notification.created_at.desc()).limit(LIMITE_LISTE)).all())


def non_lues(db: Session, user_id: str) -> int:
    return db.scalar(select(func.count()).select_from(Notification).where(
        Notification.user_id == user_id, Notification.read_at.is_(None))) or 0


def marquer_lues(db: Session, user_id: str, ids: list[str] | None = None) -> int:
    """Marque comme lues les notifications de l'utilisateur : toutes, ou seulement celles de `ids`."""
    requete = update(Notification).where(Notification.user_id == user_id, Notification.read_at.is_(None))
    if ids is not None:
        requete = requete.where(Notification.id.in_(ids))
    resultat = db.execute(requete.values(read_at=datetime.now(timezone.utc)))
    db.commit()
    return resultat.rowcount or 0
