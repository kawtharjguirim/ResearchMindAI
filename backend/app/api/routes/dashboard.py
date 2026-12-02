"""
Tableau de bord de la personne connectée.

    GET /me/dashboard?range=day&year=AAAA&tz_offset=MINUTES

`range` choisit la vue du graphique : day, week ou year (par défaut day).
`year` choisit l'année du calendrier (par défaut l'année en cours).
`tz_offset` est le décalage du navigateur par rapport à UTC, en minutes (valeur de
`new Date().getTimezoneOffset()`), pour compter les jours localement.
"""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.schemas.dashboard import DashboardRead
from app.services import dashboard

router = APIRouter(prefix="/me/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardRead)
def my_dashboard(
    range_key: str = Query("day", alias="range", pattern="^(day|week|year)$"),
    year: int | None = Query(None, ge=2000, le=2100),
    tz_offset: int = Query(0, ge=-840, le=840),
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    return dashboard.build(db, user.id, year, tz_offset, range_key)
