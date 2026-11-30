"""Schémas des articles rattachés aux projets."""
from datetime import datetime

from pydantic import BaseModel, Field


class AttachBody(BaseModel):
    doc_id: str = Field(min_length=1, max_length=64)


class ProjectPaperRead(BaseModel):
    doc_id: str
    title: str
    domain: str
    added_at: datetime


class MyPapersSummary(BaseModel):
    projects: int   # projets auxquels j'ai accès
    papers: int     # articles distincts rattachés à au moins un de ces projets


class ProjetArticleChoix(BaseModel):
    project_id: str
    title: str
    role: str
    attached: bool   # l'article est-il déjà dans ce projet ?
