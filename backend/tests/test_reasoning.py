"""
Reasoning Agent : compréhension de la question, analyses du graphe validé, traçabilité et API.
Le graphe et les phrases sont des données de test fictives ; le LLM est remplacé par une doublure.
"""
import os
import time

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_researchmind.db")
os.environ.setdefault("SUPABASE_JWT_SECRET", "test-secret-with-enough-length-for-hs256!")

import jwt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.services import knowledge_graph as kg  # noqa: E402
from app.services import reasoning  # noqa: E402
from app.services.video import llm  # noqa: E402

# Graphe fictif : P1 et P2 partagent FictifNet ; P2 et S1 partagent JeuAutre ; P3 est isolé.
DOCS = {"doc:P1": ("arXiv:2100.00001", "corpus:2100.00001"), "doc:P2": ("arXiv:2100.00002", "corpus:2100.00002"),
        "doc:S1": ("Notes de test", "source:aaaa"), "doc:P3": ("arXiv:2100.00003", "corpus:2100.00003")}
ENTITES = {"Method:fictifnet": ("Method", "FictifNet"), "Dataset:jeutest": ("Dataset", "JeuTest"),
           "Result:precision": ("Result", "Précision 0,91"), "Dataset:jeuautre": ("Dataset", "JeuAutre"),
           "Method:modeleb": ("Method", "ModeleB"), "Method:modelec": ("Method", "ModeleC"),
           "Concept:isole": ("Concept", "ConceptIsole")}
RELATIONS = [("doc:P1", "Method:fictifnet"), ("doc:P1", "Dataset:jeutest"), ("doc:P1", "Result:precision"),
             ("doc:P2", "Method:fictifnet"), ("doc:P2", "Dataset:jeuautre"),
             ("doc:S1", "Method:modeleb"), ("doc:S1", "Dataset:jeuautre"),
             ("doc:P3", "Method:modelec"), ("doc:P3", "Concept:isole")]


def vue(relations=RELATIONS) -> dict:
    nodes = [{"id": i, "type": "Document", "label": t, "document_key": k} for i, (t, k) in DOCS.items()]
    nodes += [{"id": i, "type": ty, "label": nom} for i, (ty, nom) in ENTITES.items()]
    edges = [{"source": d, "target": e, "relation": "EVALUATES" if e.startswith("Result") else "USES",
              "phrase": f"Phrase de test : {DOCS[d][0]} cite {ENTITES[e][1]}.", "location": "p. 2",
              "document_key": DOCS[d][1], "date": ""} for d, e in relations]
    return {"nodes": nodes, "edges": edges}


def poser(question: str, **kw) -> dict:
    return reasoning.raisonner(vue(), question, utiliser_llm=False, **kw)


# ---------- Compréhension ----------

def test_noms_du_graphe_reconnus_dans_la_question():
    g = reasoning.Graphe(vue())
    assert reasoning.detecter_noeuds(g, "Which methods are used with JeuTest?") == ["Dataset:jeutest"]
    assert reasoning.detecter_noeuds(g, "Papers similar to 2100.00002 ?") == ["doc:P2"]     # identifiant arXiv seul
    assert reasoning.detecter_noeuds(g, "Où sont utilisés les FictifNets ?") == ["Method:fictifnet"]  # pluriel
    assert reasoning.detecter_noeuds(g, "Lien entre JeuTest et ModeleB ?") == ["Dataset:jeutest", "Method:modeleb"]


def test_chaque_resultat_porte_ses_phrases_sources():
    r = poser("Which methods are used with JeuAutre?")
    assert r["status"] == "answered" and r["understood_by"] == "rules" and r["intent"] == "related"
    assert r["target_type"] == "Method"
    assert {i["label"] for i in r["items"]} == {"FictifNet", "ModeleB"}
    for item in r["items"]:
        assert item["links"] and all(l["evidences"][0]["phrase"].startswith("Phrase de test") for l in item["links"])
    assert "does not prove" in r["answer"]                          # co-présence n'est pas combinaison
    assert "Verification" in r["steps"][-1]


def test_documents_communs_et_chaine_de_relations():
    r = poser("How is FictifNet related to JeuTest?")
    assert r["intent"] == "connection" and "appear together in 1 document" in r["answer"]
    r = poser("Lien entre JeuTest et ModeleB ?")
    assert r["status"] == "answered"
    assert r["items"][0]["node_ids"] == ["Dataset:jeutest", "doc:P1", "Method:fictifnet", "doc:P2",
                                         "Dataset:jeuautre", "doc:S1", "Method:modeleb"]
    assert len(r["items"][0]["links"]) == 6 and "chain of 6" in r["answer"]
    r = poser("Is JeuTest connected to ConceptIsole?")
    assert r["status"] == "no_result" and r["items"] == []          # aucune invention quand rien ne relie


def test_documents_similaires_et_entites_frequentes():
    r = poser("Which papers are similar to arXiv:2100.00002?")
    # Une entité partagée chacun : la plus forte proportion (1 sur 3, contre 1 sur 4) passe en premier.
    assert r["intent"] == "similar" and [i["label"] for i in r["items"]] == ["Notes de test", "arXiv:2100.00001"]
    r = poser("What are the most frequent datasets?")
    assert r["intent"] == "top" and r["items"][0]["label"] == "JeuAutre" and r["items"][0]["count"] == 2


def test_pistes_presentees_comme_a_verifier():
    r = poser("Which methods were never used with JeuTest?")
    assert r["intent"] == "gaps" and {i["label"] for i in r["items"]} == {"ModeleB", "ModeleC"}
    assert "not confirmed research gaps" in r["answer"]


def test_apercu_d_une_entite_et_d_un_document():
    r = poser("Tell me about FictifNet")
    assert r["intent"] == "overview" and r["items"][0]["count"] == 1 and len(r["items"]) == 2
    r = poser("Which datasets does arXiv:2100.00002 use?")
    assert [i["label"] for i in r["items"]] == ["JeuAutre"]
    r = poser("Which papers use FictifNet?")
    assert {i["label"] for i in r["items"]} == {"arXiv:2100.00001", "arXiv:2100.00002"}


def test_analyse_choisie_dans_l_interface():
    r = reasoning.raisonner(vue(), intent="connection", entities=["Method:fictifnet", "Dataset:jeuautre"])
    assert r["understood_by"] == "form" and r["status"] == "answered"
    r = reasoning.raisonner(vue(), intent="connection", entities=["Method:inconnue", "Dataset:jeuautre"])
    assert r["status"] == "not_understood"


def test_graphe_vide_et_relation_sans_phrase():
    assert reasoning.raisonner({"nodes": [], "edges": []}, "Tell me about FictifNet")["status"] == "empty_graph"
    v = vue()
    v["edges"][0]["phrase"] = ""                                    # sans phrase, la relation ne prouve rien
    g = reasoning.Graphe(v)
    assert ("doc:P1", "Method:fictifnet") not in g.preuves


# ---------- Modèle de langue ----------

def faux_llm(reponse=None, erreur=None):
    def chat(messages, schema=None, appels=None, etape=None, timeout=None):
        if erreur:
            raise erreur
        return reponse
    return chat


def test_llm_utilise_quand_les_regles_echouent(monkeypatch):
    monkeypatch.setattr(llm, "chat", faux_llm({"intent": "overview", "entities": ["fictifnet"], "entity_type": ""}))
    r = reasoning.raisonner(vue(), "Parle-moi du réseau fictif")      # aucun nom ni mot-clé reconnu
    assert r["understood_by"] == "llm" and r["entities"][0]["id"] == "Method:fictifnet"


def test_nom_invente_par_le_llm_ou_llm_absent(monkeypatch):
    monkeypatch.setattr(llm, "chat", faux_llm({"intent": "overview", "entities": ["NetInventé"], "entity_type": ""}))
    r = reasoning.raisonner(vue(), "Parle-moi du réseau imaginaire")
    assert r["status"] == "not_understood" and r["suggestions"]
    monkeypatch.setattr(llm, "chat", faux_llm(erreur=llm.OllamaIndisponible("hors ligne")))
    assert reasoning.raisonner(vue(), "Une question sans nom connu")["status"] == "not_understood"


# ---------- API ----------

def auth(sub: str) -> dict:
    payload = {"sub": sub, "aud": "authenticated", "exp": int(time.time()) + 3600}
    return {"Authorization": f"Bearer {jwt.encode(payload, os.environ['SUPABASE_JWT_SECRET'], 'HS256')}"}


class FauxPilote:
    def close(self):
        pass


@pytest.fixture
def client():
    return TestClient(app)


def test_api_lit_seulement_le_graphe_de_l_utilisateur(client, monkeypatch):
    lus = []
    monkeypatch.setattr(kg, "pilote", lambda: FauxPilote())
    monkeypatch.setattr(kg, "vue_utilisateur", lambda driver, owner, limite: lus.append(owner) or vue())
    r = client.post("/api/v1/knowledge-graph/reason", headers=auth("u1"), json={"question": "Tell me about JeuTest"})
    assert r.status_code == 200 and r.json()["status"] == "answered"
    assert lus == ["u1"]


def test_api_sans_neo4j_ou_sans_question(client, monkeypatch):
    def panne():
        raise ConnectionError("refused")
    monkeypatch.setattr(kg, "pilote", panne)
    assert client.post("/api/v1/knowledge-graph/reason", headers=auth("u1"), json={"question": "x"}).status_code == 503
    assert client.post("/api/v1/knowledge-graph/reason", headers=auth("u1"), json={"question": " "}).status_code == 422
