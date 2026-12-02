"""
Historique : les questions posées à l'assistant (avec leur texte et leur statut), les sources, les projets
et les actions d'équipe, du plus récent au plus ancien. Les données sont créées directement en base.
"""
import os
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.api.routes.answer import _journaliser_question  # noqa: E402
from app.db.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.activity import ActivityEvent  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.question_history import QuestionHistory  # noqa: E402
from app.models.source import Source, SourceStatus, SourceType  # noqa: E402
from app.services import historique  # noqa: E402

API = "/api/v1"
UTILISATEUR = ("u1", "etudiant@exemple.test")
AUTRE = ("u2", "autre@exemple.test")


def entete(personne: tuple[str, str]) -> dict:
    sub, email = personne
    payload = {"sub": sub, "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


def il_y_a(jours: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=jours)


@pytest.fixture(autouse=True)
def base_propre():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def client():
    return TestClient(app)


def test_sans_activite_l_historique_est_vide(client):
    body = client.get(f"{API}/me/history", headers=entete(UTILISATEUR)).json()
    assert body["items"] == [] and body["total"] == 0 and body["counts"]["all"] == 0


def test_question_garde_son_texte_son_statut_et_sa_source(client):
    with SessionLocal() as db:
        source = Source(user_id="u1", source_type=SourceType.pdf, title="Article X", status=SourceStatus.ready)
        db.add(source)
        db.commit()
        source_id = source.id
        _journaliser_question(db, SimpleNamespace(id="u1"), source_id, None, "Article X", "Quelle est la méthode ?", "repondu")

    body = client.get(f"{API}/me/history", headers=entete(UTILISATEUR)).json()
    question = body["items"][0]
    assert question["type"] == "question"
    assert question["title"] == "Quelle est la méthode ?"
    assert question["detail"] == "Article X"
    assert question["status"] == "repondu"
    assert question["link"] == f"/sources/{source_id}"
    assert body["counts"]["question"] == 1


def test_lien_absent_si_la_source_a_ete_supprimee(client):
    with SessionLocal() as db:
        db.add(QuestionHistory(user_id="u1", source_id="disparue", source_title="Ancienne source",
                               question="Une question", status="hors_sujet"))
        db.commit()

    item = client.get(f"{API}/me/history", headers=entete(UTILISATEUR)).json()["items"][0]
    assert item["link"] is None and item["status"] == "hors_sujet"


def test_actions_classees_par_type_et_du_plus_recent_au_plus_ancien(client):
    with SessionLocal() as db:
        projet = Project(user_id="u1", title="Projet test", created_at=il_y_a(2))
        db.add(projet)
        db.commit()
        projet_id = projet.id
        db.add(Source(user_id="u1", project_id=projet_id, source_type=SourceType.web, title="Page",
                      status=SourceStatus.ready, created_at=il_y_a(3)))
        db.add(QuestionHistory(user_id="u1", project_id=projet_id, source_id="s", source_title="Page",
                               question="Hier ?", status="repondu", created_at=il_y_a(1)))
        db.add(ActivityEvent(project_id=projet_id, actor_id="u1", action="member_invited",
                             summary="Invitation envoyée", created_at=il_y_a(0)))
        # Comptée par la source elle-même : elle ne doit pas apparaître deux fois.
        db.add(ActivityEvent(project_id=projet_id, actor_id="u1", action="source_added",
                             summary="Ignorée", created_at=il_y_a(0)))
        db.commit()

    body = client.get(f"{API}/me/history", headers=entete(UTILISATEUR)).json()
    assert body["counts"] == {"question": 1, "source": 1, "project": 1, "team": 1, "research": 0, "all": 4}
    assert [i["title"] for i in body["items"]] == ["Invitation envoyée", "Hier ?", "Projet test", "Page"]
    assert body["items"][0]["link"] == "/team"
    assert body["items"][2]["link"] == f"/research-twin?project={projet_id}"
    assert body["items"][3]["detail"] == "Web page"


def test_historique_isole_par_personne(client):
    with SessionLocal() as db:
        db.add(QuestionHistory(user_id="u1", source_id="s", source_title="Article", question="Question privée",
                               status="repondu"))
        db.commit()

    body = client.get(f"{API}/me/history", headers=entete(AUTRE)).json()
    assert body["items"] == [] and body["total"] == 0


def test_liste_limitee_mais_total_et_compteurs_complets(client, monkeypatch):
    monkeypatch.setattr(historique, "LIMIT", 2)
    with SessionLocal() as db:
        for i in range(3):
            db.add(QuestionHistory(user_id="u1", source_id="s", source_title="Article", question=f"Question {i}",
                                   status="repondu", created_at=il_y_a(i)))
        db.commit()

    body = client.get(f"{API}/me/history", headers=entete(UTILISATEUR)).json()
    assert len(body["items"]) == 2 and body["total"] == 3 and body["counts"]["question"] == 3
    assert body["items"][0]["title"] == "Question 0"  # le plus récent d'abord


def _source(user_id: str, titre: str) -> str:
    with SessionLocal() as db:
        source = Source(user_id=user_id, source_type=SourceType.pdf, title=titre, status=SourceStatus.ready)
        db.add(source)
        db.commit()
        return source.id


def _entree_source(client, personne=UTILISATEUR) -> dict:
    return next(i for i in client.get(f"{API}/me/history", headers=entete(personne)).json()["items"] if i["type"] == "source")


def test_epingler_une_source_la_marque_puis_la_desepingle(client):
    source_id = _source("u1", "Article")
    r = client.put(f"{API}/me/history/pins/source-{source_id}", headers=entete(UTILISATEUR))
    assert r.status_code == 204
    item = _entree_source(client)
    assert item["pinned"] is True and item["ref"] == source_id
    # Épingler deux fois ne crée pas de doublon.
    client.put(f"{API}/me/history/pins/source-{source_id}", headers=entete(UTILISATEUR))
    assert client.delete(f"{API}/me/history/pins/source-{source_id}", headers=entete(UTILISATEUR)).status_code == 204
    assert _entree_source(client)["pinned"] is False


def test_epingler_refuse_la_source_d_une_autre_personne_et_les_autres_types(client):
    source_id = _source("u2", "Article d'une autre personne")
    assert client.put(f"{API}/me/history/pins/source-{source_id}", headers=entete(UTILISATEUR)).status_code == 404
    assert client.put(f"{API}/me/history/pins/question-abc", headers=entete(UTILISATEUR)).status_code == 422


def test_renommer_une_source_change_son_titre_dans_l_historique(client):
    source_id = _source("u1", "Ancien titre")
    r = client.patch(f"{API}/sources/{source_id}", json={"title": "  Nouveau titre  "}, headers=entete(UTILISATEUR))
    assert r.status_code == 200 and r.json()["title"] == "Nouveau titre"
    assert _entree_source(client)["title"] == "Nouveau titre"


def test_titre_vide_refuse_pour_le_renommage(client):
    source_id = _source("u1", "Article")
    r = client.patch(f"{API}/sources/{source_id}", json={"title": "    "}, headers=entete(UTILISATEUR))
    assert r.status_code == 422
    assert _entree_source(client)["title"] == "Article"


def test_supprimer_une_source_la_retire_de_l_historique(client):
    source_id = _source("u1", "Article")
    assert client.delete(f"{API}/sources/{source_id}", headers=entete(UTILISATEUR)).status_code == 204
    body = client.get(f"{API}/me/history", headers=entete(UTILISATEUR)).json()
    assert body["counts"]["source"] == 0 and body["items"] == []
