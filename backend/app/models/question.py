"""
Questions posées à l'assistant : une ligne par réponse obtenue, pour le tableau de bord de la personne.

Une question est rattachée à l'utilisateur qui l'a posée, à la source interrogée et, si la source appartient
à un projet, à ce projet. Les réponses sur les articles de la bibliothèque n'ont pas de projet.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class QuestionLog(Base):
    __tablename__ = "question_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    project_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    source_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True, nullable=False)
