"""
Tableau de bord de la personne connectée.

    GET /me/dashboard?range=30d&year=AAAA&tz_offset=MINUTES

`range` choisit la plage du graphique : 7d, 30d, 3m, 6m ou 1y (par défaut 30d).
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
    range_key: str = Query("30d", alias="range", pattern="^(7d|30d|3m|6m|1y)$"),
    year: int | None = Query(None, ge=2000, le=2100),
    tz_offset: int = Query(0, ge=-840, le=840),
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    return dashboard.build(db, user.id, year, tz_offset, range_key)
