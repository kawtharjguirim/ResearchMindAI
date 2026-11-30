"""Schémas des notifications : liste de l'utilisateur et nombre de non lues."""
from datetime import datetime

from pydantic import BaseModel


class NotificationRead(BaseModel):
    id: str
    kind: str
    title: str
    body: str
    link: str
    read: bool
    created_at: datetime


class NotificationsRead(BaseModel):
    unread: int
    items: list[NotificationRead]
