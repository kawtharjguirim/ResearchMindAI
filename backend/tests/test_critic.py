"""
Critic Agent : détection des doublons, conflits de type, résultats divergents et preuves faibles,
puis décisions de l'utilisateur (fusion, suppression, signalement écarté) et alias à l'approbation.
Le graphe, les noms et les phrases sont des données de test fictives ; Neo4j est remplacé par des doublures.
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
from app.models.knowledge import CriticDecision, EntityAlias, KnowledgeProposal  # noqa: E402
from app.services import critic  # noqa: E402
from app.services import extraction  # noqa: E402
from app.services import knowledge_graph as kg  # noqa: E402

DOCS = {"doc:P1": "arXiv:2100.00001", "doc:P2": "arXiv:2100.00002", "doc:P3": "arXiv:2100.00003", "doc:S1": "Notes de test"}
# (document, type, nom, vérification)
RELATIONS = [
    ("doc:P1", "Method", "ResNet50", "VERIFIED"), ("doc:P2", "Method", "ResNet 50", "VERIFIED"),
    ("doc:P3", "Method", "ResNet-101", "VERIFIED"),
    ("doc:P1", "Method", "CNN", "VERIFIED"), ("doc:P3", "Method", "Convolutional Neural Network", "VERIFIED"),
    ("doc:P2", "Concept", "Transformer", "VERIFIED"), ("doc:S1", "Method", "Transformers", "NEEDS_REVIEW"),
    ("doc:P1", "Method", "FictifNet", "VERIFIED"), ("doc:P2", "Method", "FictifNet", "VERIFIED"),
    ("doc:P1", "Dataset", "JeuTest", "VERIFIED"), ("doc:P2", "Dataset", "JeuTest", "VERIFIED"),
    ("doc:P1", "Result", "Accuracy 0,91", "VERIFIED"), ("doc:P2", "Result", "Accuracy 85 %", "VERIFIED"),
]


def nid(type_: str, nom: str) -> str:
    return f"{type_}:{extraction.normaliser(nom)}"


def vue() -> dict:
    nodes = [{"id": d, "type": "Document", "label": t, "document_key": f"corpus:{t}"} for d, t in DOCS.items()]
    vus = set()
    edges = []
    for d, ty, nom, verif in RELATIONS:
        if nid(ty, nom) not in vus:
            vus.add(nid(ty, nom))
            nodes.append({"id": nid(ty, nom), "type": ty, "label": nom})
        edges.append({"source": d, "target": nid(ty, nom), "relation": "USES", "phrase": f"Phrase de test sur {nom}.",
                      "location": "p. 2", "document_key": f"corpus:{DOCS[d]}", "date": "", "verification": verif})
    return {"nodes": nodes, "edges": edges}


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


# ---------- Détection ----------

@pytest.mark.parametrize("a, b", [("ResNet50", "ResNet 50"), ("Transformer", "Transformers"),
                                  ("CNN", "Convolutional Neural Network"), ("Fictional Encoder", "Fictionnal Encoder")])
def test_noms_qui_designent_la_meme_chose(a, b):
    assert critic.raison_doublon(a, b) is not None


@pytest.mark.parametrize("a, b", [("ResNet-50", "ResNet-101"), ("BERT base", "BERT large"), ("CNN", "Recurrent Network")])
def test_noms_differents_non_signales(a, b):
    assert critic.raison_doublon(a, b) is None


def test_mesure_et_valeur_d_un_resultat():
    assert critic.mesure_et_valeur("Accuracy 0,91") == ("accuracy", 0.91)
    assert critic.mesure_et_valeur("F1 score of 85 %") == ("f score", 0.85)    # le 1 de F1 n'est pas la valeur
    assert critic.mesure_et_valeur("Sans nombre") is None


def test_analyse_trouve_chaque_type_de_probleme():
    r = critic.analyser(vue(), set())
    assert r["counts"] == {"contradiction": 1, "duplicate": 2, "type_conflict": 1, "weak_evidence": 1}
    titres = " ".join(p["title"] for p in r["issues"])
    assert "ResNet-101" not in titres                                    # versions différentes
    acronyme = next(p for p in r["issues"] if "CNN" in p["title"])
    assert acronyme["suggested_keep"] == nid("Method", "Convolutional Neural Network")
    contradiction = r["issues"][0]
    assert contradiction["kind"] == "contradiction" and contradiction["actions"] == ["dismiss"]
    assert "different settings" in contradiction["explanation"]
    assert all(l["evidences"] for p in r["issues"] for l in p["links"])  # chaque signalement montre ses phrases


def test_probleme_decide_n_est_plus_signale():
    cle = next(p["key"] for p in critic.analyser(vue(), set())["issues"] if p["kind"] == "type_conflict")
    r = critic.analyser(vue(), {cle})
    assert r["counts"]["type_conflict"] == 0 and "1 already decided" in r["steps"][-1]


# ---------- Décisions ----------

def cle(kind: str, mot: str = "") -> str:
    return next(p["key"] for p in critic.analyser(vue(), set())["issues"] if p["kind"] == kind and mot in p["title"])


def test_fusion_cree_un_alias_et_enregistre_la_decision(monkeypatch):
    appels = []
    monkeypatch.setattr(kg, "fusionner_entites", lambda driver, owner, garder, retirer: appels.append((owner, garder, retirer)) or 2)
    with SessionLocal() as db:
        r = critic.appliquer(db, None, "u1", vue(), cle("duplicate", "ResNet"), "merge", nid("Method", "ResNet50"))
        assert appels == [("u1", ("Method", "resnet50"), ("Method", "resnet 50"))]
        assert r["decision"] == "merged" and "2 relations moved" in r["summary"]
        alias = db.query(EntityAlias).one()
        assert (alias.alias_normalized, alias.canonical_normalized, alias.canonical_name) == ("resnet 50", "resnet50", "ResNet50")
        assert db.query(CriticDecision).one().decision == "merged"


def test_decisions_impossibles_refusees(monkeypatch):
    monkeypatch.setattr(kg, "fusionner_entites", lambda *a: pytest.fail("Neo4j ne doit pas être modifié"))
    with SessionLocal() as db:
        with pytest.raises(ValueError):
            critic.appliquer(db, None, "u1", vue(), cle("duplicate", "ResNet"), "merge", nid("Method", "FictifNet"))
        with pytest.raises(ValueError):                                     # une contradiction se relit, ne se fusionne pas
            critic.appliquer(db, None, "u1", vue(), cle("contradiction"), "merge", None)
        with pytest.raises(LookupError):
            critic.appliquer(db, None, "u1", vue(), "duplicate:inventé", "dismiss", None)


def test_suppression_d_une_relation_faible(monkeypatch):
    appels = []
    monkeypatch.setattr(kg, "supprimer_relation", lambda driver, *args: appels.append(args))
    with SessionLocal() as db:
        r = critic.appliquer(db, None, "u1", vue(), cle("weak_evidence"), "remove", None)
    assert appels == [("u1", "S1", "Method", "transformers", "p. 2")]
    assert r["decision"] == "removed"


def test_fusion_neo4j_dans_une_transaction():
    requetes = []

    class Resultat:
        def __init__(self, n):
            self.n = n

        def single(self):
            return {"n": self.n}

        def consume(self):
            pass

    class Tx:
        def run(self, cypher, p):
            requetes.append((cypher, p))
            return Resultat(1)

    class Session:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def execute_write(self, travail):
            return travail(Tx())

    class Pilote:
        def session(self):
            return Session()

    kg.fusionner_entites(Pilote(), "u1", ("Concept", "transformer"), ("Method", "transformers"))
    assert "MERGE (d)-[n:MENTIONS" in requetes[1][0]                     # relation adaptée à l'entité gardée
    assert "DETACH DELETE o" in requetes[2][0]
    assert all(p["owner"] == "u1" for _, p in requetes)


# ---------- API ----------

def auth(sub: str) -> dict:
    payload = {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


class FauxPilote:
    def close(self):
        pass


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(kg, "pilote", lambda: FauxPilote())
    monkeypatch.setattr(kg, "vue_utilisateur", lambda driver, owner, limite: vue())
    return TestClient(app)


def test_api_signaler_ecarter_et_historique(client):
    r = client.get("/api/v1/knowledge-graph/critic", headers=auth("u1"))
    assert r.status_code == 200 and r.json()["total"] == 5
    probleme = r.json()["issues"][0]
    r = client.post("/api/v1/knowledge-graph/critic/decide", headers=auth("u1"), json={"key": probleme["key"], "action": "dismiss"})
    assert r.status_code == 200 and r.json()["decision"] == "dismissed"
    assert client.get("/api/v1/knowledge-graph/critic", headers=auth("u1")).json()["total"] == 4
    assert client.get("/api/v1/knowledge-graph/critic", headers=auth("u2")).json()["total"] == 5   # décision propre à u1
    assert [d["decision"] for d in client.get("/api/v1/knowledge-graph/critic/history", headers=auth("u1")).json()] == ["dismissed"]


def test_api_fusion_sans_neo4j_n_enregistre_rien(client, monkeypatch):
    def panne(*a):
        raise ConnectionError("refused")
    monkeypatch.setattr(kg, "fusionner_entites", panne)
    r = client.post("/api/v1/knowledge-graph/critic/decide", headers=auth("u1"),
                    json={"key": cle("duplicate", "ResNet"), "action": "merge", "keep": nid("Method", "ResNet50")})
    assert r.status_code == 503
    with SessionLocal() as db:
        assert db.query(CriticDecision).count() == 0 and db.query(EntityAlias).count() == 0


def test_approbation_d_un_nom_fusionne_va_sur_l_entite_gardee(client, monkeypatch):
    ecrits = []
    monkeypatch.setattr(kg, "ajouter_proposition", lambda driver, donnees, owner: ecrits.append(donnees))
    with SessionLocal() as db:
        db.add(EntityAlias(user_id="u1", entity_type="Method", alias_normalized="resnet 50", canonical_type="Method",
                           canonical_normalized="resnet50", canonical_name="ResNet50"))
        p = KnowledgeProposal(user_id="u1", document_key="corpus:2100.00009", document_title="arXiv:2100.00009",
                              entity_type="Method", name="ResNet 50", normalized_name="resnet 50",
                              excerpt="Phrase de test sur ResNet 50.", location="p. 4", verification_status="VERIFIED")
        db.add(p)
        db.commit()
        pid = p.id
    assert client.post(f"/api/v1/knowledge/proposals/{pid}/approve", headers=auth("u1")).status_code == 200
    assert (ecrits[0]["normalized_name"], ecrits[0]["name"]) == ("resnet50", "ResNet50")
