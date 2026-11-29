"""
Membres d'un projet partagé. Le propriétaire reste celui de Project.user_id : il n'a pas de ligne ici.

ProjectMember : une personne invitée sur un projet, identifiée par son email. `user_id` est renseigné
quand elle accepte l'invitation ; son email, présent dans le jeton de connexion, doit correspondre.
role   : editor (ajoute et modifie) ou reader (consulte).
status : pending (invitation non acceptée) ou active.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class ProjectMember(Base):
    __tablename__ = "project_members"
    __table_args__ = (UniqueConstraint("project_id", "email", name="uq_membre_projet"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id", ondelete="CASCADE"),
                                            index=True, nullable=False)
    email: Mapped[str] = mapped_column(String(320), index=True, nullable=False)   # en minuscules
    user_id: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    role: Mapped[str] = mapped_column(String(16), nullable=False)                 # editor, reader
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)  # pending, active
    invited_by: Mapped[str] = mapped_column(String(64), nullable=False)           # user_id du propriétaire
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
