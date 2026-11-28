"""
Research Twin : représentation structurée et évolutive d'un projet de recherche.

ResearchTwin   : fiche du projet (description, questions liées, contexte, défis, objectif principal).
                 Le titre, la problématique, la question, le statut et l'avancement restent sur Project.
TwinItem       : un élément d'une section (objectif, hypothèse, méthode, jeu de données, expérience,
                 résultat, limitation, piste de recherche). Une seule table pour toutes les sections :
                 les champs propres à une section vont dans `details`, et les références dans `sources`.
TwinSuggestion : une proposition de l'IA, tirée d'une source du projet, en attente de validation.
TwinHistory    : journal des changements validés (chronologie du projet).

Chaque ligne porte le projet et l'utilisateur : toutes les requêtes filtrent sur les deux.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class ResearchTwin(Base):
    __tablename__ = "research_twins"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id", ondelete="CASCADE"),
                                            unique=True, index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    related_questions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    context: Mapped[str] = mapped_column(Text, default="", nullable=False)        # contexte et motivation
    challenges: Mapped[str] = mapped_column(Text, default="", nullable=False)     # défis existants
    main_objective: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)


class TwinItem(Base):
    __tablename__ = "twin_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id", ondelete="CASCADE"),
                                            index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    # objective, hypothesis, method, dataset, experiment, result, limitation, gap
    section: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)        # objectifs
    details: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)       # champs propres à la section
    sources: Mapped[list] = mapped_column(JSON, default=list, nullable=False)       # [{document_key, document_title, location, excerpt}]
    origin: Mapped[str] = mapped_column(String(16), default="manual", nullable=False)  # manual, suggestion, assistant
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)


class TwinSuggestion(Base):
    __tablename__ = "twin_suggestions"
    __table_args__ = (
        # La même information, tirée du même passage, n'est proposée qu'une fois.
        UniqueConstraint("project_id", "section", "normalized_title", "document_key", "location",
                         name="uq_suggestion_twin"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id", ondelete="CASCADE"),
                                            index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    section: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    normalized_title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    document_key: Mapped[str] = mapped_column(String(120), nullable=False)
    document_title: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    location: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    excerpt: Mapped[str] = mapped_column(Text, nullable=False)                     # phrase exacte de la source
    verification_status: Mapped[str] = mapped_column(String(16), nullable=False)   # VERIFIED, NEEDS_REVIEW
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)  # pending, accepted, rejected
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TwinHistory(Base):
    __tablename__ = "twin_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id", ondelete="CASCADE"),
                                            index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    # twin_created, overview_updated, question_updated, item_created, item_updated, item_deleted,
    # suggestion_accepted, suggestion_rejected, answer_added (citation d'une réponse de l'assistant)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    section: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
