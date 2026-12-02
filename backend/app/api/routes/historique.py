"""
Historique de la personne connectée.

    GET /me/history  ->  {items, counts, total}

Les entrées sont triées du plus récent au plus ancien ; `counts` donne le nombre d'entrées par type.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.schemas.historique import HistoryRead
from app.services import historique

router = APIRouter(prefix="/me/history", tags=["historique"])


@router.get("", response_model=HistoryRead)
def my_history(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return historique.build(db, user.id)
