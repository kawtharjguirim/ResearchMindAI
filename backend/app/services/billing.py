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


def ensure_customer(db: Session, settings: Settings, user_id: str) -> str:
    """Renvoie le client Stripe de l'utilisateur, en le créant une seule fois.

    Sans cela, chaque session de paiement crée un nouveau client Stripe, et l'historique affiché
    ne contient que les factures du dernier client. Le client ne porte que l'identifiant interne."""
    if not enabled(settings):
        raise BillingError("Payments are not configured: STRIPE_SECRET_KEY is empty.")
    sub = _row(db, user_id)
    if sub.stripe_customer_id:
        return sub.stripe_customer_id
    stripe.api_key = settings.stripe_secret_key
    try:
        customer = stripe.Customer.create(metadata={"user_id": user_id})
    except stripe.StripeError as exc:
        raise BillingError(f"Stripe refused the request: {exc}") from exc
    sub.stripe_customer_id = customer.id
    db.commit()
    return customer.id


def create_checkout(settings: Settings, user_id: str, plan: str, interval: str, customer_id: str) -> str:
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
            customer=customer_id,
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


def _as_dict(obj):
    """Stripe objects are not dicts in recent library versions: convert them for reading."""
    return obj.to_dict() if hasattr(obj, "to_dict") else obj


def _interval_of_price(settings: Settings, price_id: str) -> str | None:
    for (_plan, interval), value in _prices(settings).items():
        if value and value == price_id:
            return interval
    return None


def _invoice(d: dict) -> dict:
    return {
        "id": d.get("id", ""),
        "number": d.get("number"),
        "created": _timestamp(d.get("created")),
        "amount": int(d.get("amount_paid") or 0),  # en centimes
        "currency": d.get("currency") or "eur",
        "status": d.get("status") or "",
        "hosted_url": d.get("hosted_invoice_url"),
        "pdf_url": d.get("invoice_pdf"),
    }


def _customer_ids(settings: Settings, user_id: str, stored: str) -> list[str]:
    """Tous les clients Stripe de l'utilisateur : le client enregistré, et ceux marqués avec son identifiant.
    La recherche Stripe peut avoir quelques minutes de retard ; le client enregistré est toujours inclus."""
    ids = {stored}
    if user_id.replace("-", "").isalnum():  # l'identifiant est mis dans la requête : on le limite aux caractères sûrs
        try:
            for customer in stripe.Customer.search(query=f"metadata['user_id']:'{user_id}'", limit=100).data:
                ids.add(customer.id)
        except stripe.StripeError:
            pass
    return sorted(ids)


def overview_details(settings: Settings, sub: Subscription | None) -> dict:
    """Détails lus chez Stripe : période en cours, fin de période, prochain montant et historique des factures.
    Si Stripe ne répond pas, les champs restent vides au lieu de faire échouer la page."""
    details = {
        "interval": None,
        "current_period_start": None,
        "current_period_end": None,
        "cancel_at_period_end": False,
        "upcoming": None,
        "invoices": [],
    }
    if not enabled(settings) or sub is None or not sub.stripe_customer_id:
        return details

    stripe.api_key = settings.stripe_secret_key
    try:
        if sub.stripe_subscription_id:
            s = _as_dict(stripe.Subscription.retrieve(sub.stripe_subscription_id))
            item = _first_item(s)
            details["interval"] = _interval_of_price(settings, (item.get("price") or {}).get("id") or "")
            details["current_period_start"] = _timestamp(s.get("current_period_start") or item.get("current_period_start"))
            details["current_period_end"] = _timestamp(s.get("current_period_end") or item.get("current_period_end"))
            details["cancel_at_period_end"] = bool(s.get("cancel_at_period_end"))
        invoices = []
        for customer_id in _customer_ids(settings, sub.user_id, sub.stripe_customer_id):
            invoices += [_invoice(_as_dict(i)) for i in stripe.Invoice.list(customer=customer_id, limit=24).data]
        invoices.sort(key=lambda i: i["created"] or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
        details["invoices"] = invoices[:24]
    except stripe.StripeError:
        return details

    # Prochain montant : create_preview dans les versions récentes de la bibliothèque, upcoming dans les anciennes.
    upcoming = getattr(stripe.Invoice, "create_preview", None) or getattr(stripe.Invoice, "upcoming", None)
    if upcoming and sub.stripe_subscription_id:
        try:
            up = _as_dict(upcoming(customer=sub.stripe_customer_id, subscription=sub.stripe_subscription_id))
            details["upcoming"] = {"amount": int(up.get("amount_due") or 0), "currency": up.get("currency") or "eur"}
        except stripe.StripeError:
            pass
    return details


def current(db: Session, user_id: str) -> Subscription | None:
    return db.get(Subscription, user_id)


def _plain(event):
    """Recent versions of the Stripe library return objects that are not dicts: convert them to plain dicts."""
    return event.to_dict() if hasattr(event, "to_dict") else event


def apply_event(db: Session, event, settings: Settings) -> bool:
    """Met à jour l'abonnement à partir d'un événement Stripe. Renvoie False si l'événement n'est pas utilisé."""
    event = _plain(event)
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
