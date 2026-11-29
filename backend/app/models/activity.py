"""
Journal d'activité et annuaire des auteurs (phase 5 : qui a fait quoi).

UserDirectory : email et nom de chaque utilisateur vu par l'API, pour afficher l'auteur d'une action.
ActivityEvent : une action sur un projet (membre invité, source ajoutée, proposition validée, décision…).
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class UserDirectory(Base):
    __tablename__ = "user_directory"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)   # Supabase user id (claim sub)
    email: Mapped[str] = mapped_column(String(320), default="", nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)


class ActivityEvent(Base):
    __tablename__ = "activity_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id", ondelete="CASCADE"),
                                            index=True, nullable=False)
    actor_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    # member_invited, member_joined, member_role, member_removed, member_left, invitation_cancelled,
    # source_added, source_deleted, extraction_started, proposal_approved, proposal_rejected,
    # proposals_approved, critic_decision, et les actions du Research Twin (item_created, etc.)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
