"""
Contenu partagé (phase 2) : Research Twin et sources d'un projet partagé.
Lecteur : consulte. Éditeur : modifie. Propriétaire : tout. Hors projet : 404 partout.
Le LLM est remplacé par une doublure ; les textes et les comptes sont fictifs.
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
PROPRIO = ("u1", "proprio@exemple.test")
EDITEUR = ("u2", "editeur@exemple.test")
LECTEUR = ("u3", "lecteur@exemple.test")
EXTERIEUR = ("u4", "dehors@exemple.test")
PASSAGE = ("Dans cette étude de test, nous utilisons le réseau FictifNet sur le jeu de données JeuTest. "
           "La précision atteint 0,91 sur la partie de validation. Une limite est la petite taille du jeu. ") * 2


def entete(personne: tuple[str, str]) -> dict:
    sub, email = personne
    payload = {"sub": sub, "email": email, "aud": "authenticated", "exp": int(time.time()) + 3600}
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
    r = client.post(f"{API}/projects", headers=entete(PROPRIO), json={
        "title": "Projet partagé", "problem": "Problème fictif", "research_question": "Question fictive ?",
        "objectives": ["Objectif A"], "hypotheses": []})
    assert r.status_code == 201
    return r.json()["id"]


def partager(client, projet_id: str, personne: tuple[str, str], role: str) -> None:
    r = client.post(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO),
                    json={"email": personne[1], "role": role})
    assert r.status_code == 201
    invitations = client.get(f"{API}/me/invitations", headers=entete(personne)).json()
    invitation = next(i for i in invitations if i["project_id"] == projet_id)
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne)).status_code == 200


def source_du_projet(projet_id: str | None, user_id: str = "u1") -> str:
    with SessionLocal() as db:
        s = Source(user_id=user_id, project_id=projet_id, source_type=SourceType.pdf, title="Article partagé",
                   filename="", status=SourceStatus.ready)
        db.add(s)
        db.flush()
        db.add(Chunk(source_id=s.id, position=0, start=0.0, end=0.0, timestamp="p. 3", text=PASSAGE))
        db.commit()
        return s.id


# ---------- Research Twin ----------

def test_lecteur_consulte_le_twin_sans_le_modifier(client, projet):
    partager(client, projet, LECTEUR, "reader")
    r = client.get(f"{API}/projects/{projet}/twin", headers=entete(LECTEUR))
    assert r.status_code == 200 and r.json()["role"] == "reader"
    assert client.get(f"{API}/projects/{projet}/twin/history", headers=entete(LECTEUR)).status_code == 200
    assert client.get(f"{API}/projects/{projet}/twin/suggestions", headers=entete(LECTEUR)).status_code == 200
    assert client.patch(f"{API}/projects/{projet}/twin", headers=entete(LECTEUR),
                        json={"context": "Modifié"}).status_code == 403
    assert client.post(f"{API}/projects/{projet}/twin/items", headers=entete(LECTEUR),
                       json={"section": "method", "title": "Méthode"}).status_code == 403
    assert client.post(f"{API}/projects/{projet}/twin/suggestions/generate",
                       headers=entete(LECTEUR)).status_code == 403


def test_editeur_modifie_le_twin_et_le_proprietaire_le_voit(client, projet):
    partager(client, projet, EDITEUR, "editor")
    r = client.post(f"{API}/projects/{projet}/twin/items", headers=entete(EDITEUR),
                    json={"section": "method", "title": "Méthode du membre"})
    assert r.status_code == 201
    twin = client.get(f"{API}/projects/{projet}/twin", headers=entete(PROPRIO)).json()
    assert twin["role"] == "owner"
    assert "Méthode du membre" in [i["title"] for i in twin["items"]]
    assert client.get(f"{API}/projects/{projet}/twin", headers=entete(EDITEUR)).json()["role"] == "editor"
    historique = client.get(f"{API}/projects/{projet}/twin/history", headers=entete(PROPRIO)).json()
    assert any("Méthode du membre" in h["summary"] for h in historique)


def test_suggestions_lancees_par_un_editeur_sur_les_sources_du_projet(client, projet, monkeypatch):
    partager(client, projet, EDITEUR, "editor")
    source_du_projet(projet, user_id="u1")          # ajoutée par le propriétaire
    monkeypatch.setattr(llm, "chat", lambda messages, schema=None, appels=None, etape=None: {"elements": [{
        "section": "method", "titre": "FictifNet", "description": "Réseau utilisé.",
        "phrase": "nous utilisons le réseau FictifNet sur le jeu de données JeuTest"}]})
    assert client.post(f"{API}/projects/{projet}/twin/suggestions/generate",
                       headers=entete(EDITEUR)).status_code == 202
    suggestions = client.get(f"{API}/projects/{projet}/twin/suggestions", headers=entete(PROPRIO)).json()
    assert [s["title"] for s in suggestions] == ["FictifNet"]


def test_citation_d_une_source_partagee_ajoutee_au_twin(client, projet):
    partager(client, projet, EDITEUR, "editor")
    sid = source_du_projet(projet, user_id="u1")
    r = client.post(f"{API}/projects/{projet}/twin/items/from-answer", headers=entete(EDITEUR), json={
        "source_id": sid, "section": "method", "title": "FictifNet", "description": "",
        "excerpt": "nous utilisons le réseau FictifNet sur le jeu de données JeuTest", "location": "p. 3"})
    assert r.status_code == 201


# ---------- Sources ----------

def test_sources_du_projet_visibles_et_consultables_par_un_lecteur(client, projet):
    partager(client, projet, LECTEUR, "reader")
    sid = source_du_projet(projet, user_id="u1")
    liste = client.get(f"{API}/sources", params={"project_id": projet}, headers=entete(LECTEUR)).json()
    assert [s["id"] for s in liste] == [sid]
    assert sid in [s["id"] for s in client.get(f"{API}/sources", headers=entete(LECTEUR)).json()]
    assert client.get(f"{API}/sources/{sid}", headers=entete(LECTEUR)).status_code == 200
    assert client.get(f"{API}/sources/{sid}/transcript", headers=entete(LECTEUR)).status_code == 200


def test_lecteur_ne_supprime_ni_n_ajoute_de_source(client, projet):
    partager(client, projet, LECTEUR, "reader")
    sid = source_du_projet(projet, user_id="u1")
    assert client.delete(f"{API}/sources/{sid}", headers=entete(LECTEUR)).status_code == 403
    r = client.post(f"{API}/sources/file?filename=note.md&project_id={projet}", headers=entete(LECTEUR),
                    content=b"Texte fictif")
    assert r.status_code == 403


def test_editeur_supprime_une_source_du_projet(client, projet):
    partager(client, projet, EDITEUR, "editor")
    sid = source_du_projet(projet, user_id="u1")
    assert client.delete(f"{API}/sources/{sid}", headers=entete(EDITEUR)).status_code == 204
    assert client.get(f"{API}/sources/{sid}", headers=entete(PROPRIO)).status_code == 404


def test_exterieur_n_a_acces_ni_au_twin_ni_aux_sources(client, projet):
    sid = source_du_projet(projet, user_id="u1")
    assert client.get(f"{API}/projects/{projet}/twin", headers=entete(EXTERIEUR)).status_code == 404
    assert client.get(f"{API}/sources/{sid}", headers=entete(EXTERIEUR)).status_code == 404
    assert client.get(f"{API}/sources/{sid}/transcript", headers=entete(EXTERIEUR)).status_code == 404
    assert client.get(f"{API}/sources", params={"project_id": projet}, headers=entete(EXTERIEUR)).status_code == 404
    assert sid not in [s["id"] for s in client.get(f"{API}/sources", headers=entete(EXTERIEUR)).json()]
    assert client.post(f"{API}/answer", headers=entete(EXTERIEUR),
                       json={"source_id": sid, "question": "Quel réseau ?"}).status_code == 404


def test_source_sans_projet_reste_privee(client):
    sid = source_du_projet(None, user_id="u1")
    assert client.get(f"{API}/sources/{sid}", headers=entete(PROPRIO)).status_code == 200
    assert client.get(f"{API}/sources/{sid}", headers=entete(EDITEUR)).status_code == 404


def test_recherche_sur_les_sources_partagees(client, projet, monkeypatch):
    from app.api.routes import search as recherche
    cherchees = []   # l'index vidéo réel (embeddings) n'est pas chargé ici : on note seulement les sources visées
    monkeypatch.setattr(recherche, "_search_video", lambda db, source, query, top_k: cherchees.append(source.id) or [])
    partager(client, projet, LECTEUR, "reader")
    sid = source_du_projet(projet, user_id="u1")
    intrus = source_du_projet(None, user_id="u1")
    r = client.post(f"{API}/search", headers=entete(LECTEUR), json={"query": "FictifNet", "source_id": intrus})
    assert r.status_code == 200 and r.json() == [] and cherchees == []
    r = client.post(f"{API}/search", headers=entete(LECTEUR), json={"query": "FictifNet", "source_id": sid})
    assert r.status_code == 200 and cherchees == [sid]


def test_retire_du_projet_perd_l_acces_aux_sources(client, projet):
    partager(client, projet, EDITEUR, "editor")
    sid = source_du_projet(projet, user_id="u1")
    assert client.get(f"{API}/sources/{sid}", headers=entete(EDITEUR)).status_code == 200
    membres = client.get(f"{API}/projects/{projet}/members", headers=entete(PROPRIO)).json()
    membre = next(m for m in membres if m["email"] == EDITEUR[1])
    assert client.delete(f"{API}/projects/{projet}/members/{membre['id']}",
                         headers=entete(PROPRIO)).status_code == 204
    assert client.get(f"{API}/sources/{sid}", headers=entete(EDITEUR)).status_code == 404
