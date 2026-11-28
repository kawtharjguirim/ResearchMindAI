"""
Research Twin : création depuis le projet, fiche, éléments, suggestions, chronologie et isolation.
Le LLM est remplacé par une doublure ; les textes sont des données de test fictives.
"""
import os
import time

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.source import Chunk, Source, SourceStatus, SourceType  # noqa: E402
from app.services.video import llm  # noqa: E402

API = "/api/v1"
PASSAGE = ("Dans cette étude de test, nous utilisons le réseau FictifNet sur le jeu de données JeuTest. "
           "La précision atteint 0,91 sur la partie de validation. Une limite est la petite taille du jeu. ") * 2


def auth(sub: str) -> dict:
    payload = {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def projet(client):
    r = client.post(f"{API}/projects", headers=auth("u1"), json={
        "title": "Projet de test", "problem": "Un problème fictif", "research_question": "Question fictive ?",
        "objectives": ["Objectif A", "Objectif B"], "hypotheses": ["Hypothèse H1"]})
    assert r.status_code == 201
    return r.json()["id"]


def url(projet_id: str, chemin: str = "") -> str:
    return f"{API}/projects/{projet_id}/twin{chemin}"


# ---------- Création et fiche ----------

def test_twin_cree_depuis_le_projet(client, projet):
    twin = client.get(url(projet), headers=auth("u1")).json()
    assert twin["title"] == "Projet de test"
    assert [i["title"] for i in twin["items"] if i["section"] == "objective"] == ["Objectif A", "Objectif B"]
    hypotheses = [i for i in twin["items"] if i["section"] == "hypothesis"]
    assert hypotheses[0]["status"] == "proposed"
    assert twin["counts"] == {"sources": 0, "objectives": 2, "hypotheses": 1, "experiments": 0, "pending_suggestions": 0}
    # Un second accès ne recrée pas les éléments.
    assert len(client.get(url(projet), headers=auth("u1")).json()["items"]) == 3


def test_modifier_la_fiche_et_historique(client, projet):
    r = client.patch(url(projet), headers=auth("u1"), json={
        "research_question": "Nouvelle question ?", "related_questions": ["Q2 ?", " "], "context": "Contexte", "progress": 40})
    assert r.status_code == 200
    twin = r.json()
    assert twin["research_question"] == "Nouvelle question ?"
    assert twin["related_questions"] == ["Q2 ?"]
    assert twin["progress"] == 40
    actions = [h["action"] for h in client.get(url(projet, "/history"), headers=auth("u1")).json()]
    assert "question_updated" in actions and "twin_created" in actions


# ---------- Éléments ----------

def test_ajouter_modifier_supprimer_un_element(client, projet):
    r = client.post(url(projet, "/items"), headers=auth("u1"), json={
        "section": "experiment", "title": "Expérience 1", "details": {"parameters": "lr=0.001"}})
    assert r.status_code == 201
    item = r.json()
    assert item["status"] == "planned"                 # statut par défaut de la section
    r = client.patch(url(projet, f"/items/{item['id']}"), headers=auth("u1"), json={"status": "completed"})
    assert r.json()["status"] == "completed"
    assert client.delete(url(projet, f"/items/{item['id']}"), headers=auth("u1")).status_code == 204
    resumes = [h["summary"] for h in client.get(url(projet, "/history"), headers=auth("u1")).json()]
    assert any("planned → completed" in s for s in resumes)


def test_statut_ou_champ_invalide_refuse(client, projet):
    r = client.post(url(projet, "/items"), headers=auth("u1"), json={"section": "hypothesis", "title": "H", "status": "done"})
    assert r.status_code == 422
    r = client.post(url(projet, "/items"), headers=auth("u1"), json={"section": "dataset", "title": "D", "details": {"inconnu": "x"}})
    assert r.status_code == 422


def test_objectifs_synchronises_avec_le_projet(client, projet):
    client.get(url(projet), headers=auth("u1"))
    client.post(url(projet, "/items"), headers=auth("u1"), json={"section": "objective", "title": "Objectif C"})
    assert client.get(f"{API}/projects/{projet}", headers=auth("u1")).json()["objectives"] == ["Objectif A", "Objectif B", "Objectif C"]


def test_twin_d_un_autre_utilisateur_introuvable(client, projet):
    assert client.get(url(projet), headers=auth("u2")).status_code == 404
    assert client.post(url(projet, "/items"), headers=auth("u2"), json={"section": "method", "title": "M"}).status_code == 404


# ---------- Suggestions ----------

@pytest.fixture
def source_du_projet(projet):
    with SessionLocal() as db:
        s = Source(user_id="u1", project_id=projet, source_type=SourceType.pdf, title="Article de test",
                   filename="test.pdf", status=SourceStatus.ready)
        db.add(s)
        db.flush()
        db.add(Chunk(source_id=s.id, position=0, start=0.0, end=0.0, timestamp="p. 3", text=PASSAGE))
        db.commit()
        return s.id


def faux_llm(elements):
    return lambda messages, schema=None, appels=None, etape=None: {"elements": elements}


ELEMENTS = [
    {"section": "method", "titre": "FictifNet", "description": "Réseau utilisé.",
     "phrase": "nous utilisons le réseau FictifNet sur le jeu de données JeuTest"},
    {"section": "limitation", "titre": "Petit jeu de données", "description": "Limite citée.",
     "phrase": "Une limite est la petite taille du jeu."},
    {"section": "result", "titre": "Précision inventée", "description": "x",
     "phrase": "la précision atteint 0,99 sur tous les jeux du monde entier"},     # absente : rejetée
]


def test_suggestions_generees_puis_acceptees_et_rejetees(client, projet, source_du_projet, monkeypatch):
    monkeypatch.setattr(llm, "chat", faux_llm(ELEMENTS))
    r = client.post(url(projet, "/suggestions/generate"), headers=auth("u1"))
    assert r.status_code == 202
    job = client.get(f"{API}/knowledge/jobs/{r.json()['id']}", headers=auth("u1")).json()
    assert job["status"] == "done"
    suggestions = client.get(url(projet, "/suggestions"), headers=auth("u1")).json()
    assert {s["title"] for s in suggestions} == {"FictifNet", "Petit jeu de données"}
    assert all(s["location"] == "p. 3" and s["document_title"] == "Article de test" for s in suggestions)

    methode = next(s for s in suggestions if s["section"] == "method")
    limite = next(s for s in suggestions if s["section"] == "limitation")
    # Accepter après modification (bouton Edit) : le titre modifié est gardé, la source aussi.
    item = client.post(url(projet, f"/suggestions/{methode['id']}/accept"), headers=auth("u1"),
                       json={"title": "Réseau FictifNet"}).json()
    assert item["title"] == "Réseau FictifNet" and item["origin"] == "suggestion"
    assert item["sources"][0]["excerpt"].startswith("nous utilisons le réseau FictifNet")
    assert client.post(url(projet, f"/suggestions/{limite['id']}/reject"), headers=auth("u1")).status_code == 200
    # Une suggestion décidée ne peut pas l'être une seconde fois.
    assert client.post(url(projet, f"/suggestions/{methode['id']}/accept"), headers=auth("u1")).status_code == 409
    assert client.get(url(projet, "/suggestions"), headers=auth("u1")).json() == []

    # Relancer ne recrée pas les mêmes suggestions.
    client.post(url(projet, "/suggestions/generate"), headers=auth("u1"))
    assert client.get(url(projet, "/suggestions"), headers=auth("u1")).json() == []

    actions = [h["action"] for h in client.get(url(projet, "/history"), headers=auth("u1")).json()]
    assert {"suggestion_accepted", "suggestion_rejected", "source_added"} <= set(actions)


def test_generer_sans_source_termine_avec_message(client, projet, monkeypatch):
    monkeypatch.setattr(llm, "chat", faux_llm(ELEMENTS))
    r = client.post(url(projet, "/suggestions/generate"), headers=auth("u1"))
    job = client.get(f"{API}/knowledge/jobs/{r.json()['id']}", headers=auth("u1")).json()
    assert job["status"] == "done"
    assert "No ready source" in job["message"]


# ---------- Réponses de l'assistant ----------

CITATION = "La précision atteint 0,91 sur la partie de validation."


def test_reponse_ajoutee_comme_nouvel_element(client, projet, source_du_projet):
    r = client.post(url(projet, "/items/from-answer"), headers=auth("u1"), json={
        "source_id": source_du_projet, "excerpt": CITATION, "location": "p. 3",
        "section": "result", "title": "  Précision de FictifNet ", "description": "Réponse de l'assistant."})
    assert r.status_code == 201
    item = r.json()
    assert item["title"] == "Précision de FictifNet" and item["origin"] == "assistant"
    assert item["sources"] == [{"document_key": f"source:{source_du_projet}", "document_title": "Article de test",
                                "location": "p. 3", "excerpt": CITATION}]
    actions = [h["action"] for h in client.get(url(projet, "/history"), headers=auth("u1")).json()]
    assert "answer_added" in actions


def test_reponse_jointe_comme_preuve_d_une_hypothese(client, projet, source_du_projet):
    hypothese = next(i for i in client.get(url(projet), headers=auth("u1")).json()["items"] if i["section"] == "hypothesis")
    corps = {"source_id": source_du_projet, "excerpt": CITATION, "location": "p. 3", "item_id": hypothese["id"]}
    r = client.post(url(projet, "/items/from-answer"), headers=auth("u1"), json=corps)
    assert r.status_code == 200
    assert r.json()["title"] == "Hypothèse H1" and len(r.json()["sources"]) == 1
    # La même citation n'est pas jointe deux fois.
    r = client.post(url(projet, "/items/from-answer"), headers=auth("u1"), json=corps)
    assert r.status_code == 200 and len(r.json()["sources"]) == 1


def test_citation_absente_de_la_source_refusee(client, projet, source_du_projet):
    for extrait in ("La précision atteint 0,99 sur tous les jeux.", "La précision"):    # inventée, trop courte
        r = client.post(url(projet, "/items/from-answer"), headers=auth("u1"), json={
            "source_id": source_du_projet, "excerpt": extrait, "section": "result", "title": "R"})
        assert r.status_code == 422


def test_reponse_sans_cible_ou_source_d_un_autre_refusee(client, projet, source_du_projet):
    r = client.post(url(projet, "/items/from-answer"), headers=auth("u1"), json={"source_id": source_du_projet, "excerpt": CITATION})
    assert r.status_code == 422
    with SessionLocal() as db:
        autre = Source(user_id="u2", source_type=SourceType.pdf, title="Autre", filename="a.pdf", status=SourceStatus.ready)
        db.add(autre)
        db.flush()
        db.add(Chunk(source_id=autre.id, position=0, start=0.0, end=0.0, timestamp="p. 1", text=PASSAGE))
        db.commit()
        autre_id = autre.id
    r = client.post(url(projet, "/items/from-answer"), headers=auth("u1"), json={
        "source_id": autre_id, "excerpt": CITATION, "section": "result", "title": "R"})
    assert r.status_code == 404


def test_supprimer_le_projet_supprime_le_twin(client, projet):
    client.get(url(projet), headers=auth("u1"))
    assert client.delete(f"{API}/projects/{projet}", headers=auth("u1")).status_code == 204
    from app.models.twin import TwinItem
    with SessionLocal() as db:
        assert db.query(TwinItem).count() == 0
