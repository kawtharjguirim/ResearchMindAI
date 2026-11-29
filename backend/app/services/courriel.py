"""
Envoi des invitations par email (phase 4), par SMTP.

Sans serveur configuré (SMTP_HOST et SMTP_FROM vides), rien n'est envoyé : l'invitation existe quand
même, et la réponse de l'API le signale (courriel_configure). Un échec d'envoi est journalisé sans
annuler l'invitation. L'email ne contient ni l'adresse de l'expéditeur de l'invitation, ni rien
d'autre que le titre du projet, le rôle proposé et le lien vers la page des invitations.
"""
import logging
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings

logger = logging.getLogger(__name__)

ROLES = {"editor": "an editor (you can change the project)", "reader": "a reader (you can read the project)"}
DELAI_SMTP = 20   # secondes


def configure() -> bool:
    reglages = get_settings()
    return bool(reglages.smtp_host and reglages.smtp_from)


def message_invitation(destinataire: str, titre_projet: str, role: str) -> EmailMessage:
    reglages = get_settings()
    lien = f"{reglages.app_public_url.rstrip('/')}/invitations"
    message = EmailMessage()
    message["Subject"] = f"Invitation to collaborate on « {titre_projet} » — ResearchMind AI"
    message["From"] = reglages.smtp_from
    message["To"] = destinataire
    message.set_content(
        "Hello,\n\n"
        f"You have been invited to collaborate on the project « {titre_projet} » on ResearchMind AI, "
        f"as {ROLES[role]}.\n\n"
        "To accept or decline, sign in with this email address (create an account first if you do not "
        f"have one), then open:\n{lien}\n\n"
        "If you were not expecting this invitation, you can ignore this message.\n"
    )
    return message


def envoyer_invitation(destinataire: str, titre_projet: str, role: str) -> None:
    """Envoie l'invitation. Ne lève jamais : un échec est journalisé, sans l'adresse du destinataire."""
    if not configure():
        return
    reglages = get_settings()
    try:
        classe = smtplib.SMTP_SSL if reglages.smtp_ssl else smtplib.SMTP
        with classe(reglages.smtp_host, reglages.smtp_port, timeout=DELAI_SMTP) as serveur:
            if reglages.smtp_starttls and not reglages.smtp_ssl:
                serveur.starttls()
            if reglages.smtp_user:
                serveur.login(reglages.smtp_user, reglages.smtp_password)
            serveur.send_message(message_invitation(destinataire, titre_projet, role))
    except (smtplib.SMTPException, OSError) as e:
        logger.warning("Invitation par email non envoyée : %s", type(e).__name__)
