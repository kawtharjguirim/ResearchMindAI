"""
Articles de la bibliothèque rattachés aux projets (phase 7) : droits, doublons, compteur,
retrait, journal et suppression du projet. Le catalogue arXiv est remplacé par une doublure.
"""
import os
import time

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.activity import ActivityEvent  # noqa: E402
from app.models.project_paper import ProjectPaper  # noqa: E402
from app.services import arxiv_docs  # noqa: E402

API = "/api/v1"
PROPRIO = ("u1", "proprio@exemple.test")
EDITEUR = ("u2", "editeur@exemple.test")
LECTEUR = ("u3", "lecteur@exemple.test")
EXTERIEUR = ("u4", "dehors@exemple.test")
ARTICLE = "2102.07653"
CATALOGUE = {ARTICLE: {"doc_id": ARTICLE, "title": "Influenza prediction", "domain": "biologie"}}


def entete(personne: tuple[str, str]) -> dict:
    sub, email = personne
    payload = {"sub": sub, "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


@pytest.fixture(autouse=True)
def fresh_db(monkeypatch):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    monkeypatch.setattr(arxiv_docs, "document", lambda doc_id: CATALOGUE.get(doc_id))
    yield


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def projet(client):
    r = client.post(f"{API}/projects", headers=entete(PROPRIO), json={
        "title": "Projet partagé", "problem": "", "research_question": "", "objectives": [], "hypotheses": []})
    assert r.status_code == 201
    return r.json()["id"]


def partager(client, projet_id: str, personne, role: str) -> None:
    assert client.get(f"{API}/projects", headers=entete(personne)).status_code == 200
    assert client.post(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO),
                       json={"email": personne[1], "role": role}).status_code == 201
    invitation = next(i for i in client.get(f"{API}/me/invitations", headers=entete(personne)).json()
                      if i["project_id"] == projet_id)
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne)).status_code == 200


def test_editeur_rattache_un_article_et_le_proprietaire_le_voit(client, projet):
    partager(client, projet, EDITEUR, "editor")
    r = client.post(f"{API}/projects/{projet}/papers", headers=entete(EDITEUR), json={"doc_id": ARTICLE})
    assert r.status_code == 201 and r.json()["title"] == "Influenza prediction"
    liste = client.get(f"{API}/projects/{projet}/papers", headers=entete(PROPRIO)).json()
    assert [p["doc_id"] for p in liste] == [ARTICLE]


def test_lecteur_consulte_sans_rattacher(client, projet):
    partager(client, projet, LECTEUR, "reader")
    assert client.get(f"{API}/projects/{projet}/papers", headers=entete(LECTEUR)).status_code == 200
    assert client.post(f"{API}/projects/{projet}/papers", headers=entete(LECTEUR),
                       json={"doc_id": ARTICLE}).status_code == 403


def test_exterieur_et_article_inconnu(client, projet):
    assert client.get(f"{API}/projects/{projet}/papers", headers=entete(EXTERIEUR)).status_code == 404
    assert client.post(f"{API}/projects/{projet}/papers", headers=entete(PROPRIO),
                       json={"doc_id": "9999.99999"}).status_code == 404


def test_doublon_refuse(client, projet):
    assert client.post(f"{API}/projects/{projet}/papers", headers=entete(PROPRIO),
                       json={"doc_id": ARTICLE}).status_code == 201
    assert client.post(f"{API}/projects/{projet}/papers", headers=entete(PROPRIO),
                       json={"doc_id": ARTICLE}).status_code == 409


def test_compteur_et_etat_par_projet(client, projet):
    partager(client, projet, EDITEUR, "editor")
    assert client.get(f"{API}/me/papers/summary", headers=entete(PROPRIO)).json() == {"projects": 1, "papers": 0}
    client.post(f"{API}/projects/{projet}/papers", headers=entete(EDITEUR), json={"doc_id": ARTICLE})
    assert client.get(f"{API}/me/papers/summary", headers=entete(PROPRIO)).json() == {"projects": 1, "papers": 1}
    assert client.get(f"{API}/me/papers/summary", headers=entete(EXTERIEUR)).json() == {"projects": 0, "papers": 0}
    choix = client.get(f"{API}/me/papers/{ARTICLE}/projets", headers=entete(EDITEUR)).json()
    assert choix == [{"project_id": projet, "title": "Projet partagé", "role": "editor", "attached": True}]


def test_retrait_par_un_editeur_et_journal(client, projet):
    partager(client, projet, EDITEUR, "editor")
    client.post(f"{API}/projects/{projet}/papers", headers=entete(EDITEUR), json={"doc_id": ARTICLE})
    assert client.delete(f"{API}/projects/{projet}/papers/{ARTICLE}", headers=entete(EDITEUR)).status_code == 204
    assert client.get(f"{API}/me/papers/summary", headers=entete(PROPRIO)).json()["papers"] == 0
    actions = [e["action"] for e in client.get(f"{API}/projects/{projet}/activity", headers=entete(PROPRIO)).json()]
    assert "paper_added" in actions and "paper_removed" in actions


def test_suppression_du_projet_retire_les_articles(client, projet):
    client.post(f"{API}/projects/{projet}/papers", headers=entete(PROPRIO), json={"doc_id": ARTICLE})
    assert client.delete(f"{API}/projects/{projet}", headers=entete(PROPRIO)).status_code == 204
    with SessionLocal() as db:
        assert db.query(ProjectPaper).count() == 0
        assert db.query(ActivityEvent).count() == 0
