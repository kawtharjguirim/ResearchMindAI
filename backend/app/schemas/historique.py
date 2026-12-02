"""Historique de la personne connectée : une entrée par question, source, projet ou action d'équipe."""
from datetime import datetime

from pydantic import BaseModel


class HistoryItemRead(BaseModel):
    id: str  # identifiant de l'entrée, par exemple « source-<id> »
    ref: str = ""  # identifiant de l'objet lui-même (source, projet, question, action)
    type: str  # question, source, project, team ou research
    title: str
    detail: str = ""
    status: str | None = None  # statut de la réponse, pour les questions : repondu, confiance_faible, hors_sujet
    link: str | None = None
    pinned: bool = False  # épinglée par la personne (seulement les sources)
    when: datetime


class HistoryRead(BaseModel):
    items: list[HistoryItemRead]
    counts: dict[str, int]  # nombre d'entrées par type, et « all »
    total: int
