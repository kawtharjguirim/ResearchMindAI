from types import SimpleNamespace

import pytest

from app.services import courriel, rag_corpus


@pytest.fixture(autouse=True)
def corpus_simule(monkeypatch):
    """Mode simulé par défaut, même si rag/data/chunks.jsonl existe sur la machine : sinon les
    tests construiraient le vrai index et appelleraient Ollama. Le fixture real_corpus le réactive."""
    monkeypatch.setattr(rag_corpus, "disponible", lambda: False)


@pytest.fixture(autouse=True)
def sans_courriel_reel(monkeypatch):
    """Aucun email réel pendant les tests, même si backend/.env configure un serveur SMTP
    (le conteneur reçoit ce fichier). Les tests d'envoi remplacent ces réglages à leur tour."""
    monkeypatch.setattr(courriel, "get_settings", lambda: SimpleNamespace(
        smtp_host="", smtp_from="", smtp_port=587, smtp_user="", smtp_password="", smtp_starttls=True,
        smtp_ssl=False, app_public_url="http://localhost:3000"))
