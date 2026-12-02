"""
Historique de la personne connectée.

    GET    /me/history                     ->  {items, counts, total}
    PUT    /me/history/pins/{entry_id}     ->  épingle une entrée (204)
    DELETE /me/history/pins/{entry_id}     ->  retire l'épingle (204)
    PATCH  /me/history/entries/{entry_id}  ->  titre personnel d'une question ou d'une action (204)
    DELETE /me/history/entries/{entry_id}  ->  retire une question ou une action de l'historique (204)

Les sources et les projets se renomment et se suppriment depuis leur propre route (/sources, /projects).
Les entrées sont triées du plus récent au plus ancien ; `counts` donne le nombre d'entrées par type.
"""
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.schemas.historique import HistoryEntryUpdate, HistoryRead
from app.services import historique

router = APIRouter(prefix="/me/history", tags=["historique"])


@router.get("", response_model=HistoryRead)
def my_history(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return historique.build(db, user.id)


@router.put("/pins/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def pin(entry_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    try:
        historique.epingler(db, user.id, entry_id)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except LookupError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/pins/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def unpin(entry_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    historique.desepingler(db, user.id, entry_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def rename_entry(entry_id: str, body: HistoryEntryUpdate, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    titre = body.title.strip()
    if not titre:
        raise HTTPException(status_code=422, detail="Title cannot be empty")
    try:
        historique.renommer(db, user.id, entry_id, titre)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except LookupError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_entry(entry_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    try:
        historique.masquer(db, user.id, entry_id)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except LookupError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    return Response(status_code=status.HTTP_204_NO_CONTENT)
