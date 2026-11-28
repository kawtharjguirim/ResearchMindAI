import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import answer, evaluation, knowledge, knowledge_graph, papers, projects, search, sources, system, twin
from app.core.config import get_settings
from app.db.session import init_db
from app.services import knowledge_jobs

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Creates tables on startup. Replace with Alembic migrations once the schema settles.
    init_db()
    # Les tâches de fond arrêtées par le redémarrage ne doivent pas rester « running ».
    try:
        knowledge_jobs.interrompre_taches_en_cours()
    except Exception:  # noqa: BLE001 : le serveur démarre même si ce nettoyage échoue
        logging.getLogger(__name__).exception("Nettoyage des tâches interrompues impossible")
    yield


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router, prefix=settings.api_prefix)
app.include_router(projects.router, prefix=settings.api_prefix)
app.include_router(sources.router, prefix=settings.api_prefix)
app.include_router(answer.router, prefix=settings.api_prefix)
app.include_router(search.router, prefix=settings.api_prefix)
app.include_router(papers.router, prefix=settings.api_prefix)
app.include_router(evaluation.router, prefix=settings.api_prefix)
app.include_router(knowledge_graph.router, prefix=settings.api_prefix)
app.include_router(knowledge.router, prefix=settings.api_prefix)
app.include_router(twin.router, prefix=settings.api_prefix)
