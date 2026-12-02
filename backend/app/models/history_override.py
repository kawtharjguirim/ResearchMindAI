"""
Personnalisation de l'historique, par personne et par entrée : un titre propre, ou le retrait de l'entrée.

Ne modifie jamais l'objet d'origine (question posée, action du journal) : c'est une vue personnelle de l'historique.
Les sources et les projets se renomment et se suppriment depuis leur propre objet.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class HistoryOverride(Base):
    __tablename__ = "history_overrides"
    __table_args__ = (UniqueConstraint("user_id", "entry_id", name="uq_history_override_user_entry"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    entry_id: Mapped[str] = mapped_column(String(80), nullable=False)
    title: Mapped[str | None] = mapped_column(String(300), nullable=True)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)
