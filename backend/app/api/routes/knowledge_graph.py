"""
Graphe de connaissances (Neo4j) : reconstruction depuis le corpus et lecture des effectifs.

    POST /knowledge-graph/build   -> lit data_latex/ et écrit le graphe dans Neo4j
    GET  /knowledge-graph         -> nombre de nœuds et de relations par type
    GET  /knowledge-graph/view    -> graphe validé de l'utilisateur
    POST /knowledge-graph/reason  -> Reasoning Agent : question sur le graphe validé, réponse tracée
"""
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.auth import CurrentUser, get_current_user
from app.schemas.reasoning import ReasonRequest, ReasonResponse
from app.services import knowledge_graph as kg
from app.services import reasoning

router = APIRouter(prefix="/knowledge-graph", tags=["knowledge-graph"])


def _erreur_neo4j(e: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                         detail=f"Neo4j unavailable ({type(e).__name__}). Is the neo4j container running?")


@router.post("/build")
def build(user: CurrentUser = Depends(get_current_user)):
    """Reconstruit le graphe. Les requêtes MERGE ne créent pas de doublons : l'opération peut être relancée."""
    articles = kg.lire_corpus()
    try:
        driver = kg.pilote()
        try:
            resultat = kg.construire(articles, driver)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001 : connexion refusée, authentification ou requête
        raise _erreur_neo4j(e) from e
    return {"articles_lus": len(articles), **resultat}


@router.get("")
def stats(user: CurrentUser = Depends(get_current_user)):
    try:
        driver = kg.pilote()
        try:
            return kg.statistiques(driver)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e


@router.get("/view")
def view(limit: int = Query(default=300, ge=1, le=2000), user: CurrentUser = Depends(get_current_user)):
    """Graphe validé de l'utilisateur (documents, entités approuvées, relations avec leur provenance)."""
    try:
        driver = kg.pilote()
        try:
            return kg.vue_utilisateur(driver, user.id, limit)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e


@router.post("/reason", response_model=ReasonResponse)
def reason(body: ReasonRequest, user: CurrentUser = Depends(get_current_user)):
    """
    Reasoning Agent. Lit le graphe validé de l'utilisateur (lecture seule, filtrée sur son
    identifiant), puis répond par un parcours du graphe : chaque résultat porte ses phrases sources.
    """
    try:
        driver = kg.pilote()
        try:
            vue = kg.vue_utilisateur(driver, user.id, reasoning.LIMITE_RELATIONS)
        finally:
            driver.close()
    except Exception as e:  # noqa: BLE001
        raise _erreur_neo4j(e) from e
    return reasoning.raisonner(vue, body.question, body.intent, body.entities, body.entity_type)
