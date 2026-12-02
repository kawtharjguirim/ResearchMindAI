"""
Historique de la personne connectée : ses questions à l'assistant (avec leur texte et le statut de la réponse),
ses sources et ses projets, et ses actions d'équipe et du journal de ses projets.

Les entrées sont rangées du plus récent au plus ancien. Les compteurs et le total portent sur toutes les
entrées ; la liste renvoyée est limitée à LIMIT entrées. Les questions posées avant l'ajout de cet historique
n'ont pas de texte enregistré : elles restent dans le tableau de bord, mais n'apparaissent pas ici.
"""
from collections import Counter
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.activity import ActivityEvent
from app.models.project import Project
from app.models.question_history import QuestionHistory
from app.models.source import Source, SourceStatus
from app.services.dashboard import NOT_COUNTED_TWICE
from app.services.papers import is_paper_id

LIMIT = 500
TYPES = ("question", "source", "project", "team", "research")
SOURCE_LABEL = {"pdf": "PDF", "web": "Web page", "figure": "Image", "video": "Video", "personal": "Personal document"}


def _aware(instant: datetime) -> datetime:
    """Les dates lues en base peuvent être sans fuseau (SQLite) : on les considère en UTC."""
    return instant if instant.tzinfo else instant.replace(tzinfo=timezone.utc)


def _lien_source(source_id: str, sources_pretes: set[str]) -> str | None:
    """Lien vers la page de la source, seulement si elle existe encore (sinon la page serait introuvable)."""
    if is_paper_id(source_id):
        return f"/papers/{source_id}"
    return f"/sources/{source_id}" if source_id in sources_pretes else None


def build(db: Session, user_id: str) -> dict:
    sources = db.query(Source).filter(Source.user_id == user_id).all()
    projets = db.query(Project).filter(Project.user_id == user_id).all()
    titres = {p.id: p.title for p in projets}
    sources_pretes = {s.id for s in sources if s.status == SourceStatus.ready}
    entrees: list[dict] = []

    for q in db.query(QuestionHistory).filter(QuestionHistory.user_id == user_id).all():
        entrees.append({
            "id": f"question-{q.id}", "type": "question", "title": q.question, "detail": q.source_title,
            "status": q.status or None, "link": _lien_source(q.source_id, sources_pretes), "when": _aware(q.created_at),
        })

    for s in sources:
        type_source = getattr(s.source_type, "value", s.source_type)
        entrees.append({
            "id": f"source-{s.id}", "type": "source", "title": s.title, "detail": SOURCE_LABEL.get(type_source, "Source"),
            "status": None, "link": f"/sources/{s.id}" if s.id in sources_pretes else None, "when": _aware(s.created_at),
        })

    for p in projets:
        entrees.append({
            "id": f"project-{p.id}", "type": "project", "title": p.title, "detail": "Project created",
            "status": None, "link": f"/research-twin?project={p.id}", "when": _aware(p.created_at),
        })

    for a in db.query(ActivityEvent).filter(ActivityEvent.actor_id == user_id).all():
        if a.action in NOT_COUNTED_TWICE:
            continue
        equipe = a.action.startswith(("member_", "invitation_"))
        lien = "/team" if equipe else (f"/research-twin?project={a.project_id}" if a.project_id in titres else None)
        entrees.append({
            "id": f"activity-{a.id}", "type": "team" if equipe else "research", "title": a.summary or a.action,
            "detail": titres.get(a.project_id, ""), "status": None, "link": lien, "when": _aware(a.created_at),
        })

    entrees.sort(key=lambda e: e["when"], reverse=True)
    compte = Counter(e["type"] for e in entrees)
    return {
        "items": entrees[:LIMIT],
        "counts": {**{t: compte.get(t, 0) for t in TYPES}, "all": len(entrees)},
        "total": len(entrees),
    }
