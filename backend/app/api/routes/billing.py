"""
Abonnements Stripe.

    GET  /billing/me          forfait de l'utilisateur connecté
    POST /billing/checkout    crée la page de paiement Stripe pour un forfait et une période
    POST /billing/portal      ouvre le portail Stripe (moyen de paiement, factures, résiliation)
    POST /billing/webhook     reçoit les événements Stripe (sans jeton : vérifié par signature)
"""
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.auth import CurrentUser, get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.billing import FREE_PLAN
from app.schemas.billing import BillingRead, CheckoutIn, OverviewRead, UrlRead
from app.services import billing

router = APIRouter(prefix="/billing", tags=["billing"])


@router.get("/me", response_model=BillingRead)
def my_billing(
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
):
    sub = billing.current(db, user.id)
    return {
        "enabled": billing.enabled(settings),
        "plan": sub.plan if sub else FREE_PLAN,
        "status": sub.status if sub else "free",
        "current_period_end": sub.current_period_end if sub else None,
        "can_manage": bool(sub and sub.stripe_customer_id),
    }


@router.get("/overview", response_model=OverviewRead)
def overview(
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
):
    """Page « Plan & billing » : forfait, période, prochain montant et historique des paiements."""
    sub = billing.current(db, user.id)
    return {
        "enabled": billing.enabled(settings),
        "plan": sub.plan if sub else FREE_PLAN,
        "status": sub.status if sub else "free",
        "can_manage": bool(sub and sub.stripe_customer_id),
        **billing.overview_details(settings, sub),
    }


@router.post("/checkout", response_model=UrlRead)
def checkout(
    body: CheckoutIn,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
):
    sub = billing.current(db, user.id)
    if sub and sub.stripe_subscription_id and sub.status in billing.KEEPS_ACCESS:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "You already have a paid plan. Change it from the billing portal.",
        )
    try:
        customer_id = billing.ensure_customer(db, settings, user.id)
        url = billing.create_checkout(settings, user.id, body.plan, body.interval, customer_id)
    except billing.BillingError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    return {"url": url}


@router.post("/portal", response_model=UrlRead)
def portal(
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
):
    sub = billing.current(db, user.id)
    if not sub or not sub.stripe_customer_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No subscription to manage yet.")
    try:
        url = billing.create_portal(settings, sub.stripe_customer_id)
    except billing.BillingError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    return {"url": url}


@router.post("/webhook")
async def webhook(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    payload = await request.body()
    try:
        event = billing.read_event(settings, payload, request.headers.get("stripe-signature", ""))
    except billing.InvalidSignature as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid signature") from exc
    except billing.BillingError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    billing.apply_event(db, event, settings)
    return {"received": True}
