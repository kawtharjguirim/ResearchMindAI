"""
Abonnement d'un utilisateur (forfait Student, Researcher ou Lab).

Une ligne par utilisateur, créée au premier paiement. Le forfait est mis à jour uniquement à partir
des événements envoyés par Stripe (webhook). Un utilisateur sans ligne est au forfait gratuit Student.
"""
from datetime import datetime, timezone

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base

FREE_PLAN = "student"


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Subscription(Base):
    __tablename__ = "billing_subscriptions"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    plan: Mapped[str] = mapped_column(String(20), default=FREE_PLAN, nullable=False)
    # free, active, trialing, past_due, canceled, unpaid, incomplete_expired (statuts Stripe)
    status: Mapped[str] = mapped_column(String(30), default="free", nullable=False)
    stripe_customer_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    stripe_subscription_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)
