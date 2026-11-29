"""
Logique du Research Twin : création à partir du projet, lecture, synchronisation et historique.

Les objectifs et hypothèses saisis à la création du projet deviennent des éléments du Twin au
premier accès. Ensuite, les éléments du Twin font foi, et le texte du projet est tenu à jour
(une ligne par objectif ou hypothèse) pour que la liste des projets reste cohérente.
"""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.project import Project
from app.models.source import Chunk, Source
from app.models.twin import ResearchTwin, TwinHistory, TwinItem, TwinSuggestion
from app.schemas.twin import statut_par_defaut
from app.services import activity, extraction

MOTS_CITATION_MINIMUM = 3   # une citation plus courte ne prouve rien


def historiser(db: Session, project: Project, user_id: str, action: str, summary: str, section: str = "") -> None:
    db.add(TwinHistory(project_id=project.id, user_id=user_id, action=action, section=section, summary=summary[:2000]))
    # Les changements du Twin figurent aussi dans le journal du projet (qui a fait quoi).
    activity.journaliser(db, project.id, user_id, action, summary)


def obtenir_twin(db: Session, project: Project, user_id: str) -> ResearchTwin:
    """Fiche du Twin ; créée au premier accès, avec les objectifs et hypothèses du projet."""
    twin = db.scalar(select(ResearchTwin).where(ResearchTwin.project_id == project.id))
    if twin is not None:
        return twin
    twin = ResearchTwin(project_id=project.id, user_id=user_id)
    db.add(twin)
    for section, texte in (("objective", project.objectives), ("hypothesis", project.hypotheses)):
        for position, ligne in enumerate(l.strip() for l in texte.splitlines() if l.strip()):
            db.add(TwinItem(project_id=project.id, user_id=user_id, section=section, title=ligne[:300],
                            status=statut_par_defaut(section), position=position))
    historiser(db, project, user_id, "twin_created", f"Research Twin created for « {project.title} »")
    db.commit()
    db.refresh(twin)
    return twin


def elements(db: Session, project: Project, section: str | None = None) -> list[TwinItem]:
    requete = select(TwinItem).where(TwinItem.project_id == project.id)
    if section:
        requete = requete.where(TwinItem.section == section)
    return list(db.scalars(requete.order_by(TwinItem.section, TwinItem.position, TwinItem.created_at)).all())


def synchroniser_projet(db: Session, project: Project) -> None:
    """Recopie les titres des objectifs et hypothèses dans le projet (une ligne chacun)."""
    project.objectives = "\n".join(i.title for i in elements(db, project, "objective"))
    project.hypotheses = "\n".join(i.title for i in elements(db, project, "hypothesis"))


def position_suivante(db: Session, project: Project, section: str) -> int:
    dernier = db.scalar(select(func.max(TwinItem.position)).where(TwinItem.project_id == project.id,
                                                                    TwinItem.section == section))
    return (dernier or 0) + 1


def citation_dans_la_source(db: Session, source: Source, extrait: str) -> bool:
    """Vrai si la phrase se trouve dans un passage de la source (sans tenir compte de la casse, des accents ni de la ponctuation)."""
    cherchee = extraction.normaliser(extrait)
    if len(cherchee.split()) < MOTS_CITATION_MINIMUM:
        return False
    textes = db.scalars(select(Chunk.text).where(Chunk.source_id == source.id)).all()
    return any(cherchee in extraction.normaliser(t) for t in textes)


def lire_element(i: TwinItem) -> dict:
    return {"id": i.id, "section": i.section, "title": i.title, "description": i.description, "status": i.status,
            "progress": i.progress, "details": i.details or {}, "sources": i.sources or [], "origin": i.origin,
            "created_at": i.created_at, "updated_at": i.updated_at}


def lire(db: Session, project: Project, twin: ResearchTwin) -> dict:
    items = elements(db, project)
    compter = lambda s: sum(1 for i in items if i.section == s)  # noqa: E731
    sources = db.scalar(select(func.count()).select_from(Source).where(Source.project_id == project.id)) or 0
    en_attente = db.scalar(select(func.count()).select_from(TwinSuggestion).where(
        TwinSuggestion.project_id == project.id, TwinSuggestion.status == "pending")) or 0
    return {
        "project_id": project.id, "title": project.title, "problem": project.problem,
        "research_question": project.research_question, "status": project.status, "progress": project.progress,
        "description": twin.description, "related_questions": twin.related_questions or [], "context": twin.context,
        "challenges": twin.challenges, "main_objective": twin.main_objective,
        "created_at": project.created_at, "updated_at": max(project.updated_at, twin.updated_at),
        "counts": {"sources": sources, "objectives": compter("objective"), "hypotheses": compter("hypothesis"),
                   "experiments": compter("experiment"), "pending_suggestions": en_attente},
        "items": [lire_element(i) for i in items],
    }
