"""
Journal d'activité (phase 5) : qui a fait quoi sur un projet partagé.
Le graphe est remplacé par une doublure ; les comptes et emails sont fictifs.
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
from app.models.activity import ActivityEvent, UserDirectory  # noqa: E402
from app.models.knowledge import KnowledgeProposal  # noqa: E402
from app.services import knowledge_graph as kg  # noqa: E402
from app.services import portee  # noqa: E402

API = "/api/v1"
PROPRIO = ("u1", "proprio@exemple.test")
EDITEUR = ("u2", "editeur@exemple.test")
LECTEUR = ("u3", "lecteur@exemple.test")
EXTERIEUR = ("u4", "dehors@exemple.test")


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


def partager(client, projet_id: str, personne: tuple[str, str], role: str) -> None:
    r = client.post(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO),
                    json={"email": personne[1], "role": role})
    assert r.status_code == 201
    invitations = client.get(f"{API}/me/invitations", headers=entete(personne)).json()
    invitation = next(i for i in invitations if i["project_id"] == projet_id)
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne)).status_code == 200


def journal(client, projet_id: str, personne: tuple[str, str]) -> list[dict]:
    r = client.get(f"{API}/projects/{projet_id}/activity", headers=entete(personne))
    assert r.status_code == 200
    return r.json()


def test_annuaire_garde_l_email_de_chaque_auteur(client, projet):
    client.get(f"{API}/projects", headers=entete(PROPRIO))
    with SessionLocal() as db:
        ligne = db.get(UserDirectory, "u1")
        assert ligne is not None and ligne.email == "proprio@exemple.test"


def test_invitation_et_adhesion_dans_le_journal(client, projet):
    partager(client, projet, EDITEUR, "editor")
    actions = {(e["action"], e["actor"]) for e in journal(client, projet, PROPRIO)}
    assert ("member_invited", "proprio@exemple.test") in actions
    assert ("member_joined", "editeur@exemple.test") in actions


def test_journal_visible_des_membres_seulement(client, projet):
    partager(client, projet, LECTEUR, "reader")
    assert journal(client, projet, LECTEUR)                       # un lecteur lit le journal
    assert client.get(f"{API}/projects/{projet}/activity", headers=entete(EXTERIEUR)).status_code == 404


def test_changements_du_twin_attribues_a_leur_auteur(client, projet):
    partager(client, projet, EDITEUR, "editor")
    r = client.post(f"{API}/projects/{projet}/twin/items", headers=entete(EDITEUR),
                    json={"section": "method", "title": "Méthode du membre"})
    assert r.status_code == 201
    evenements = journal(client, projet, PROPRIO)
    assert any(e["action"] == "item_created" and e["actor"] == "editeur@exemple.test" for e in evenements)
    historique = client.get(f"{API}/projects/{projet}/twin/history", headers=entete(PROPRIO)).json()
    assert any(h["action"] == "item_created" and h["actor"] == "editeur@exemple.test" for h in historique)


def test_validation_d_une_proposition_journalisee(client, projet, monkeypatch):
    partager(client, projet, EDITEUR, "editor")
    with SessionLocal() as db:
        p = KnowledgeProposal(user_id=portee.de_projet(projet), document_key="source:x", document_title="Article",
                              entity_type="Method", name="Méthode", normalized_name="methode", excerpt="Phrase.",
                              location="p. 3", verification_status="VERIFIED", status="pending")
        db.add(p)
        db.commit()
        pid = p.id

    class Pilote:
        def close(self):
            pass

    monkeypatch.setattr(kg, "pilote", lambda: Pilote())
    monkeypatch.setattr(kg, "ajouter_proposition", lambda driver, donnees, owner: None)
    assert client.post(f"{API}/knowledge/proposals/{pid}/approve", headers=entete(EDITEUR)).status_code == 200
    evenements = journal(client, projet, PROPRIO)
    assert any(e["action"] == "proposal_approved" and e["actor"] == "editeur@exemple.test" for e in evenements)


def test_suppression_du_projet_retire_son_journal(client, projet):
    partager(client, projet, EDITEUR, "editor")
    assert client.delete(f"{API}/projects/{projet}", headers=entete(PROPRIO)).status_code == 204
    with SessionLocal() as db:
        assert db.query(ActivityEvent).count() == 0


def test_auteur_inconnu_affiche_comme_membre(client, projet):
    with SessionLocal() as db:
        db.add(ActivityEvent(project_id=projet, actor_id="inconnu", action="source_added", summary="Ancienne action"))
        db.commit()
    evenements = journal(client, projet, PROPRIO)
    assert [e["actor"] for e in evenements if e["summary"] == "Ancienne action"] == ["A member"]
