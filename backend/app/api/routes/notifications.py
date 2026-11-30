"""
Notifications de l'utilisateur connecté (phase 6).

    GET  /me/notifications              les plus récentes, avec le nombre de non lues
    POST /me/notifications/read-all     marque toutes les notifications comme lues
    POST /me/notifications/{id}/read    marque une notification comme lue

Une personne ne voit et ne modifie que ses propres notifications : une autre renvoie 404.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.notification import Notification
from app.schemas.notifications import NotificationRead, NotificationsRead
from app.services import notifications

router = APIRouter(prefix="/me/notifications", tags=["notifications"])


def _lire(n: Notification) -> dict:
    return {"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "link": n.link,
            "read": n.read_at is not None, "created_at": n.created_at}


@router.get("", response_model=NotificationsRead)
def list_notifications(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return {"unread": notifications.non_lues(db, user.id),
            "items": [_lire(n) for n in notifications.lister(db, user.id)]}


@router.post("/read-all")
def read_all(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return {"marked": notifications.marquer_lues(db, user.id)}


@router.post("/{notification_id}/read", response_model=NotificationRead)
def read_one(notification_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    n = db.get(Notification, notification_id)
    if n is None or n.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    notifications.marquer_lues(db, user.id, [notification_id])
    db.refresh(n)
    return _lire(n)
