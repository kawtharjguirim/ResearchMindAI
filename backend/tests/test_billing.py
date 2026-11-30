"""
Abonnements Stripe (forfaits Researcher et Lab). Stripe est simulé : aucun appel réseau, aucune clé réelle.
"""
import os
import time
from types import SimpleNamespace

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
import stripe  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.config import Settings, get_settings  # noqa: E402
from app.db.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.billing import Subscription  # noqa: E402
from app.services import billing  # noqa: E402

API = "/api/v1"
UTILISATEUR = ("u1", "etudiant@exemple.test")
PRIX = {
    "stripe_price_researcher_monthly": "price_r_mois",
    "stripe_price_researcher_yearly": "price_r_an",
    "stripe_price_lab_monthly": "price_l_mois",
    "stripe_price_lab_yearly": "price_l_an",
}


def entete(personne: tuple[str, str]) -> dict:
    sub, email = personne
    payload = {"sub": sub, "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


def reglages(**changes) -> Settings:
    """Réglages explicites (ceux du fichier .env ne s'appliquent pas aux tests)."""
    base = dict(
        supabase_jwt_secret=os.environ["SUPABASE_JWT_SECRET"],
        stripe_secret_key="sk_test_factice",
        stripe_webhook_secret="whsec_factice",
        app_public_url="http://localhost:3000",
        **PRIX,
    )
    base.update(changes)
    return Settings(**base)


@pytest.fixture(autouse=True)
def base_propre():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    app.dependency_overrides[get_settings] = lambda: reglages()
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def client():
    return TestClient(app)


def evenement(kind: str, obj: dict) -> dict:
    return {"type": kind, "data": {"object": obj}}


def envoyer_evenement(monkeypatch, client, ev: dict):
    monkeypatch.setattr(billing, "read_event", lambda settings, payload, signature: ev)
    return client.post(f"{API}/billing/webhook", content=b"{}", headers={"stripe-signature": "signature_factice"})


def test_sans_stripe_configure_le_paiement_repond_503(client):
    app.dependency_overrides[get_settings] = lambda: reglages(stripe_secret_key="")
    r = client.post(f"{API}/billing/checkout", headers=entete(UTILISATEUR), json={"plan": "researcher", "interval": "monthly"})
    assert r.status_code == 503


def test_checkout_envoie_le_bon_prix_et_l_identifiant_interne(monkeypatch, client):
    appel = {}

    def fausse_session(**kwargs):
        appel.update(kwargs)
        return SimpleNamespace(url="https://checkout.stripe.test/session_1")

    monkeypatch.setattr(stripe.checkout.Session, "create", fausse_session)
    r = client.post(f"{API}/billing/checkout", headers=entete(UTILISATEUR), json={"plan": "researcher", "interval": "yearly"})

    assert r.status_code == 200
    assert r.json() == {"url": "https://checkout.stripe.test/session_1"}
    assert appel["mode"] == "subscription"
    assert appel["line_items"] == [{"price": "price_r_an", "quantity": 1}]
    assert appel["client_reference_id"] == "u1"
    assert "customer_email" not in appel  # aucun email envoyé à Stripe
    assert appel["metadata"] == {"plan": "researcher"}


def test_plan_inconnu_est_refuse(client):
    r = client.post(f"{API}/billing/checkout", headers=entete(UTILISATEUR), json={"plan": "student", "interval": "monthly"})
    assert r.status_code == 422


def test_un_abonnement_actif_bloque_un_second_paiement(client):
    with SessionLocal() as db:
        db.add(Subscription(user_id="u1", plan="lab", status="active", stripe_customer_id="cus_1", stripe_subscription_id="sub_1"))
        db.commit()
    r = client.post(f"{API}/billing/checkout", headers=entete(UTILISATEUR), json={"plan": "lab", "interval": "monthly"})
    assert r.status_code == 409


def test_forfait_par_defaut_est_student(client):
    r = client.get(f"{API}/billing/me", headers=entete(UTILISATEUR))
    assert r.status_code == 200
    body = r.json()
    assert body["plan"] == "student" and body["status"] == "free"
    assert body["enabled"] is True and body["can_manage"] is False


def test_portail_refuse_sans_client_stripe(client):
    r = client.post(f"{API}/billing/portal", headers=entete(UTILISATEUR))
    assert r.status_code == 404


def test_paiement_termine_active_le_forfait(monkeypatch, client):
    ev = evenement("checkout.session.completed", {
        "mode": "subscription", "client_reference_id": "u1", "metadata": {"plan": "lab"},
        "customer": "cus_1", "subscription": "sub_1",
    })
    assert envoyer_evenement(monkeypatch, client, ev).status_code == 200

    body = client.get(f"{API}/billing/me", headers=entete(UTILISATEUR)).json()
    assert body["plan"] == "lab" and body["status"] == "active" and body["can_manage"] is True


def test_changement_de_periode_met_a_jour_le_forfait(monkeypatch, client):
    with SessionLocal() as db:
        db.add(Subscription(user_id="u1", plan="researcher", status="active", stripe_customer_id="cus_1", stripe_subscription_id="sub_1"))
        db.commit()
    ev = evenement("customer.subscription.updated", {
        "id": "sub_1", "status": "active", "metadata": {"user_id": "u1", "plan": "lab"},
        "items": {"data": [{"price": {"id": "price_l_an"}}]}, "current_period_end": 1900000000,
    })
    assert envoyer_evenement(monkeypatch, client, ev).status_code == 200

    body = client.get(f"{API}/billing/me", headers=entete(UTILISATEUR)).json()
    assert body["plan"] == "lab" and body["status"] == "active"
    assert body["current_period_end"] is not None


def test_resiliation_revient_au_forfait_student(monkeypatch, client):
    with SessionLocal() as db:
        db.add(Subscription(user_id="u1", plan="lab", status="active", stripe_customer_id="cus_1", stripe_subscription_id="sub_1"))
        db.commit()
    ev = evenement("customer.subscription.deleted", {"id": "sub_1", "status": "canceled", "metadata": {"user_id": "u1"}})
    assert envoyer_evenement(monkeypatch, client, ev).status_code == 200

    body = client.get(f"{API}/billing/me", headers=entete(UTILISATEUR)).json()
    assert body["plan"] == "student" and body["status"] == "canceled"


def test_signature_invalide_est_refusee(monkeypatch, client):
    def signature_fausse(settings, payload, signature):
        raise billing.InvalidSignature("bad signature")

    monkeypatch.setattr(billing, "read_event", signature_fausse)
    r = client.post(f"{API}/billing/webhook", content=b"{}", headers={"stripe-signature": "mauvaise"})
    assert r.status_code == 400


def test_evenement_non_utilise_ne_change_rien(monkeypatch, client):
    ev = evenement("invoice.created", {"id": "in_1"})
    assert envoyer_evenement(monkeypatch, client, ev).status_code == 200
    assert client.get(f"{API}/billing/me", headers=entete(UTILISATEUR)).json()["plan"] == "student"
