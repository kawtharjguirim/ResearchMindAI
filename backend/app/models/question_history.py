"""
Historique des questions posées à l'assistant : le texte, la source interrogée et le statut de la réponse.

Table distincte de question_logs (qui ne garde que la date et la source, pour le tableau de bord) : la table
existante n'est pas modifiée. Seules les questions posées après cette version ont un texte enregistré.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class QuestionHistory(Base):
    __tablename__ = "question_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    project_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    source_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    source_title: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    question: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    # Statut de la réponse : repondu, confiance_faible ou hors_sujet.
    status: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True, nullable=False)
