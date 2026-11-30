"""
Notifications des sources partagées (phase 6) : ajout et suppression préviennent l'équipe,
sauf la personne qui a fait l'action. Le traitement de fond des fichiers est remplacé par une doublure.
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
from app.models.source import Source, SourceStatus, SourceType  # noqa: E402
from app.services.video import pipeline  # noqa: E402

API = "/api/v1"
PROPRIO = ("u1", "proprio@exemple.test")
EDITEUR = ("u2", "editeur@exemple.test")
LECTEUR = ("u3", "lecteur@exemple.test")


def entete(personne: tuple[str, str]) -> dict:
    sub, email = personne
    payload = {"sub": sub, "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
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
    assert client.get(f"{API}/projects", headers=entete(personne)).status_code == 200   # annuaire
    r = client.post(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO), json={"email": personne[1], "role": role})
    assert r.status_code == 201
    invitation = next(i for i in client.get(f"{API}/me/invitations", headers=entete(personne)).json()
                      if i["project_id"] == projet_id)
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne)).status_code == 200


def notifications(client, personne) -> list[dict]:
    return client.get(f"{API}/me/notifications", headers=entete(personne)).json()["items"]


def source_du_projet(projet_id: str) -> str:
    with SessionLocal() as db:
        s = Source(user_id="u1", project_id=projet_id, source_type=SourceType.personal, title="Note de cours",
                   filename="", status=SourceStatus.ready)
        db.add(s)
        db.commit()
        return s.id


def test_ajout_de_source_previent_les_membres_sauf_l_auteur(client, projet, monkeypatch):
    monkeypatch.setattr(pipeline, "traiter_source_document", lambda source_id: None)
    partager(client, projet, EDITEUR, "editor")
    partager(client, projet, LECTEUR, "reader")

    r = client.post(f"{API}/sources/file?filename=note.md&project_id={projet}",
                    headers=entete(EDITEUR), content=b"Texte fictif de test.")
    assert r.status_code == 202

    for personne in (PROPRIO, LECTEUR):
        ajouts = [n for n in notifications(client, personne) if n["kind"] == "source_added"]
        assert len(ajouts) == 1
        assert ajouts[0]["title"] == "Source added to « Projet partagé »"
        assert ajouts[0]["link"] == "/sources"
    assert not [n for n in notifications(client, EDITEUR) if n["kind"] == "source_added"]


def test_suppression_de_source_previent_les_membres(client, projet):
    partager(client, projet, EDITEUR, "editor")
    sid = source_du_projet(projet)

    assert client.delete(f"{API}/sources/{sid}", headers=entete(PROPRIO)).status_code == 204
    suppressions = [n for n in notifications(client, EDITEUR) if n["kind"] == "source_deleted"]
    assert len(suppressions) == 1
    assert suppressions[0]["title"] == "Source removed from « Projet partagé »"
    assert "Note de cours" in suppressions[0]["body"]
    assert not [n for n in notifications(client, PROPRIO) if n["kind"] == "source_deleted"]


def test_source_personnelle_ne_notifie_personne(client, projet):
    partager(client, projet, EDITEUR, "editor")
    with SessionLocal() as db:
        s = Source(user_id="u1", project_id=None, source_type=SourceType.personal, title="Note perso",
                   filename="", status=SourceStatus.ready)
        db.add(s)
        db.commit()
        sid = s.id
    assert client.delete(f"{API}/sources/{sid}", headers=entete(PROPRIO)).status_code == 204
    assert not [n for n in notifications(client, EDITEUR) if n["kind"].startswith("source_")]
