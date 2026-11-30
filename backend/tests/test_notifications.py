"""
Notifications (phase 6) : qui est prévenu quand l'équipe change, et lecture par la cloche.
Les comptes et emails sont fictifs.
"""
import os
import time

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.session import Base, engine  # noqa: E402
from app.main import app  # noqa: E402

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


def connaitre(client, personne) -> None:
    """Une première requête enregistre la personne dans l'annuaire : on pourra la notifier par email."""
    assert client.get(f"{API}/projects", headers=entete(personne)).status_code == 200


def inviter(client, projet_id: str, personne, role: str = "editor") -> None:
    r = client.post(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO), json={"email": personne[1], "role": role})
    assert r.status_code == 201


def accepter(client, personne, projet_id: str) -> None:
    invitations = client.get(f"{API}/me/invitations", headers=entete(personne)).json()
    invitation = next(i for i in invitations if i["project_id"] == projet_id)
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne)).status_code == 200


def membre_id(client, projet_id: str, email: str) -> str:
    membres = client.get(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO)).json()
    return next(m["id"] for m in membres if m["email"] == email)


def notifications(client, personne) -> dict:
    r = client.get(f"{API}/me/notifications", headers=entete(personne))
    assert r.status_code == 200
    return r.json()


def test_invitation_previent_une_personne_deja_connue(client, projet):
    connaitre(client, EDITEUR)
    inviter(client, projet, EDITEUR)
    liste = notifications(client, EDITEUR)
    assert liste["unread"] == 1
    assert liste["items"][0]["kind"] == "invitation_received"
    assert liste["items"][0]["link"] == "/invitations"


def test_invitation_a_une_adresse_inconnue_ne_notifie_personne(client, projet):
    connaitre(client, EDITEUR)
    client.post(f"{API}/projects/{projet}/members", headers=entete(PROPRIO),
                json={"email": "nouveau@exemple.test", "role": "reader"})
    assert notifications(client, EDITEUR)["unread"] == 0
    assert notifications(client, PROPRIO)["unread"] == 0


def test_reponse_a_l_invitation_previent_le_proprietaire(client, projet):
    connaitre(client, EDITEUR)
    connaitre(client, LECTEUR)
    inviter(client, projet, EDITEUR)
    accepter(client, EDITEUR, projet)
    inviter(client, projet, LECTEUR, role="reader")
    invitation = client.get(f"{API}/me/invitations", headers=entete(LECTEUR)).json()[0]
    assert client.post(f"{API}/me/invitations/{invitation['id']}/decline", headers=entete(LECTEUR)).status_code == 204

    genres = {n["kind"] for n in notifications(client, PROPRIO)["items"]}
    assert {"invitation_accepted", "invitation_declined"} <= genres


def test_changement_et_retrait_de_role_previennent_le_membre(client, projet):
    connaitre(client, EDITEUR)
    inviter(client, projet, EDITEUR)
    accepter(client, EDITEUR, projet)
    membre = membre_id(client, projet, EDITEUR[1])

    r = client.patch(f"{API}/projects/{projet}/members/{membre}", headers=entete(PROPRIO), json={"role": "reader"})
    assert r.status_code == 200
    assert notifications(client, EDITEUR)["items"][0]["kind"] == "member_role_changed"

    assert client.delete(f"{API}/projects/{projet}/members/{membre}", headers=entete(PROPRIO)).status_code == 204
    kinds = [n["kind"] for n in notifications(client, EDITEUR)["items"]]
    assert "member_removed" in kinds


def test_depart_d_un_membre_previent_le_proprietaire(client, projet):
    connaitre(client, EDITEUR)
    inviter(client, projet, EDITEUR)
    accepter(client, EDITEUR, projet)
    membre = membre_id(client, projet, EDITEUR[1])
    assert client.delete(f"{API}/projects/{projet}/members/{membre}", headers=entete(EDITEUR)).status_code == 204
    assert "member_left" in [n["kind"] for n in notifications(client, PROPRIO)["items"]]


def test_lecture_un_par_un_et_tout_d_un_coup(client, projet):
    connaitre(client, EDITEUR)
    connaitre(client, LECTEUR)
    inviter(client, projet, EDITEUR)
    accepter(client, EDITEUR, projet)
    inviter(client, projet, LECTEUR, role="reader")
    invitation = client.get(f"{API}/me/invitations", headers=entete(LECTEUR)).json()[0]
    client.post(f"{API}/me/invitations/{invitation['id']}/decline", headers=entete(LECTEUR))

    avant = notifications(client, PROPRIO)
    assert avant["unread"] == 2
    premiere = avant["items"][0]["id"]

    # Une autre personne ne peut pas marquer les notifications du propriétaire.
    assert client.post(f"{API}/me/notifications/{premiere}/read", headers=entete(EXTERIEUR)).status_code == 404

    r = client.post(f"{API}/me/notifications/{premiere}/read", headers=entete(PROPRIO))
    assert r.status_code == 200 and r.json()["read"] is True
    assert notifications(client, PROPRIO)["unread"] == 1

    assert client.post(f"{API}/me/notifications/read-all", headers=entete(PROPRIO)).json()["marked"] == 1
    assert notifications(client, PROPRIO)["unread"] == 0
