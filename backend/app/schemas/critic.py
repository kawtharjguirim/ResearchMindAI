"""Schémas du Critic Agent : problèmes signalés dans le graphe validé, et décisions de l'utilisateur."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.reasoning import EvidenceLink

IssueKind = Literal["duplicate", "type_conflict", "contradiction", "weak_evidence"]


class CriticNode(BaseModel):
    id: str
    label: str
    type: str
    documents: int


class CriticTarget(BaseModel):
    """Relation visée par une suppression (preuve faible)."""
    document_id: str
    entity_id: str
    location: str


class CriticIssue(BaseModel):
    key: str
    kind: IssueKind
    title: str
    explanation: str
    nodes: list[CriticNode]
    links: list[EvidenceLink]
    actions: list[Literal["merge", "remove", "dismiss"]]
    suggested_keep: str | None
    target: CriticTarget | None


class CriticReport(BaseModel):
    counts: dict[str, int]
    issues: list[CriticIssue]
    total: int
    steps: list[str]


class CriticDecide(BaseModel):
    key: str = Field(min_length=1, max_length=700)
    action: Literal["merge", "remove", "dismiss"]
    keep: str | None = Field(default=None, max_length=400)   # entité gardée lors d'une fusion


class CriticDecisionRead(BaseModel):
    key: str
    kind: str
    decision: str
    summary: str
    created_at: datetime | None = None
