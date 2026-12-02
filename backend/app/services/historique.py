"""
Historique de la personne connectée : ses questions à l'assistant (avec leur texte et le statut de la réponse),
ses sources et projets, et ses actions d'équipe et du journal de ses projets.

Chaque entrée peut être épinglée. Les sources et les projets se renomment et se suppriment depuis leur propre
objet. Les questions et les actions du journal se renomment, ou se retirent de l'historique seulement : l'objet
d'origine reste en place. Les questions posées avant l'ajout de cet historique n'ont pas de texte enregistré.
"""
from collections import Counter
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.activity import ActivityEvent
from app.models.history_override import HistoryOverride
from app.models.history_pin import HistoryPin
from app.models.project import Project
from app.models.question_history import QuestionHistory
from app.models.source import Source, SourceStatus
from app.services.dashboard import NOT_COUNTED_TWICE
from app.services.papers import is_paper_id

LIMIT = 500
TYPES = ("question", "source", "project", "team", "research")
SOURCE_LABEL = {"pdf": "PDF", "web": "Web page", "figure": "Image", "video": "Video", "personal": "Personal document"}
# Préfixe de l'identifiant d'entrée, et type qu'il désigne.
PREFIXES = (("question-", "question"), ("source-", "source"), ("project-", "project"), ("activity-", "activity"))
# Types renommés et supprimés depuis leur propre objet, et non depuis l'historique.
OBJETS = ("source", "project")


def _aware(instant: datetime) -> datetime:
    """Les dates lues en base peuvent être sans fuseau (SQLite) : on les considère en UTC."""
    return instant if instant.tzinfo else instant.replace(tzinfo=timezone.utc)


def _lien_source(source_id: str, sources_pretes: set[str]) -> str | None:
    """Lien vers la page de la source, seulement si elle existe encore (sinon la page serait introuvable)."""
    if is_paper_id(source_id):
        return f"/papers/{source_id}"
    return f"/sources/{source_id}" if source_id in sources_pretes else None


def _type_de(entree: str) -> str:
    for prefixe, type_ in PREFIXES:
        if entree.startswith(prefixe):
            return type_
    raise ValueError("Unknown history entry")


def _appartient(db: Session, user_id: str, entree: str) -> str:
    """Type de l'entrée, si l'objet qu'elle désigne appartient à la personne. LookupError sinon."""
    type_ = _type_de(entree)
    identifiant = entree.split("-", 1)[1]
    if type_ == "question":
        objet = db.get(QuestionHistory, identifiant)
        ok = objet is not None and objet.user_id == user_id
    elif type_ == "source":
        objet = db.get(Source, identifiant)
        ok = objet is not None and objet.user_id == user_id
    elif type_ == "project":
        objet = db.get(Project, identifiant)
        ok = objet is not None and objet.user_id == user_id
    else:
        objet = db.get(ActivityEvent, identifiant)
        ok = objet is not None and objet.actor_id == user_id
    if not ok:
        raise LookupError("History entry not found")
    return type_


def build(db: Session, user_id: str) -> dict:
    sources = db.query(Source).filter(Source.user_id == user_id).all()
    projets = db.query(Project).filter(Project.user_id == user_id).all()
    titres = {p.id: p.title for p in projets}
    sources_pretes = {s.id for s in sources if s.status == SourceStatus.ready}
    epinglees = {p.entry_id for p in db.query(HistoryPin).filter(HistoryPin.user_id == user_id).all()}
    personnalisees = {o.entry_id: o for o in db.query(HistoryOverride).filter(HistoryOverride.user_id == user_id).all()}
    entrees: list[dict] = []

    for q in db.query(QuestionHistory).filter(QuestionHistory.user_id == user_id).all():
        entrees.append({
            "id": f"question-{q.id}", "ref": q.id, "type": "question", "title": q.question, "detail": q.source_title,
            "status": q.status or None, "link": _lien_source(q.source_id, sources_pretes), "when": _aware(q.created_at),
        })

    for s in sources:
        type_source = getattr(s.source_type, "value", s.source_type)
        entrees.append({
            "id": f"source-{s.id}", "ref": s.id, "type": "source", "title": s.title,
            "detail": SOURCE_LABEL.get(type_source, "Source"), "status": None,
            "link": f"/sources/{s.id}" if s.id in sources_pretes else None, "when": _aware(s.created_at),
        })

    for p in projets:
        entrees.append({
            "id": f"project-{p.id}", "ref": p.id, "type": "project", "title": p.title, "detail": "Project created",
            "status": None, "link": f"/research-twin?project={p.id}", "when": _aware(p.created_at),
        })

    for a in db.query(ActivityEvent).filter(ActivityEvent.actor_id == user_id).all():
        if a.action in NOT_COUNTED_TWICE:
            continue
        equipe = a.action.startswith(("member_", "invitation_"))
        lien = "/team" if equipe else (f"/research-twin?project={a.project_id}" if a.project_id in titres else None)
        entrees.append({
            "id": f"activity-{a.id}", "ref": a.id, "type": "team" if equipe else "research", "title": a.summary or a.action,
            "detail": titres.get(a.project_id, ""), "status": None, "link": lien, "when": _aware(a.created_at),
        })

    # Entrées retirées de l'historique, titres personnels et épingles.
    visibles = []
    for e in entrees:
        perso = personnalisees.get(e["id"])
        if perso is not None and perso.hidden:
            continue
        if perso is not None and perso.title:
            e["title"] = perso.title
        e["pinned"] = e["id"] in epinglees
        visibles.append(e)

    visibles.sort(key=lambda e: e["when"], reverse=True)
    compte = Counter(e["type"] for e in visibles)
    return {
        "items": visibles[:LIMIT],
        "counts": {**{t: compte.get(t, 0) for t in TYPES}, "all": len(visibles)},
        "total": len(visibles),
    }


def epingler(db: Session, user_id: str, entree: str) -> None:
    """Épingle une entrée de l'historique. ValueError si le type est inconnu, LookupError si l'objet n'existe pas
    ou n'appartient pas à la personne. Épingler deux fois ne fait rien."""
    _appartient(db, user_id, entree)
    if db.query(HistoryPin).filter_by(user_id=user_id, entry_id=entree).first() is None:
        db.add(HistoryPin(user_id=user_id, entry_id=entree))
        db.commit()


def desepingler(db: Session, user_id: str, entree: str) -> None:
    """Retire l'épingle d'une entrée. Sans effet si elle n'était pas épinglée."""
    db.query(HistoryPin).filter_by(user_id=user_id, entry_id=entree).delete()
    db.commit()


def _personnalisation(db: Session, user_id: str, entree: str) -> HistoryOverride:
    ligne = db.query(HistoryOverride).filter_by(user_id=user_id, entry_id=entree).first()
    if ligne is None:
        ligne = HistoryOverride(user_id=user_id, entry_id=entree, hidden=False)
        db.add(ligne)
    return ligne


def renommer(db: Session, user_id: str, entree: str, titre: str) -> None:
    """Donne un titre personnel à une question ou à une action du journal, dans l'historique seulement."""
    if _appartient(db, user_id, entree) in OBJETS:
        raise ValueError("Sources and projects are renamed from their own page")
    _personnalisation(db, user_id, entree).title = titre[:300]
    db.commit()


def masquer(db: Session, user_id: str, entree: str) -> None:
    """Retire une question ou une action du journal de l'historique. L'objet d'origine reste en place."""
    if _appartient(db, user_id, entree) in OBJETS:
        raise ValueError("Sources and projects are deleted from their own page")
    _personnalisation(db, user_id, entree).hidden = True
    db.commit()
