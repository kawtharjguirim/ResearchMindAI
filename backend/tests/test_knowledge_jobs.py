"""
Tâches d'extraction : une tâche arrêtée par un redémarrage ne reste pas « running », et une relance
de l'extraction du corpus passe aux articles pas encore lus jusqu'au bout.
Les articles et les passages sont fictifs ; le LLM n'est pas appelé (extraction remplacée).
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
from app.models.knowledge import ExtractedDocument, KnowledgeJob  # noqa: E402
from app.services import extraction, knowledge_jobs  # noqa: E402

BILAN = {"passages_lus": 1, "proposees": 1, "a_relire": 0, "rejetees": 0, "doublons": 0}


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def corpus(tmp_path, monkeypatch):
    """Trois articles fictifs (PDF vides : leur lecture est remplacée)."""
    (tmp_path / "cs.XX").mkdir()
    for i in ("2100.00001", "2100.00002", "2100.00003"):
        (tmp_path / "cs.XX" / f"{i}.pdf").write_bytes(b"%PDF-1.4 test")
    monkeypatch.setattr(knowledge_jobs, "PDF_CORPUS", tmp_path)
    monkeypatch.setattr(knowledge_jobs, "passages_corpus", lambda i: [{"text": f"Passage de test {i}.", "location": "p. 1"}])
    return ["2100.00001", "2100.00002", "2100.00003"]


def auth(sub: str) -> dict:
    payload = {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


def test_taches_interrompues_marquees_en_echec_au_demarrage():
    with SessionLocal() as db:
        db.add_all([KnowledgeJob(user_id="u1", kind="corpus", status="running", progress=2, total=5),
                    KnowledgeJob(user_id="u1", kind="twin", status="queued"),
                    KnowledgeJob(user_id="u1", kind="source", status="done", message="Fini.")])
        db.commit()
    assert knowledge_jobs.interrompre_taches_en_cours() == 2
    with SessionLocal() as db:
        par_type = {j.kind: j for j in db.query(KnowledgeJob).all()}
    assert par_type["corpus"].status == "failed" and "(2/5)" in par_type["corpus"].message
    assert "already read are skipped" in par_type["corpus"].message
    assert par_type["twin"].status == "failed" and par_type["source"].message == "Fini."   # tâche finie : intacte


def test_relance_saute_les_articles_lus(corpus, monkeypatch):
    lus = []
    monkeypatch.setattr(extraction, "extraire_document", lambda db, u, cle, titre, passages: lus.append(cle) or dict(BILAN))
    with SessionLocal() as db:
        job = KnowledgeJob(user_id="u1", kind="corpus", status="queued")
        db.add(job)
        db.commit()
        job_id = job.id
    knowledge_jobs.executer_corpus(job_id, "u1", corpus[:2])
    with SessionLocal() as db:
        assert knowledge_jobs.articles_lus(db, "u1") == {"2100.00001", "2100.00002"}
        assert knowledge_jobs.articles_lus(db, "u2") == set()                  # propre à chaque utilisateur
        assert knowledge_jobs.ids_corpus(5, knowledge_jobs.articles_lus(db, "u1")) == ["2100.00003"]


def test_article_interrompu_n_est_pas_marque_lu(corpus, monkeypatch):
    def extraire(db, u, cle, titre, passages):
        if cle.endswith("00002"):
            raise RuntimeError("panne pendant l'article")
        return dict(BILAN)
    monkeypatch.setattr(extraction, "extraire_document", extraire)
    with SessionLocal() as db:
        job = KnowledgeJob(user_id="u1", kind="corpus", status="queued")
        db.add(job)
        db.commit()
        job_id = job.id
    knowledge_jobs.executer_corpus(job_id, "u1", corpus)
    with SessionLocal() as db:
        assert db.get(KnowledgeJob, job_id).status == "failed"
        assert knowledge_jobs.articles_lus(db, "u1") == {"2100.00001"}        # 00002 sera relu


def test_api_corpus_entierement_lu(corpus):
    with SessionLocal() as db:
        db.add_all([ExtractedDocument(user_id="u1", document_key=f"corpus:{i}") for i in corpus])
        db.commit()
    r = TestClient(app).post("/api/v1/knowledge/extract/corpus?limit=2", headers=auth("u1"))
    assert r.status_code == 409 and "already read" in r.json()["detail"]
