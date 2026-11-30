"""
Abonnements Stripe : forfaits Researcher et Lab (le forfait Student reste gratuit).

- Le paiement se fait sur la page Stripe Checkout, hébergée par Stripe : aucune donnée de carte ne transite par l'API.
- Le forfait change uniquement avec les événements envoyés par Stripe (webhook), jamais sur la seule demande du navigateur.
- Stripe reçoit l'identifiant interne de l'utilisateur (client_reference_id), jamais son adresse email.
"""

from datetime import datetime, timezone

import stripe
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.billing import FREE_PLAN, Subscription

PLANS = ("researcher", "lab")
INTERVALS = ("monthly", "yearly")
# Statuts Stripe qui gardent le forfait payant : un paiement en retard n'enlève pas l'accès tout de suite.
KEEPS_ACCESS = ("active", "trialing", "past_due")
ENDED = ("canceled", "unpaid", "incomplete_expired")


class BillingError(Exception):
    """Paiements non configurés, ou demande refusée par Stripe."""


class InvalidSignature(Exception):
    """L'événement reçu n'a pas pu être vérifié avec le secret du webhook."""


def enabled(settings: Settings) -> bool:
    return bool(settings.stripe_secret_key)


def _prices(settings: Settings) -> dict[tuple[str, str], str]:
    return {
        ("researcher", "monthly"): settings.stripe_price_researcher_monthly,
        ("researcher", "yearly"): settings.stripe_price_researcher_yearly,
        ("lab", "monthly"): settings.stripe_price_lab_monthly,
        ("lab", "yearly"): settings.stripe_price_lab_yearly,
    }


def _plan_of_price(settings: Settings, price_id: str) -> str | None:
    for (plan, _interval), value in _prices(settings).items():
        if value and value == price_id:
            return plan
    return None


def create_checkout(settings: Settings, user_id: str, plan: str, interval: str) -> str:
    """Crée une session Stripe Checkout d'abonnement et renvoie son adresse de paiement."""
    if not enabled(settings):
        raise BillingError("Payments are not configured: STRIPE_SECRET_KEY is empty.")
    price = _prices(settings).get((plan, interval), "")
    if not price:
        raise BillingError(f"No Stripe price configured for {plan} ({interval}).")

    stripe.api_key = settings.stripe_secret_key
    try:
        session = stripe.checkout.Session.create(
            mode="subscription",
            line_items=[{"price": price, "quantity": 1}],
            client_reference_id=user_id,
            metadata={"plan": plan},
            subscription_data={"metadata": {"plan": plan, "user_id": user_id}},
            success_url=f"{settings.app_public_url}/billing?checkout=success",
            cancel_url=f"{settings.app_public_url}/billing?checkout=cancel",
        )
    except stripe.StripeError as exc:
        raise BillingError(f"Stripe refused the request: {exc}") from exc
    return session.url


def create_portal(settings: Settings, customer_id: str) -> str:
    """Portail Stripe où l'utilisateur gère son moyen de paiement, ses factures et son abonnement."""
    if not enabled(settings):
        raise BillingError("Payments are not configured: STRIPE_SECRET_KEY is empty.")
    stripe.api_key = settings.stripe_secret_key
    try:
        session = stripe.billing_portal.Session.create(
            customer=customer_id,
            return_url=f"{settings.app_public_url}/billing",
        )
    except stripe.StripeError as exc:
        raise BillingError(f"Stripe refused the request: {exc}") from exc
    return session.url


def read_event(settings: Settings, payload: bytes, signature: str):
    """Vérifie la signature de l'événement Stripe et renvoie l'événement."""
    if not settings.stripe_webhook_secret:
        raise BillingError("STRIPE_WEBHOOK_SECRET is empty.")
    try:
        return stripe.Webhook.construct_event(payload, signature, settings.stripe_webhook_secret)
    except Exception as exc:  # signature absente, périmée ou fausse, ou corps illisible
        raise InvalidSignature(str(exc)) from exc


def current(db: Session, user_id: str) -> Subscription | None:
    return db.get(Subscription, user_id)


def apply_event(db: Session, event, settings: Settings) -> bool:
    """Met à jour l'abonnement à partir d'un événement Stripe. Renvoie False si l'événement n'est pas utilisé."""
    kind = event["type"]
    obj = event["data"]["object"]
    if kind == "checkout.session.completed":
        return _checkout_completed(db, obj)
    if kind in ("customer.subscription.updated", "customer.subscription.deleted"):
        return _subscription_changed(db, kind, obj, settings)
    return False


def _row(db: Session, user_id: str) -> Subscription:
    sub = db.get(Subscription, user_id)
    if sub is None:
        sub = Subscription(
            user_id=user_id, plan=FREE_PLAN, status="free", stripe_customer_id="", stripe_subscription_id="",
        )
        db.add(sub)
    return sub


def _checkout_completed(db: Session, obj) -> bool:
    user_id = obj.get("client_reference_id")
    plan = (obj.get("metadata") or {}).get("plan")
    if obj.get("mode") != "subscription" or not user_id or plan not in PLANS:
        return False
    sub = _row(db, user_id)
    sub.plan = plan
    sub.status = "active"
    sub.stripe_customer_id = obj.get("customer") or ""
    sub.stripe_subscription_id = obj.get("subscription") or ""
    db.commit()
    return True


def _first_item(obj) -> dict:
    items = (obj.get("items") or {}).get("data") or []
    return items[0] if items else {}


def _first_price(obj) -> str:
    return (_first_item(obj).get("price") or {}).get("id") or ""


def _timestamp(value) -> datetime | None:
    return datetime.fromtimestamp(int(value), tz=timezone.utc) if value else None


def _subscription_changed(db: Session, kind: str, obj, settings: Settings) -> bool:
    user_id = (obj.get("metadata") or {}).get("user_id")
    sub = db.get(Subscription, user_id) if user_id else None
    if sub is None:
        sub = db.query(Subscription).filter_by(stripe_subscription_id=obj.get("id", "")).first()
    if sub is None:
        return False

    status = "canceled" if kind.endswith("deleted") else (obj.get("status") or sub.status)
    if kind.endswith("deleted") or status in ENDED:
        sub.plan = FREE_PLAN
    else:
        plan = _plan_of_price(settings, _first_price(obj))
        if plan:
            sub.plan = plan
    sub.status = status
    sub.stripe_subscription_id = obj.get("id") or sub.stripe_subscription_id
    # Selon la version de l'API Stripe, la fin de période est sur l'abonnement ou sur sa ligne.
    period_end = obj.get("current_period_end") or _first_item(obj).get("current_period_end")
    sub.current_period_end = _timestamp(period_end) or sub.current_period_end
    db.commit()
    return True
