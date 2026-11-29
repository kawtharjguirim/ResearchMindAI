"""
Partage de projet (phase 1) : invitations par email, rôles et contrôle d'accès du projet.
Les comptes et les emails sont fictifs ; l'identité vient du jeton, comme en production.
Phase 1 : le Research Twin, les sources et le graphe restent réservés au propriétaire (phases 2 et 3).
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
from app.models.collaboration import ProjectMember  # noqa: E402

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
        "title": "Projet partagé", "problem": "Problème fictif", "research_question": "Question fictive ?",
        "objectives": ["Objectif A"], "hypotheses": []})
    assert r.status_code == 201
    return r.json()["id"]


def inviter(client, projet_id, email, role="editor", par=PROPRIO):
    return client.post(f"{API}/projects/{projet_id}/members", headers=entete(par), json={"email": email, "role": role})


def accepter(client, personne, projet_id):
    invitations = client.get(f"{API}/me/invitations", headers=entete(personne)).json()
    invitation = next(i for i in invitations if i["project_id"] == projet_id)
    return client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne))


def membre_id(client, projet_id, email):
    membres = client.get(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO)).json()
    return next(m["id"] for m in membres if m["email"] == email)


# ---------- Invitations ----------

def test_invitation_visible_seulement_pour_le_bon_email(client, projet):
    r = inviter(client, projet, "Editeur@Exemple.test ")          # casse et espaces normalisés
    assert r.status_code == 201 and r.json()["status"] == "pending"
    assert r.json()["email"] == "editeur@exemple.test"
    assert client.get(f"{API}/me/invitations", headers=entete(LECTEUR)).json() == []
    invitations = client.get(f"{API}/me/invitations", headers=entete(EDITEUR)).json()
    assert [(i["project_title"], i["role"]) for i in invitations] == [("Projet partagé", "editor")]
    assert client.get(f"{API}/projects/{projet}", headers=entete(EDITEUR)).status_code == 404   # pas encore accepté
    assert projet not in [p["id"] for p in client.get(f"{API}/projects", headers=entete(EDITEUR)).json()]


def test_validation_des_invitations(client, projet):
    assert inviter(client, projet, "pas-un-email").status_code == 422
    assert client.post(f"{API}/projects/{projet}/members", headers=entete(PROPRIO),
                       json={"email": EDITEUR[1], "role": "owner"}).status_code == 422   # pas de rôle propriétaire
    assert inviter(client, projet, PROPRIO[1]).status_code == 422                       # on ne s'invite pas soi-même
    assert inviter(client, projet, EDITEUR[1]).status_code == 201
    assert inviter(client, projet, EDITEUR[1]).status_code == 409                       # déjà invité
    assert inviter(client, projet, EXTERIEUR[1], par=EXTERIEUR).status_code == 404      # pas d'accès au projet


def test_annuler_une_invitation_et_la_refuser(client, projet):
    inviter(client, projet, EDITEUR[1])
    assert client.delete(f"{API}/projects/{projet}/members/{membre_id(client, projet, EDITEUR[1])}",
                         headers=entete(PROPRIO)).status_code == 204
    assert client.get(f"{API}/me/invitations", headers=entete(EDITEUR)).json() == []

    inviter(client, projet, LECTEUR[1], role="reader")
    invitation = client.get(f"{API}/me/invitations", headers=entete(LECTEUR)).json()[0]
    # Une invitation ne peut être acceptée que par la personne invitée.
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(EDITEUR)).status_code == 404
    assert client.post(f"{API}/me/invitations/{invitation['id']}/decline", headers=entete(LECTEUR)).status_code == 204
    assert client.get(f"{API}/me/invitations", headers=entete(LECTEUR)).json() == []
    assert client.get(f"{API}/projects/{projet}", headers=entete(LECTEUR)).status_code == 404


def test_accepter_donne_acces_selon_le_role(client, projet):
    inviter(client, projet, EDITEUR[1])
    assert accepter(client, EDITEUR, projet).status_code == 200
    liste = client.get(f"{API}/projects", headers=entete(EDITEUR)).json()
    assert [(p["id"], p["role"]) for p in liste] == [(projet, "editor")]
    assert client.get(f"{API}/projects/{projet}", headers=entete(EDITEUR)).json()["role"] == "editor"
    r = client.patch(f"{API}/projects/{projet}", headers=entete(EDITEUR), json={"problem": "Problème modifié par un éditeur"})
    assert r.status_code == 200 and r.json()["problem"] == "Problème modifié par un éditeur"
    assert client.get(f"{API}/projects/{projet}", headers=entete(EXTERIEUR)).status_code == 404
    assert client.get(f"{API}/projects/{projet}", headers=entete(LECTEUR)).status_code == 404
    assert client.get(f"{API}/projects", headers=entete(PROPRIO)).json()[0]["role"] == "owner"


# ---------- Rôles ----------

def test_lecteur_consulte_sans_modifier(client, projet):
    inviter(client, projet, LECTEUR[1], role="reader")
    accepter(client, LECTEUR, projet)
    assert client.get(f"{API}/projects/{projet}", headers=entete(LECTEUR)).json()["role"] == "reader"
    assert client.get(f"{API}/projects/{projet}/members", headers=entete(LECTEUR)).status_code == 200
    assert client.patch(f"{API}/projects/{projet}", headers=entete(LECTEUR), json={"title": "Titre"}).status_code == 403
    assert client.delete(f"{API}/projects/{projet}", headers=entete(LECTEUR)).status_code == 403
    assert inviter(client, projet, EXTERIEUR[1], par=LECTEUR).status_code == 403


def test_editeur_ne_gere_pas_les_membres(client, projet):
    inviter(client, projet, EDITEUR[1])
    accepter(client, EDITEUR, projet)
    assert inviter(client, projet, LECTEUR[1], par=EDITEUR).status_code == 403
    mid = membre_id(client, projet, EDITEUR[1])
    assert client.patch(f"{API}/projects/{projet}/members/{mid}", headers=entete(EDITEUR),
                        json={"role": "reader"}).status_code == 403
    assert client.delete(f"{API}/projects/{projet}", headers=entete(EDITEUR)).status_code == 403


def test_proprietaire_change_le_role_et_retire(client, projet):
    inviter(client, projet, EDITEUR[1])
    accepter(client, EDITEUR, projet)
    mid = membre_id(client, projet, EDITEUR[1])
    r = client.patch(f"{API}/projects/{projet}/members/{mid}", headers=entete(PROPRIO), json={"role": "reader"})
    assert r.status_code == 200 and r.json()["role"] == "reader"
    assert client.patch(f"{API}/projects/{projet}", headers=entete(EDITEUR), json={"title": "X"}).status_code == 403
    assert client.delete(f"{API}/projects/{projet}/members/{mid}", headers=entete(PROPRIO)).status_code == 204
    assert client.get(f"{API}/projects/{projet}", headers=entete(EDITEUR)).status_code == 404


def test_membre_quitte_et_retrait_reserve_au_proprietaire(client, projet):
    inviter(client, projet, EDITEUR[1])
    accepter(client, EDITEUR, projet)
    inviter(client, projet, LECTEUR[1], role="reader")
    accepter(client, LECTEUR, projet)
    # Un lecteur ne retire pas un autre membre.
    assert client.delete(f"{API}/projects/{projet}/members/{membre_id(client, projet, EDITEUR[1])}",
                         headers=entete(LECTEUR)).status_code == 403
    # Chacun peut quitter le projet.
    assert client.delete(f"{API}/projects/{projet}/members/{membre_id(client, projet, LECTEUR[1])}",
                         headers=entete(LECTEUR)).status_code == 204
    assert client.get(f"{API}/projects/{projet}", headers=entete(LECTEUR)).status_code == 404
    assert client.delete(f"{API}/projects/{projet}/members/{membre_id(client, projet, EDITEUR[1])}",
                         headers=entete(EDITEUR)).status_code == 204


# ---------- Cycle de vie du projet ----------

def test_supprimer_le_projet_retire_les_membres(client, projet):
    inviter(client, projet, EDITEUR[1])
    accepter(client, EDITEUR, projet)
    assert client.delete(f"{API}/projects/{projet}", headers=entete(PROPRIO)).status_code == 204
    assert client.get(f"{API}/projects/{projet}", headers=entete(EDITEUR)).status_code == 404
    with SessionLocal() as db:
        assert db.query(ProjectMember).count() == 0


def test_statistiques_comptent_les_projets_partages(client, projet):
    inviter(client, projet, EDITEUR[1])
    accepter(client, EDITEUR, projet)
    assert client.get(f"{API}/projects/stats", headers=entete(EDITEUR)).json()["active_projects"] == 1
    assert client.get(f"{API}/projects/stats", headers=entete(PROPRIO)).json()["active_projects"] == 1
