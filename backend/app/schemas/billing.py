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
