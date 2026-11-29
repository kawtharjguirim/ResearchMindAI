"""
Graphe par projet (phase 3) : portée des données, accès selon le rôle, et migration des graphes existants.
Neo4j est remplacé par une doublure ; on vérifie quelle portée est utilisée et qui y a accès.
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
from app.models.knowledge import KnowledgeJob, KnowledgeProposal  # noqa: E402
from app.models.source import Source, SourceStatus, SourceType  # noqa: E402
from app.services import knowledge_graph as kg  # noqa: E402
from app.services import knowledge_jobs, liens_sources, migration_portee, portee  # noqa: E402

API = "/api/v1"
PROPRIO = ("u1", "proprio@exemple.test")
EDITEUR = ("u2", "editeur@exemple.test")
LECTEUR = ("u3", "lecteur@exemple.test")
EXTERIEUR = ("u4", "dehors@exemple.test")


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
        "objectives": [], "hypotheses": []})
    assert r.status_code == 201
    return r.json()["id"]


class Pilote:
    """Connexion Neo4j factice : les fonctions du graphe sont remplacées, seule la fermeture reste à appeler."""
    def close(self):
        pass


@pytest.fixture
def neo4j_faux(monkeypatch):
    monkeypatch.setattr(kg, "pilote", lambda: Pilote())


def partager(client, projet_id: str, personne: tuple[str, str], role: str) -> None:
    r = client.post(f"{API}/projects/{projet_id}/members", headers=entete(PROPRIO),
                    json={"email": personne[1], "role": role})
    assert r.status_code == 201
    invitations = client.get(f"{API}/me/invitations", headers=entete(personne)).json()
    invitation = next(i for i in invitations if i["project_id"] == projet_id)
    assert client.post(f"{API}/me/invitations/{invitation['id']}/accept", headers=entete(personne)).status_code == 200


def source_du_projet(projet_id: str | None, user_id: str = "u1") -> str:
    with SessionLocal() as db:
        s = Source(user_id=user_id, project_id=projet_id, source_type=SourceType.pdf, title="Article",
                   filename="", status=SourceStatus.ready)
        db.add(s)
        db.commit()
        return s.id


def proposition(portee_: str, document_key: str, nom: str) -> str:
    with SessionLocal() as db:
        p = KnowledgeProposal(user_id=portee_, document_key=document_key, document_title="Article",
                              entity_type="Method", name=nom, normalized_name=nom.lower(), excerpt="Phrase fictive.",
                              location="p. 3", verification_status="VERIFIED", status="pending")
        db.add(p)
        db.commit()
        return p.id


# ---------- Portée ----------

def test_helpers_de_portee():
    assert portee.projet_de(portee.de_projet("abc")) == "abc"
    assert portee.projet_de("u1") is None


def test_graphe_personnel_et_graphe_de_projet_sont_separes(client, projet):
    partager(client, projet, EDITEUR, "editor")
    personnelle = source_du_projet(None, "u1")
    du_projet = source_du_projet(projet, "u2")
    with SessionLocal() as db:
        assert [s.id for s in liens_sources.sources_pretes(db, "u1")] == [personnelle]
        assert [s.id for s in liens_sources.sources_pretes(db, portee.de_projet(projet))] == [du_projet]


# ---------- Accès au graphe ----------

def test_lecteur_voit_le_graphe_du_projet(client, projet, neo4j_faux, monkeypatch):
    partager(client, projet, LECTEUR, "reader")
    lus = []
    monkeypatch.setattr(kg, "vue_utilisateur", lambda driver, owner, limite: lus.append(owner) or {"nodes": [], "edges": []})
    monkeypatch.setattr(kg, "liens_sources", lambda driver, owner: [])
    assert client.get(f"{API}/knowledge-graph/view", params={"project": projet},
                      headers=entete(LECTEUR)).status_code == 200
    assert lus[-1] == portee.de_projet(projet)
    assert client.get(f"{API}/knowledge-graph/view", headers=entete(LECTEUR)).status_code == 200
    assert lus[-1] == "u3"                       # sans projet : son graphe personnel
    assert client.get(f"{API}/knowledge-graph/view", params={"project": projet},
                      headers=entete(EXTERIEUR)).status_code == 404


def test_critic_et_historique_lisent_le_graphe_du_projet(client, projet, neo4j_faux, monkeypatch):
    partager(client, projet, LECTEUR, "reader")
    lus = []
    monkeypatch.setattr(kg, "vue_utilisateur", lambda driver, owner, limite: lus.append(owner) or {"nodes": [], "edges": []})
    assert client.get(f"{API}/knowledge-graph/critic", params={"project": projet},
                      headers=entete(LECTEUR)).status_code == 200
    assert lus == [portee.de_projet(projet)]
    assert client.get(f"{API}/knowledge-graph/critic/history", params={"project": projet},
                      headers=entete(LECTEUR)).status_code == 200
    assert client.get(f"{API}/knowledge-graph/critic", params={"project": projet},
                      headers=entete(EXTERIEUR)).status_code == 404


def test_liens_du_projet_reserves_a_l_editeur(client, projet, monkeypatch):
    partager(client, projet, LECTEUR, "reader")
    partager(client, projet, EDITEUR, "editor")
    monkeypatch.setattr(liens_sources, "executer", lambda job_id, portee_: None)
    assert client.post(f"{API}/knowledge-graph/links", params={"project": projet},
                       headers=entete(LECTEUR)).status_code == 403
    r = client.post(f"{API}/knowledge-graph/links", params={"project": projet}, headers=entete(EDITEUR))
    assert r.status_code == 202
    with SessionLocal() as db:
        tache = db.get(KnowledgeJob, r.json()["id"])
        assert tache.user_id == portee.de_projet(projet) and tache.kind == "links"


# ---------- Extraction et validation ----------

def test_seul_un_editeur_extrait_une_source_dans_le_graphe_du_projet(client, projet, monkeypatch):
    partager(client, projet, LECTEUR, "reader")
    partager(client, projet, EDITEUR, "editor")
    sid = source_du_projet(projet, "u1")
    lances = []
    monkeypatch.setattr(knowledge_jobs, "executer_source", lambda job_id, portee_, source_id: lances.append((portee_, source_id)))
    assert client.post(f"{API}/knowledge/extract/source/{sid}", headers=entete(LECTEUR)).status_code == 403
    assert client.post(f"{API}/knowledge/extract/source/{sid}", headers=entete(EXTERIEUR)).status_code == 404
    assert client.post(f"{API}/knowledge/extract/source/{sid}", headers=entete(EDITEUR)).status_code == 202
    assert lances == [(portee.de_projet(projet), sid)]


def test_propositions_du_projet_visibles_par_les_membres_seulement(client, projet):
    partager(client, projet, LECTEUR, "reader")
    sid = source_du_projet(projet, "u1")
    proposition(portee.de_projet(projet), f"source:{sid}", "Méthode partagée")
    liste = client.get(f"{API}/knowledge/proposals", params={"project": projet}, headers=entete(LECTEUR)).json()
    assert [p["name"] for p in liste] == ["Méthode partagée"]
    # Le graphe personnel de chacun ne contient pas les propositions du projet.
    assert client.get(f"{API}/knowledge/proposals", headers=entete(PROPRIO)).json() == []
    assert client.get(f"{API}/knowledge/proposals", params={"project": projet},
                      headers=entete(EXTERIEUR)).status_code == 404


def test_validation_d_un_editeur_ecrit_sous_la_portee_du_projet(client, projet, monkeypatch):
    partager(client, projet, LECTEUR, "reader")
    partager(client, projet, EDITEUR, "editor")
    sid = source_du_projet(projet, "u1")
    pid = proposition(portee.de_projet(projet), f"source:{sid}", "Méthode partagée")
    ecrits = []
    monkeypatch.setattr(kg, "pilote", lambda: Pilote())
    monkeypatch.setattr(kg, "ajouter_proposition", lambda driver, donnees, owner: ecrits.append(owner))
    assert client.post(f"{API}/knowledge/proposals/{pid}/approve", headers=entete(LECTEUR)).status_code == 403
    assert client.post(f"{API}/knowledge/proposals/{pid}/approve", headers=entete(EXTERIEUR)).status_code == 404
    r = client.post(f"{API}/knowledge/proposals/{pid}/approve", headers=entete(EDITEUR))
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert ecrits == [portee.de_projet(projet)]


def test_proposition_personnelle_reste_a_son_auteur(client, projet):
    partager(client, projet, EDITEUR, "editor")
    pid = proposition("u1", "corpus:2100.00001", "Méthode personnelle")
    assert client.post(f"{API}/knowledge/proposals/{pid}/approve", headers=entete(EDITEUR)).status_code == 404
    assert client.post(f"{API}/knowledge/proposals/{pid}/reject", headers=entete(EDITEUR)).status_code == 404


def test_taches_du_projet_suivies_par_les_membres(client, projet):
    partager(client, projet, LECTEUR, "reader")
    with SessionLocal() as db:
        tache = KnowledgeJob(user_id=portee.de_projet(projet), kind="links")
        personnelle = KnowledgeJob(user_id="u1", kind="corpus")
        db.add_all([tache, personnelle])
        db.commit()
        tache_id, personnelle_id = tache.id, personnelle.id
    assert client.get(f"{API}/knowledge/jobs/{tache_id}", headers=entete(LECTEUR)).status_code == 200
    assert client.get(f"{API}/knowledge/jobs/{tache_id}", headers=entete(EXTERIEUR)).status_code == 404
    assert client.get(f"{API}/knowledge/jobs/{personnelle_id}", headers=entete(LECTEUR)).status_code == 404


# ---------- Migration ----------

class FauxResultat:
    def __init__(self, n: int):
        self.n = n

    def single(self):
        return {"n": self.n}

    def consume(self):
        return None


class FauxSession:
    def __init__(self, appels: list):
        self.appels = appels

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def run(self, cypher: str, parametres=None):
        self.appels.append((cypher, parametres))
        return FauxResultat(2 if " AS n" in cypher else 0)


class FauxDriver:
    def __init__(self):
        self.appels = []

    def session(self):
        return FauxSession(self.appels)


def test_migration_simule_puis_applique(client, projet):
    sid = source_du_projet(projet, "u1")
    proposition("u1", f"source:{sid}", "Méthode migrée")
    proposition("u2", f"source:{sid}", "Méthode migrée")        # même entité, autre auteur : une seule garde
    driver = FauxDriver()
    with SessionLocal() as db:
        bilan = migration_portee.migrer(db, driver, appliquer=False)
        assert bilan == [{"projet": projet, "titre": "Projet partagé", "sources": 1,
                          "relations": 8, "liens": 2, "propositions": 2}]
        assert not any("DELETE" in c or "SET s.owner" in c for c, _ in driver.appels)
        assert db.query(KnowledgeProposal).filter(KnowledgeProposal.user_id == portee.de_projet(projet)).count() == 0

        migration_portee.migrer(db, driver, appliquer=True)
        restantes = db.query(KnowledgeProposal).all()
        assert [p.user_id for p in restantes] == [portee.de_projet(projet)]
        assert any("SET s.owner" in c for c, _ in driver.appels)
        assert any("NOT (x.owner STARTS WITH 'projet:')" in c for c, _ in driver.appels)


def test_migration_idempotente(client, projet):
    sid = source_du_projet(projet, "u1")
    proposition("u1", f"source:{sid}", "Méthode migrée")
    with SessionLocal() as db:
        migration_portee.migrer(db, FauxDriver(), appliquer=True)
        bilan = migration_portee.migrer(db, FauxDriver(), appliquer=False)
        assert bilan[0]["propositions"] == 0
