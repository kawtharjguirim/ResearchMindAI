"""
Liens entre les sources : passages utiles, liens par proximité de contenu (avec leur justification),
vue complétée par toutes les sources, recalcul quand les sources changent, et approbation groupée.
Les vecteurs, les textes et les scores du reranker sont des données de test fictives.
"""
import os
import time

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import numpy as np  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.knowledge import KnowledgeJob, KnowledgeProposal  # noqa: E402
from app.models.source import Chunk, Source, SourceStatus, SourceType  # noqa: E402
from app.services import knowledge_graph as kg  # noqa: E402
from app.services import liens_sources as ls  # noqa: E402

TEXTE = ("Phrase de test numéro {i} qui décrit un sujet fictif avec assez de mots pour former un passage "
         "utile dans cette source de démonstration, sans aucune référence bibliographique ni table des matières.")


@pytest.fixture(autouse=True)
def fresh_db(monkeypatch):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    # Le reranker préfère la paire de passages de même position : la justification est prévisible.
    monkeypatch.setattr(ls, "_scores_reranker", lambda paires: np.array(
        [1.0 if a.split()[3] == b.split()[3] else 0.1 for a, b in paires]))
    yield


def ajouter_source(user: str, titre: str, axe: int, n: int = 4, type_=SourceType.pdf) -> str:
    """Source fictive dont les passages pointent tous dans la direction `axe` (même sujet = même axe)."""
    rng = np.random.default_rng(len(titre))
    with SessionLocal() as db:
        s = Source(user_id=user, source_type=type_, title=titre, filename="test", status=SourceStatus.ready)
        db.add(s)
        db.flush()
        for i in range(n):
            v = np.zeros(8)
            v[axe] = 1.0
            v += rng.normal(0, 0.05, 8)
            db.add(Chunk(source_id=s.id, position=i, start=0.0, end=0.0, timestamp=f"p. {i + 1}",
                         text=TEXTE.format(i=i), embedding=(v / np.linalg.norm(v)).tolist()))
        db.commit()
        return s.id


def test_passages_utiles():
    assert ls.passage_utile(TEXTE.format(i=1))
    assert not ls.passage_utile("Trop court pour compter.")
    assert not ls.passage_utile("1 Introduction . . . . . . . . . . 3 " + TEXTE.format(i=1))          # table des matières
    assert not ls.passage_utile("- (en) Auteur Fictif, « Titre de test », 2020. " + TEXTE.format(i=1))  # références d'une page web


def test_liens_par_contenu_proche_avec_justification():
    a = ajouter_source("u1", "Cours fictif A", axe=0)
    b = ajouter_source("u1", "Article fictif B", axe=0, type_=SourceType.web)
    ajouter_source("u1", "Autre sujet C", axe=1)
    ajouter_source("u1", "Page anti-robot", axe=0, n=1)          # un seul passage : jamais reliée
    ajouter_source("u2", "Source d'un autre", axe=0)
    with SessionLocal() as db:
        sources, liens = ls.calculer(db, "u1")
    assert len(sources) == 4
    assert len(liens) == 1 and {liens[0]["source_a"], liens[0]["source_b"]} == {a, b}
    lien = liens[0]
    assert lien["score"] >= ls.SEUIL_LIEN and lien["level"] in ("very close", "close", "related")
    assert lien["passage_a"].split()[3] == lien["passage_b"].split()[3]       # la paire choisie par le reranker
    assert lien["location_a"].startswith("p. ")


def test_nombre_de_liens_par_source_limite(monkeypatch):
    monkeypatch.setattr(ls, "MAX_LIENS_PAR_SOURCE", 1)
    for titre in ("Source fictive 1", "Source fictive 2", "Source fictive 3"):
        ajouter_source("u1", titre, axe=0)
    with SessionLocal() as db:
        _, liens = ls.calculer(db, "u1")
    assert len(liens) == 1


def test_vue_completee_par_toutes_les_sources():
    a = ajouter_source("u1", "Cours fictif A", axe=0, type_=SourceType.video)
    b = ajouter_source("u1", "Article fictif B", axe=0)
    vue = {"nodes": [{"id": f"doc:source:{a}", "type": "Document", "label": "Cours fictif A", "document_key": f"source:{a}"},
                     {"id": "Method:fictifnet", "type": "Method", "label": "FictifNet"}],
           "edges": [{"source": f"doc:source:{a}", "target": "Method:fictifnet"}]}
    similaires = [{"source": f"doc:source:{a}", "target": f"doc:source:{b}", "score": 0.95},
                  {"source": f"doc:source:{a}", "target": "doc:source:supprimee", "score": 0.93}]
    with SessionLocal() as db:
        v = ls.completer_vue(vue, ls.sources_pretes(db, "u1"), similaires, a_jour=False)
    ids = {n["id"]: n for n in v["nodes"]}
    assert f"doc:source:{b}" in ids and ids[f"doc:source:{b}"]["source_type"] == "pdf"   # source sans entité affichée
    assert ids[f"doc:source:{a}"]["source_type"] == "video"
    assert len(v["similar"]) == 1 and v["links_stale"] is True                          # lien d'une source supprimée ignoré


def test_recalcul_quand_les_sources_changent(monkeypatch):
    ecrits = []
    monkeypatch.setattr(kg, "pilote", lambda: type("P", (), {"close": lambda self: None})())
    monkeypatch.setattr(kg, "ecrire_liens_sources", lambda driver, owner, docs, liens: ecrits.append((owner, docs, liens)))
    ajouter_source("u1", "Cours fictif A", axe=0)
    ajouter_source("u1", "Article fictif B", axe=0)
    with SessionLocal() as db:
        assert ls.a_recalculer(db, "u1")
        job = KnowledgeJob(user_id="u1", kind="links")
        db.add(job)
        db.commit()
        job_id = job.id
    ls.executer(job_id, "u1")
    with SessionLocal() as db:
        assert db.get(KnowledgeJob, job_id).status == "done"
        assert not ls.a_recalculer(db, "u1")
    owner, docs, liens = ecrits[0]
    assert owner == "u1" and len(docs) == 2 and liens[0]["a"].startswith("source:")
    ajouter_source("u1", "Nouvelle source", axe=1)
    with SessionLocal() as db:
        assert ls.a_recalculer(db, "u1")


# ---------- API ----------

def auth(sub: str) -> dict:
    payload = {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


class FauxPilote:
    def close(self):
        pass


def test_api_vue_et_calcul_des_liens(monkeypatch):
    monkeypatch.setattr(kg, "pilote", lambda: FauxPilote())
    monkeypatch.setattr(kg, "vue_utilisateur", lambda driver, owner, limite: {"nodes": [], "edges": []})
    monkeypatch.setattr(kg, "liens_sources", lambda driver, owner: [])
    monkeypatch.setattr(kg, "ecrire_liens_sources", lambda *a: None)
    ajouter_source("u1", "Cours fictif A", axe=0)
    client = TestClient(app)
    v = client.get("/api/v1/knowledge-graph/view", headers=auth("u1")).json()
    assert len(v["nodes"]) == 1 and v["links_stale"] is True
    r = client.post("/api/v1/knowledge-graph/links", headers=auth("u1"))
    assert r.status_code == 202
    assert client.get(f"/api/v1/knowledge/jobs/{r.json()['id']}", headers=auth("u1")).json()["status"] == "done"
    assert client.get("/api/v1/knowledge-graph/view", headers=auth("u1")).json()["links_stale"] is False


def proposition(user: str, nom: str, verification: str) -> KnowledgeProposal:
    return KnowledgeProposal(user_id=user, document_key="corpus:2100.00001", document_title="arXiv:2100.00001",
                             entity_type="Method", name=nom, normalized_name=nom.lower(), excerpt=f"Phrase de test sur {nom}.",
                             location="p. 1", verification_status=verification)


def test_api_approuver_toutes_les_propositions_verifiees(monkeypatch):
    ecrites = []
    monkeypatch.setattr(kg, "pilote", lambda: FauxPilote())
    monkeypatch.setattr(kg, "ajouter_proposition", lambda driver, donnees, owner: ecrites.append(donnees["name"]))
    with SessionLocal() as db:
        db.add_all([proposition("u1", "FictifA", "VERIFIED"), proposition("u1", "FictifB", "VERIFIED"),
                    proposition("u1", "FictifC", "NEEDS_REVIEW"), proposition("u2", "FictifD", "VERIFIED")])
        db.commit()
    r = TestClient(app).post("/api/v1/knowledge/proposals/approve-verified", headers=auth("u1"))
    assert r.json() == {"approved": 2} and sorted(ecrites) == ["FictifA", "FictifB"]
    with SessionLocal() as db:
        statuts = {p.name: p.status for p in db.query(KnowledgeProposal).all()}
    assert statuts == {"FictifA": "approved", "FictifB": "approved", "FictifC": "pending", "FictifD": "pending"}


def test_api_approbation_groupee_interrompue_par_neo4j(monkeypatch):
    def ecrire(driver, donnees, owner):
        if donnees["name"] == "FictifB":
            raise ConnectionError("refused")
    monkeypatch.setattr(kg, "pilote", lambda: FauxPilote())
    monkeypatch.setattr(kg, "ajouter_proposition", ecrire)
    with SessionLocal() as db:
        db.add_all([proposition("u1", "FictifA", "VERIFIED"), proposition("u1", "FictifB", "VERIFIED")])
        db.commit()
    r = TestClient(app).post("/api/v1/knowledge/proposals/approve-verified", headers=auth("u1"))
    assert r.status_code == 503 and "after 1 approvals" in r.json()["detail"]
    with SessionLocal() as db:
        assert {p.name: p.status for p in db.query(KnowledgeProposal).all()} == {"FictifA": "approved", "FictifB": "pending"}
