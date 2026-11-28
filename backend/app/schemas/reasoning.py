"""Schémas du Reasoning Agent : question posée au graphe validé, et réponse tracée jusqu'aux sources."""
from typing import Literal

from pydantic import BaseModel, Field, model_validator

Intent = Literal["overview", "related", "connection", "similar", "top", "gaps"]
NodeType = Literal["Method", "Dataset", "Result", "Concept", "Document"]


class ReasonRequest(BaseModel):
    """
    Une question en texte libre, ou une analyse déjà choisie dans l'interface (intent et entités) :
    dans ce cas, la question n'a pas à être interprétée.
    """
    question: str = Field(default="", max_length=500)
    intent: Intent | None = None
    entities: list[str] = Field(default_factory=list, max_length=2)   # identifiants de nœuds du graphe
    entity_type: NodeType | None = None

    @model_validator(mode="after")
    def question_ou_analyse(self):
        self.question = self.question.strip()
        if not self.question and self.intent is None:
            raise ValueError("Ask a question or choose an analysis")
        return self


class Evidence(BaseModel):
    phrase: str
    location: str


class EvidenceLink(BaseModel):
    """Relation validée (document → entité) et les phrases exactes qui la justifient."""
    document_id: str
    document_title: str
    document_key: str
    entity_id: str
    entity: str
    entity_type: str
    relation: str
    evidences: list[Evidence]


class ReasonItem(BaseModel):
    label: str
    node_ids: list[str]
    count: int
    note: str
    links: list[EvidenceLink]


class ReasonNode(BaseModel):
    id: str
    label: str
    type: str


class ReasonResponse(BaseModel):
    question: str
    intent: str | None
    understood_by: Literal["form", "rules", "llm", "none"]
    entities: list[ReasonNode]
    target_type: str | None
    status: Literal["answered", "no_result", "not_understood", "empty_graph"]
    answer: str
    items: list[ReasonItem]
    steps: list[str]
    spotlight: list[str]          # nœuds à mettre en évidence dans le graphe
    suggestions: list[ReasonNode]  # entités proposées quand la question n'a pas été comprise
