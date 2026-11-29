"""
Invitations par email (phase 4) : contenu du message, envoi SMTP, et réponse de l'API.
Le serveur SMTP est remplacé par une doublure : aucun email réel n'est envoyé.
"""
import os
import smtplib
import time
import types

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.session import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services import courriel  # noqa: E402

API = "/api/v1"
PROPRIO = ("u1", "proprio@exemple.test")
EDITEUR = ("u2", "editeur@exemple.test")

REGLAGES = types.SimpleNamespace(
    smtp_host="smtp.exemple.test", smtp_port=587, smtp_user="compte", smtp_password="mot-de-passe-fictif",
    smtp_from="app@exemple.test", smtp_starttls=True, smtp_ssl=False, app_public_url="http://localhost:3000/")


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


@pytest.fixture
def smtp_faux(monkeypatch):
    """SMTP configuré, avec une connexion factice qui note ce qui lui est envoyé."""
    monkeypatch.setattr(courriel, "get_settings", lambda: REGLAGES)
    envois = []

    class SMTPFaux:
        def __init__(self, hote, port, timeout):
            envois.append(("connexion", hote, port))

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def starttls(self):
            envois.append(("starttls",))

        def login(self, utilisateur, mot_de_passe):
            envois.append(("login", utilisateur))

        def send_message(self, message):
            envois.append(("message", message))

    monkeypatch.setattr(courriel.smtplib, "SMTP", SMTPFaux)
    return envois


def test_message_contient_le_projet_le_role_et_le_lien_sans_email_de_l_expediteur(smtp_faux):
    message = courriel.message_invitation("invite@exemple.test", "Mon projet", "editor")
    corps = message.get_content()
    assert message["To"] == "invite@exemple.test" and message["From"] == "app@exemple.test"
    assert "Mon projet" in message["Subject"]
    assert "an editor" in corps
    assert "http://localhost:3000/invitations" in corps          # le slash final du réglage est retiré
    assert "proprio@" not in str(message)                          # pas d'adresse de l'expéditeur de l'invitation


def test_envoi_smtp_avec_starttls_puis_connexion(smtp_faux):
    courriel.envoyer_invitation("invite@exemple.test", "Mon projet", "reader")
    assert [e[0] for e in smtp_faux] == ["connexion", "starttls", "login", "message"]
    assert smtp_faux[0][1:] == ("smtp.exemple.test", 587)
    assert smtp_faux[2] == ("login", "compte")
    assert smtp_faux[3][1]["To"] == "invite@exemple.test"


def test_sans_configuration_rien_n_est_envoye(monkeypatch):
    monkeypatch.setattr(courriel, "get_settings", lambda: types.SimpleNamespace(
        smtp_host="", smtp_from="", smtp_port=587, smtp_user="", smtp_password="", smtp_starttls=True,
        smtp_ssl=False, app_public_url="http://localhost:3000"))
    monkeypatch.setattr(courriel.smtplib, "SMTP", lambda *a, **k: pytest.fail("ne doit pas se connecter"))
    assert courriel.configure() is False
    courriel.envoyer_invitation("invite@exemple.test", "Mon projet", "editor")


@pytest.mark.parametrize("erreur", [smtplib.SMTPException("refusé"), OSError("réseau coupé")])
def test_echec_smtp_ne_leve_pas_d_exception(monkeypatch, erreur):
    monkeypatch.setattr(courriel, "get_settings", lambda: REGLAGES)

    class SMTPEnPanne:
        def __init__(self, *a, **k):
            raise erreur

    monkeypatch.setattr(courriel.smtplib, "SMTP", SMTPEnPanne)
    courriel.envoyer_invitation("invite@exemple.test", "Mon projet", "editor")   # ne lève rien


def test_invitation_declenche_l_envoi_et_indique_la_configuration(client, projet, monkeypatch):
    envoyees = []
    monkeypatch.setattr(courriel, "envoyer_invitation", lambda *a: envoyees.append(a))
    monkeypatch.setattr(courriel, "configure", lambda: False)
    r = client.post(f"{API}/projects/{projet}/members", headers=entete(PROPRIO),
                    json={"email": EDITEUR[1], "role": "editor"})
    assert r.status_code == 201
    assert r.json()["courriel_configure"] is False
    assert envoyees == [(EDITEUR[1], "Projet partagé", "editor")]

    monkeypatch.setattr(courriel, "configure", lambda: True)
    r = client.post(f"{API}/projects/{projet}/members", headers=entete(PROPRIO),
                    json={"email": "autre@exemple.test", "role": "reader"})
    assert r.status_code == 201 and r.json()["courriel_configure"] is True
