"""Schémas du Research Twin : validation des entrées et forme des réponses."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.project import ProjectStatus

Section = Literal["objective", "hypothesis", "method", "dataset", "experiment", "result", "limitation", "gap"]
SECTIONS: tuple[str, ...] = ("objective", "hypothesis", "method", "dataset", "experiment", "result", "limitation", "gap")

# Statuts autorisés par section ; le premier est la valeur par défaut. Section absente : pas de statut.
STATUTS: dict[str, tuple[str, ...]] = {
    "objective": ("not_started", "in_progress", "achieved"),
    "hypothesis": ("proposed", "supported", "rejected", "needs_review"),
    "experiment": ("planned", "running", "completed"),
    "gap": ("open", "explored"),
}

# Champs propres à chaque section, rangés dans `details`.
DETAILS: dict[str, tuple[str, ...]] = {
    "objective": (),
    "hypothesis": ("evidence",),
    "method": ("architecture", "approach", "reason"),
    "dataset": ("link",),
    "experiment": ("parameters", "dataset"),
    "result": ("metrics", "related"),
    "limitation": ("origin",),      # paper, own, technical
    "gap": ("kind",),               # underexplored, recurring_limitation, contradiction, untested_method, future_direction
}


def statut_par_defaut(section: str) -> str:
    return STATUTS.get(section, ("",))[0]


class SourceRef(BaseModel):
    document_key: str = Field(max_length=120)
    document_title: str = Field(default="", max_length=300)
    location: str = Field(default="", max_length=40)
    excerpt: str = Field(default="", max_length=2000)


def _verifier_statut(section: str, statut: str | None) -> None:
    if statut is None or statut == "":
        return
    autorises = STATUTS.get(section, ())
    if statut not in autorises:
        raise ValueError(f"Invalid status '{statut}' for section '{section}'. Allowed: {', '.join(autorises) or 'none'}")


def _verifier_details(section: str, details: dict[str, str] | None) -> None:
    if not details:
        return
    inconnus = set(details) - set(DETAILS.get(section, ()))
    if inconnus:
        raise ValueError(f"Unknown fields for section '{section}': {', '.join(sorted(inconnus))}")


class TwinItemCreate(BaseModel):
    section: Section
    title: str = Field(min_length=1, max_length=300)
    description: str = Field(default="", max_length=5000)
    status: str | None = None
    progress: int = Field(default=0, ge=0, le=100)
    details: dict[str, str] = Field(default_factory=dict)
    sources: list[SourceRef] = Field(default_factory=list, max_length=20)

    @field_validator("title")
    @classmethod
    def strip_title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Title cannot be empty")
        return v

    @model_validator(mode="after")
    def coherence(self):
        _verifier_statut(self.section, self.status)
        _verifier_details(self.section, self.details)
        return self


class TwinItemUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = Field(default=None, max_length=5000)
    status: str | None = None
    progress: int | None = Field(default=None, ge=0, le=100)
    details: dict[str, str] | None = None
    sources: list[SourceRef] | None = Field(default=None, max_length=20)


class TwinItemRead(BaseModel):
    id: str
    section: str
    title: str
    description: str
    status: str
    progress: int
    details: dict
    sources: list
    origin: str
    created_at: datetime
    updated_at: datetime


class TwinUpdate(BaseModel):
    """Champs de la fiche ; les champs du projet (titre, problématique, question…) sont repris ici."""
    title: str | None = Field(default=None, min_length=1, max_length=300)
    problem: str | None = Field(default=None, max_length=10000)
    research_question: str | None = Field(default=None, max_length=5000)
    status: ProjectStatus | None = None
    progress: int | None = Field(default=None, ge=0, le=100)
    description: str | None = Field(default=None, max_length=5000)
    related_questions: list[str] | None = Field(default=None, max_length=30)
    context: str | None = Field(default=None, max_length=10000)
    challenges: str | None = Field(default=None, max_length=10000)
    main_objective: str | None = Field(default=None, max_length=5000)

    @field_validator("related_questions")
    @classmethod
    def nettoyer(cls, v: list[str] | None) -> list[str] | None:
        return None if v is None else [q.strip() for q in v if q.strip()]


class TwinCounts(BaseModel):
    sources: int
    objectives: int
    hypotheses: int
    experiments: int
    pending_suggestions: int


class TwinRead(BaseModel):
    project_id: str
    role: str = "owner"   # rôle de l'utilisateur sur le projet : owner, editor ou reader
    title: str
    problem: str
    research_question: str
    status: ProjectStatus
    progress: int
    description: str
    related_questions: list[str]
    context: str
    challenges: str
    main_objective: str
    created_at: datetime
    updated_at: datetime
    counts: TwinCounts
    items: list[TwinItemRead]


class SuggestionRead(BaseModel):
    id: str
    section: str
    title: str
    description: str
    document_key: str
    document_title: str
    location: str
    excerpt: str
    verification_status: str
    status: str
    created_at: datetime
    decided_at: datetime | None


class SuggestionAccept(BaseModel):
    """Modifications facultatives avant d'accepter (bouton « Edit »)."""
    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = Field(default=None, max_length=5000)
    section: Section | None = None


class AnswerToTwin(BaseModel):
    """
    Citation d'une réponse de l'assistant ajoutée au Twin : soit un nouvel élément (section et
    titre), soit une preuve jointe à un élément existant (item_id), par exemple une hypothèse.
    """
    source_id: str = Field(min_length=1, max_length=64)
    excerpt: str = Field(min_length=1, max_length=2000)     # phrase citée par la réponse
    location: str = Field(default="", max_length=40)        # horodatage ou page de la citation
    item_id: str | None = Field(default=None, max_length=64)
    section: Section | None = None
    title: str | None = Field(default=None, max_length=300)
    description: str = Field(default="", max_length=5000)

    @model_validator(mode="after")
    def cible(self):
        if self.item_id is None:
            if self.section is None or not (self.title or "").strip():
                raise ValueError("Give an item_id, or a section and a title")
            self.title = self.title.strip()
        return self


class HistoryRead(BaseModel):
    id: str
    action: str
    section: str
    summary: str
    created_at: datetime
    actor: str = ""   # email de l'auteur du changement (ou « A member »)
