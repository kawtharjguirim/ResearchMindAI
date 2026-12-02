"""
Questions-réponses génériques, sur une source vidéo (mode extractif, qwen2.5:3b via Ollama)
ou sur une source papier (app.services.papers : corpus arXiv réel si rag/ est disponible sur
la machine, sinon réponse simulée).

    POST /answer  {"source_id": "...", "question": "..."}  ->  {reponse, citations, verifie}

Pour une vidéo, la réponse cite la phrase exacte de la transcription avec son horodatage, ou
indique que la vidéo ne contient pas la réponse (règle combinée : plancher 0,02, seuil 0,07).

Anciennement POST /ask (schémas AskRequest/AskResponse) : renommé en POST /answer et généralisé
à tous les types de source ; la logique vidéo n'a pas changé, seule la forme de la réponse
colle maintenant au contrat {reponse, citations[], verifie} demandé pour toutes les sources.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.routes.sources import get_accessible_source, require_video_dependencies
from app.core.auth import CurrentUser, get_current_user
from app.db.session import get_db
from app.models.question import QuestionLog
from app.models.question_history import QuestionHistory
from app.models.source import Source, SourceStatus, SourceType
from app.schemas.source import AnswerCitation, AnswerRequest, AnswerResponse, Passage
from app.services import papers
from app.services.rag_corpus import RagIndisponible
from app.services.video import pipeline
from app.services.video.llm import OllamaIndisponible

router = APIRouter(tags=["answer"])


def _video_to_response(source: Source, r: dict) -> AnswerResponse:
    c = r.get("citation")
    # Une page web n'a pas d'horodatage : la citation renvoie vers son adresse.
    web = source.source_type == SourceType.web
    citations = [AnswerCitation(chunk_id=r["passages"][c["passage"] - 1]["chunk"]["chunk_id"],
                                document_id=source.id, source=source.title, text=c["texte"],
                                timestamp=None if web else c["timestamp"],
                                url=source.url if web else None)] if c else []
    rf = r.get("reformulation")
    reponse = r["reponse"]
    if rf and rf["retenue"] and not rf["identique_a_la_citation"]:
        reponse += "\n\n" + rf["texte"]
    return AnswerResponse(
        reponse=reponse,
        citations=citations,
        verifie=r["statut"] == "repondu",
        question=r["question"],
        status=r["statut"],
        passages=[Passage(chunk_id=p["chunk"]["chunk_id"], timestamp=p["chunk"]["timestamp"],
                          start=p["chunk"]["start"], end=p["chunk"]["end"], text=p["chunk"]["text"],
                          rerank=round(p["rerank"], 4))
                  for p in r["passages"]],
        timings={k: round(v, 2) for k, v in r["temps"].items()},
    )


def _paper_to_response(question: str, r: dict) -> AnswerResponse:
    return AnswerResponse(
        reponse=r["reponse"],
        citations=[AnswerCitation(**c) for c in r["citations"]],
        verifie=r["verifie"],
        question=question,
        status="repondu" if r["citations"] else "hors_sujet",
    )


def _journaliser_question(db: Session, user: CurrentUser, source_id: str, project_id: str | None,
                          titre: str, question: str, statut: str) -> None:
    """Garde une trace de chaque réponse obtenue : pour le tableau de bord (date, source) et pour
    l'historique (texte de la question, titre de la source, statut de la réponse)."""
    db.add(QuestionLog(user_id=user.id, project_id=project_id, source_id=source_id))
    db.add(QuestionHistory(user_id=user.id, project_id=project_id, source_id=source_id,
                           source_title=titre[:300], question=question[:1000], status=statut))
    db.commit()


@router.post("/answer", response_model=AnswerResponse)
def answer(body: AnswerRequest, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    if papers.is_paper_id(body.source_id):
        try:
            reponse = _paper_to_response(body.question, papers.answer(body.question, body.source_id))
        except RagIndisponible as e:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e)) from e
        _journaliser_question(db, user, body.source_id, None, f"Corpus arXiv · {body.source_id}", body.question, reponse.status)
        return reponse

    source = get_accessible_source(db, body.source_id, user)
    if source.status != SourceStatus.ready:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail=f"Source is not ready (status: {source.status.value})")
    require_video_dependencies()
    try:
        reponse = _video_to_response(source, pipeline.repondre(db, source, body.question))
    except OllamaIndisponible as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e)) from e
    _journaliser_question(db, user, source.id, source.project_id, source.title, body.question, reponse.status)
    return reponse
