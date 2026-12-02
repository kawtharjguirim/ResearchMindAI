"""
Épingles de l'historique : une ligne par entrée épinglée par la personne (aujourd'hui, les sources).

L'identifiant d'entrée reprend celui de l'historique, par exemple « source-<id> ». Une entrée ne peut être
épinglée qu'une fois par personne.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class HistoryPin(Base):
    __tablename__ = "history_pins"
    __table_args__ = (UniqueConstraint("user_id", "entry_id", name="uq_history_pin_user_entry"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    entry_id: Mapped[str] = mapped_column(String(80), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
