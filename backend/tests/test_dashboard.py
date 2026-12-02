"""
Tableau de bord : activité par jour, semaine et année, série de jours, et chiffres de la page Projets.
Les données sont créées directement en base, avec des dates choisies.
"""
import os
import time
from datetime import datetime, timedelta, timezone

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.activity import ActivityEvent  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.question import QuestionLog  # noqa: E402
from app.models.source import Source, SourceStatus, SourceType  # noqa: E402

API = "/api/v1"
UTILISATEUR = ("u1", "etudiant@exemple.test")


def entete(personne: tuple[str, str]) -> dict:
    sub, email = personne
    payload = {"sub": sub, "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


def il_y_a(jours: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=jours)


@pytest.fixture(autouse=True)
def base_propre():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def client():
    return TestClient(app)


def remplir():
    """Un projet aujourd'hui, une source importée il y a 3 jours, 3 questions (2 aujourd'hui, 1 hier),
    et une invitation d'équipe aujourd'hui."""
    with SessionLocal() as db:
        projet = Project(user_id="u1", title="Projet test", created_at=il_y_a(0))
        db.add(projet)
        db.commit()
        db.add(Source(user_id="u1", project_id=projet.id, source_type=SourceType.pdf, title="Article",
                      status=SourceStatus.ready, created_at=il_y_a(3)))
        for jours in (0, 0, 1):
            db.add(QuestionLog(user_id="u1", source_id="s1", created_at=il_y_a(jours)))
        db.add(ActivityEvent(project_id=projet.id, actor_id="u1", action="member_invited",
                             summary="Invitation envoyée", created_at=il_y_a(0)))
        db.commit()


def test_sans_activite_tout_est_a_zero(client):
    body = client.get(f"{API}/me/dashboard", headers=entete(UTILISATEUR)).json()
    assert body["totals"]["all"] == 0
    assert body["streak"] == 0 and body["best_day"] is None and body["recent"] == []
    assert len(body["days"]) == 30 and len(body["weeks"]) == 12 and len(body["months"]) == 12
    assert all(d["total"] == 0 for d in body["days"])


def test_activite_comptee_par_jour_et_par_type(client):
    remplir()
    body = client.get(f"{API}/me/dashboard", headers=entete(UTILISATEUR)).json()

    assert body["totals"] == {"project": 1, "source": 1, "question": 3, "team": 1, "research": 0, "all": 6}
    aujourdhui, hier = body["days"][-1], body["days"][-2]
    assert aujourdhui["total"] == 4 and aujourdhui["by_type"]["question"] == 2 and aujourdhui["by_type"]["team"] == 1
    assert hier["total"] == 1 and hier["by_type"]["question"] == 1
    assert body["streak"] == 2  # aujourd'hui et hier, puis un jour sans activité
    assert len(body["recent"]) == 6


def test_annee_choisie_donne_ses_mois_et_sa_carte(client):
    remplir()
    body = client.get(f"{API}/me/dashboard?year=2020", headers=entete(UTILISATEUR)).json()
    assert body["year"] == 2020 and len(body["months"]) == 12 and body["months"][0]["start"] == "2020-01-01"
    assert len(body["heatmap"]) == 366  # 2020 est bissextile
    assert body["year_totals"]["all"] == 0 and body["best_day"] is None


def test_chiffres_de_la_page_projets(client):
    remplir()
    body = client.get(f"{API}/projects/stats", headers=entete(UTILISATEUR)).json()
    assert body["active_projects"] == 1
    assert body["indexed_sources"] == 1 and body["questions_asked"] == 3


def test_chaque_plage_donne_son_nombre_de_barres(client):
    attendu = {"day": 30, "week": 12, "year": 12}
    for plage, nombre in attendu.items():
        body = client.get(f"{API}/me/dashboard?range={plage}", headers=entete(UTILISATEUR)).json()
        assert body["range"] == plage and len(body["series"]) == nombre, plage


def test_tendance_compare_a_la_periode_precedente(client):
    remplir()
    body = client.get(f"{API}/me/dashboard?range=day", headers=entete(UTILISATEUR)).json()
    tous = body["trends"]["all"]
    # Les 6 actions sont dans les 30 derniers jours ; la période d'avant est vide : +100 %.
    assert tous["current"] == 6 and tous["previous"] == 0 and tous["change"] == 100
    assert body["trends"]["question"]["current"] == 3
    assert body["last_activity"] is not None


def test_sans_activite_pas_de_tendance_ni_de_derniere_action(client):
    body = client.get(f"{API}/me/dashboard?range=day", headers=entete(UTILISATEUR)).json()
    assert body["trends"]["all"] == {"current": 0, "previous": 0, "change": 0}
    assert body["last_activity"] is None
    assert all(b["total"] == 0 for b in body["series"])


def test_plage_invalide_est_refusee(client):
    r = client.get(f"{API}/me/dashboard?range=2y", headers=entete(UTILISATEUR))
    assert r.status_code == 422


def test_vue_annee_compare_a_l_annee_precedente(client):
    body = client.get(f"{API}/me/dashboard?range=year&year=2020", headers=entete(UTILISATEUR)).json()
    assert body["range"] == "year" and body["year"] == 2020
    assert len(body["series"]) == 12 and body["series"][0]["start"] == "2020-01-01"
    assert body["trends"]["all"] == {"current": 0, "previous": 0, "change": 0}
