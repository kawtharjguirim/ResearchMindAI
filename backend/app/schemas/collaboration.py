"""Schémas du partage de projet : invitations, membres et invitations reçues."""
import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
Role = Literal["editor", "reader"]


def normaliser_email(valeur: str) -> str:
    """Email en minuscules, sans espaces ; ValueError s'il n'a pas la forme d'une adresse."""
    email = valeur.strip().lower()
    if len(email) > 320 or not _EMAIL.match(email):
        raise ValueError("Invalid email address")
    return email


class MemberInvite(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    role: Role

    @field_validator("email")
    @classmethod
    def valider_email(cls, v: str) -> str:
        return normaliser_email(v)


class MemberUpdate(BaseModel):
    role: Role


class MemberRead(BaseModel):
    id: str
    email: str
    role: str
    status: str
    invited_at: datetime


class ActivityRead(BaseModel):
    id: str
    actor: str          # email de l'auteur (ou « A member » s'il n'est pas connu)
    action: str
    summary: str
    created_at: datetime


class MemberInvited(MemberRead):
    # Vrai si le serveur est configuré pour envoyer l'email d'invitation (sinon, l'invitation existe sans email).
    courriel_configure: bool


class InvitationRead(BaseModel):
    id: str
    project_id: str
    project_title: str
    role: str
    invited_at: datetime
