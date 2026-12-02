"""
Tableau de bord de la personne connectée : son activité par jour, par semaine, par mois et par année.

Une action compte pour la personne qui l'a faite :
- project : projet créé ;
- source : source importée ;
- question : question posée à l'assistant ;
- team : membre invité ou invitation (équipe) ;
- research : autre action du journal (Research Twin, graphe, propositions, extraction).

Les jours sont comptés dans le fuseau horaire du navigateur : le client envoie son décalage en minutes.
"""
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.activity import ActivityEvent
from app.models.project import Project
from app.models.question import QuestionLog
from app.models.source import Source, SourceStatus

TYPES = ("project", "source", "question", "team", "research")
DAYS_SHOWN = 30
WEEKS_SHOWN = 12
# Plages du graphique : nombre de barres, et durée couverte (pour comparer à la période précédente).
BARS = {"7d": 7, "30d": 30, "3m": 13, "6m": 26, "1y": 12}
SPAN_DAYS = {"7d": 7, "30d": 30, "3m": 91, "6m": 182, "1y": 365}
# Ces actions du journal sont déjà comptées par les sources elles-mêmes : on ne les compte pas deux fois.
NOT_COUNTED_TWICE = {"source_added", "source_deleted"}


def _local(instant: datetime, offset_min: int) -> datetime:
    """Date et heure de l'événement dans le fuseau du navigateur, sans information de fuseau."""
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    return (instant - timedelta(minutes=offset_min)).replace(tzinfo=None)


def _events(db: Session, user_id: str, offset_min: int) -> list[dict]:
    """Toutes les actions de la personne, avec leur type, leur libellé et leur date locale."""
    out: list[dict] = []
    for p in db.query(Project).filter(Project.user_id == user_id).all():
        out.append({"type": "project", "label": p.title, "when": _local(p.created_at, offset_min)})
    for s in db.query(Source).filter(Source.user_id == user_id).all():
        out.append({"type": "source", "label": s.title, "when": _local(s.created_at, offset_min)})
    for q in db.query(QuestionLog).filter(QuestionLog.user_id == user_id).all():
        out.append({"type": "question", "label": "Question to the assistant", "when": _local(q.created_at, offset_min)})
    for a in db.query(ActivityEvent).filter(ActivityEvent.actor_id == user_id).all():
        if a.action in NOT_COUNTED_TWICE:
            continue
        kind = "team" if a.action.startswith(("member_", "invitation_")) else "research"
        out.append({"type": kind, "label": a.summary or a.action, "when": _local(a.created_at, offset_min)})
    return out


def counts(db: Session, user_id: str) -> dict:
    """Chiffres du tableau de bord de la page Projets : sources prêtes et questions posées."""
    ready = (
        db.query(func.count(Source.id))
        .filter(Source.user_id == user_id, Source.status == SourceStatus.ready)
        .scalar()
        or 0
    )
    questions = db.query(func.count(QuestionLog.id)).filter(QuestionLog.user_id == user_id).scalar() or 0
    return {"indexed_sources": ready, "questions_asked": questions}


def _trend(current: int, previous: int) -> dict:
    """Évolution entre la période précédente et la période choisie, en pourcentage."""
    if previous == 0:
        change = 100 if current > 0 else 0
    else:
        change = round((current - previous) / previous * 100)
    return {"current": current, "previous": previous, "change": change}


def build(db: Session, user_id: str, year: int | None, offset_min: int, range_key: str = "30d") -> dict:
    """Le tableau de bord complet, pour la plage et l'année choisies."""
    today = _local(datetime.now(timezone.utc), offset_min).date()
    events = _events(db, user_id, offset_min)

    per_day: dict[date, Counter] = {}
    for e in events:
        per_day.setdefault(e["when"].date(), Counter())[e["type"]] += 1

    def between(start: date, end: date) -> Counter:  # fin exclue
        total: Counter = Counter()
        d = start
        while d < end:
            total.update(per_day.get(d, Counter()))
            d += timedelta(days=1)
        return total

    def bucket(start: date, end: date) -> dict:
        c = between(start, end)
        return {"start": start.isoformat(), "total": sum(c.values()), "by_type": {t: c.get(t, 0) for t in TYPES}}

    selected = year or today.year
    first_year = min([e["when"].year for e in events], default=today.year)
    years = [
        {"year": y, "total": sum(between(date(y, 1, 1), date(y + 1, 1, 1)).values())}
        for y in range(min(first_year, today.year), today.year + 1)
    ]

    # Plage du graphique : jours, semaines ou mois glissants jusqu'à aujourd'hui.
    series = []
    if range_key in ("7d", "30d"):
        series = [bucket(today - timedelta(days=i), today - timedelta(days=i - 1)) for i in range(BARS[range_key] - 1, -1, -1)]
    elif range_key in ("3m", "6m"):
        monday = today - timedelta(days=today.weekday())
        series = [bucket(monday - timedelta(weeks=i), monday - timedelta(weeks=i - 1)) for i in range(BARS[range_key] - 1, -1, -1)]
    else:
        for i in range(BARS["1y"] - 1, -1, -1):
            index = today.year * 12 + (today.month - 1) - i
            start = date(index // 12, index % 12 + 1, 1)
            next_index = index + 1
            end = date(next_index // 12, next_index % 12 + 1, 1)
            series.append(bucket(start, end))

    # Tendances : la plage choisie comparée à la plage de même durée juste avant.
    span = SPAN_DAYS.get(range_key, 30)
    window_start = today - timedelta(days=span - 1)
    current = between(window_start, today + timedelta(days=1))
    previous = between(window_start - timedelta(days=span), window_start)
    trends = {t: _trend(current.get(t, 0), previous.get(t, 0)) for t in TYPES}
    trends["all"] = _trend(sum(current.values()), sum(previous.values()))

    days = [bucket(today - timedelta(days=i), today - timedelta(days=i - 1)) for i in range(DAYS_SHOWN - 1, -1, -1)]
    monday = today - timedelta(days=today.weekday())
    weeks = [bucket(monday - timedelta(weeks=i), monday - timedelta(weeks=i - 1)) for i in range(WEEKS_SHOWN - 1, -1, -1)]
    months = [bucket(date(selected, m, 1), date(selected + (m == 12), m % 12 + 1, 1)) for m in range(1, 13)]

    heatmap = []
    d = date(selected, 1, 1)
    while d.year == selected:
        heatmap.append({"date": d.isoformat(), "total": sum(per_day.get(d, Counter()).values())})
        d += timedelta(days=1)

    year_c = between(date(selected, 1, 1), date(selected + 1, 1, 1))
    all_c = Counter(e["type"] for e in events)

    streak = 0
    d = today if per_day.get(today) else today - timedelta(days=1)
    while per_day.get(d):
        streak += 1
        d -= timedelta(days=1)

    best = max(heatmap, key=lambda h: h["total"], default=None)
    ordered = sorted(events, key=lambda e: e["when"], reverse=True)
    recent = [{"type": e["type"], "label": e["label"], "when": e["when"].isoformat()} for e in ordered[:12]]

    return {
        "range": range_key,
        "year": selected,
        "years": years,
        "series": series,
        "trends": trends,
        "last_activity": ordered[0]["when"].isoformat() if ordered else None,
        "totals": {**{t: all_c.get(t, 0) for t in TYPES}, "all": len(events)},
        "year_totals": {**{t: year_c.get(t, 0) for t in TYPES}, "all": sum(year_c.values())},
        "days": days,
        "weeks": weeks,
        "months": months,
        "heatmap": heatmap,
        "streak": streak,
        "active_days": sum(1 for h in heatmap if h["total"] > 0),
        "best_day": best if best and best["total"] > 0 else None,
        "recent": recent,
    }
