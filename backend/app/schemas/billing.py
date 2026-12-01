from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class CheckoutIn(BaseModel):
    plan: Literal["researcher", "lab"]
    interval: Literal["monthly", "yearly"]


class BillingRead(BaseModel):
    enabled: bool  # false tant que STRIPE_SECRET_KEY n'est pas renseignée
    plan: str
    status: str
    current_period_end: datetime | None
    can_manage: bool  # vrai si un client Stripe existe (portail de facturation disponible)


class UrlRead(BaseModel):
    url: str


class InvoiceRead(BaseModel):
    id: str
    number: str | None
    created: datetime | None
    amount: int  # en centimes
    currency: str
    status: str  # paid, open, uncollectible, void, draft
    hosted_url: str | None
    pdf_url: str | None


class UpcomingRead(BaseModel):
    amount: int  # en centimes, prochain montant prévu
    currency: str


class OverviewRead(BaseModel):
    enabled: bool
    plan: str
    status: str
    can_manage: bool
    interval: Literal["monthly", "yearly"] | None
    current_period_start: datetime | None
    current_period_end: datetime | None
    cancel_at_period_end: bool
    upcoming: UpcomingRead | None
    invoices: list[InvoiceRead]
