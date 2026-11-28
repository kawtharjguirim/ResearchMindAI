"""
Reasoning Agent : explore le graphe de connaissances validé par l'utilisateur et répond à ses questions.

Principes :
- Lecture seule. L'agent lit le graphe validé de l'utilisateur (une seule requête Neo4j, filtrée
  sur son identifiant) ; il n'écrit rien et ne fabrique aucune requête Cypher.
- Aucune information inventée. Chaque résultat vient d'un parcours déterministe du graphe, et porte
  les phrases exactes des relations validées qui le justifient. Sans résultat, l'agent le dit.
- Compréhension de la question. Des règles reconnaissent les noms du graphe cités dans la question,
  puis l'analyse demandée. Le modèle de langue n'intervient que si les règles échouent, et il ne
  peut choisir que des noms présents dans le graphe.

Analyses : overview (décrire une entité ou un document), related (entités présentes dans les mêmes
documents), connection (chaîne de relations entre deux nœuds), similar (documents proches),
top (entités les plus fréquentes), gaps (entités jamais associées à une autre : pistes à vérifier).
"""
import logging
from collections import Counter, deque

from app.services import extraction
from app.services.video import llm

logger = logging.getLogger(__name__)

TYPES_ENTITES = ("Method", "Dataset", "Result", "Concept")
LIMITE_RELATIONS = 5000      # relations lues dans le graphe validé
MAX_RESULTATS = 10
MAX_CHEMINS = 5
MAX_SAUTS = 6                # entité → document → entité → document → entité → document → entité
DELAI_LLM = 30               # secondes : au-delà, la question est déclarée non comprise
MAX_NOMS_LLM = 150           # noms du graphe proposés au modèle de langue

SINGULIER = {"Method": "method", "Dataset": "dataset", "Result": "result", "Concept": "concept",
             "Document": "document", None: "entity"}
PLURIEL = {"Method": "methods", "Dataset": "datasets", "Result": "results", "Concept": "concepts",
           "Document": "documents", None: "entities"}
VERBE = {"USES": "uses", "EVALUATES": "evaluates", "MENTIONS": "mentions"}

# Mots (sans accents ni ponctuation) qui désignent un type d'entité, en anglais et en français.
MOTS_TYPE = {
    "Method": ("method", "methods", "methode", "methodes", "model", "models", "modele", "modeles", "algorithm",
               "algorithms", "algorithme", "algorithmes", "approach", "approaches", "approche", "approches",
               "architecture", "architectures", "technique", "techniques"),
    "Dataset": ("dataset", "datasets", "data set", "data sets", "jeu de donnees", "jeux de donnees", "benchmark",
                "benchmarks", "corpus"),
    "Result": ("result", "results", "resultat", "resultats", "score", "scores", "metric", "metrics", "metrique",
               "metriques", "performance", "performances"),
    "Concept": ("concept", "concepts", "notion", "notions", "topic", "topics", "theme", "themes", "idea", "ideas",
                "idee", "idees"),
    "Document": ("paper", "papers", "article", "articles", "document", "documents", "publication", "publications"),
}
MOTS_INTENTION = {
    "gaps": ("never", "jamais", "untested", "not tested", "not yet", "pas encore", "not been", "gap", "gaps",
             "lacune", "lacunes", "missing", "manque", "manquent", "without", "sans", "non teste", "non testes",
             "non testee", "non testees", "opportunity", "opportunities", "opportunite", "opportunites"),
    "similar": ("similar", "similaire", "similaires", "proche", "proches", "comparable", "comparables", "resemble",
                "ressemble", "ressemblent"),
    "top": ("most", "plus", "frequent", "frequents", "frequente", "frequentes", "common", "courant", "courants",
            "courante", "courantes", "popular", "populaire", "populaires", "top", "main", "principal", "principaux",
            "principales", "often", "souvent"),
    "related": ("with", "avec", "together", "ensemble", "associated", "associe", "associes", "associee",
                "associees", "alongside", "combined", "combine", "combines", "cooccur", "co occur"),
}


def _contient(texte: str, mots: tuple[str, ...]) -> bool:
    """Vrai si l'un des mots (ou groupes de mots) apparaît dans le texte normalisé, en entier."""
    return any(f" {m} " in f" {texte} " for m in mots)


class Graphe:
    """Graphe validé d'un utilisateur, avec des index pour le parcourir dans les deux sens."""

    def __init__(self, vue: dict):
        self.noeuds = {n["id"]: n for n in vue["nodes"]}
        self.preuves: dict[tuple[str, str], list[dict]] = {}
        self.entites_du_doc: dict[str, set[str]] = {}
        self.docs_de_l_entite: dict[str, set[str]] = {}
        for e in vue["edges"]:
            d, x = e["source"], e["target"]
            if d not in self.noeuds or x not in self.noeuds or not e.get("phrase"):
                continue                       # une relation sans phrase ne prouve rien : ignorée
            liste = self.preuves.setdefault((d, x), [])
            if not any(p["phrase"] == e["phrase"] and p["location"] == e["location"] for p in liste):
                liste.append({"relation": e["relation"], "phrase": e["phrase"], "location": e.get("location") or "",
                              "verification": e.get("verification") or ""})
            self.entites_du_doc.setdefault(d, set()).add(x)
            self.docs_de_l_entite.setdefault(x, set()).add(d)

    @property
    def nb_relations(self) -> int:
        return len(self.preuves)

    def type(self, i: str) -> str:
        return self.noeuds[i]["type"]

    def nom(self, i: str) -> str:
        return self.noeuds[i]["label"]

    def est_document(self, i: str) -> bool:
        return self.type(i) == "Document"

    def voisins(self, i: str) -> set[str]:
        return self.entites_du_doc.get(i) or self.docs_de_l_entite.get(i) or set()

    def entites(self, type_cible: str | None = None) -> list[str]:
        return [i for i in self.docs_de_l_entite if type_cible in (None, self.type(i))]

    def trier(self, ids) -> list[str]:
        return sorted(ids, key=lambda i: self.nom(i).lower())

    def noeud(self, i: str) -> dict:
        return {"id": i, "label": self.nom(i), "type": self.type(i)}

    def lien(self, d: str, x: str, max_preuves: int = 2) -> dict:
        """Relation document → entité, avec ses phrases exactes."""
        doc, preuves = self.noeuds[d], self.preuves[(d, x)]
        return {"document_id": d, "document_title": doc["label"], "document_key": doc.get("document_key") or "",
                "entity_id": x, "entity": self.nom(x), "entity_type": self.type(x), "relation": preuves[0]["relation"],
                "evidences": [{"phrase": p["phrase"], "location": p["location"]} for p in preuves[:max_preuves]]}

    def lien_entre(self, a: str, b: str) -> dict:
        """Relation entre deux nœuds voisins, quel que soit leur ordre."""
        return self.lien(a, b) if self.est_document(a) else self.lien(b, a)


# ---------- Compréhension de la question ----------

def _alias(g: Graphe, i: str) -> list[str]:
    """Formes reconnues d'un nœud dans une question : son nom, et l'identifiant seul d'un article arXiv."""
    formes = [extraction.normaliser(g.nom(i))]
    cle = g.noeuds[i].get("document_key") or ""
    if cle.startswith("corpus:"):
        formes.append(extraction.normaliser(cle.split(":", 1)[1]))
    return [f for f in formes if len(f) >= 2]


def detecter_noeuds(g: Graphe, question: str) -> list[str]:
    """Nœuds du graphe cités dans la question (noms entiers, le plus long d'abord, sans chevauchement)."""
    texte = f" {extraction.normaliser(question)} "
    candidats = []
    for i in g.noeuds:
        if i not in g.entites_du_doc and i not in g.docs_de_l_entite:
            continue
        for forme in _alias(g, i):
            for variante in (forme, f"{forme}s"):            # pluriel simple : « CNNs »
                pos = texte.find(f" {variante} ")
                if pos >= 0:
                    candidats.append((len(variante), pos, i, len(variante)))
    pris, occupe = [], []
    for _, pos, i, longueur in sorted(candidats, key=lambda c: (-c[0], c[1])):
        debut, fin = pos + 1, pos + 1 + longueur
        if i in [p[1] for p in pris] or any(debut < f and d < fin for d, f in occupe):
            continue
        pris.append((pos, i))
        occupe.append((debut, fin))
    return [i for _, i in sorted(pris)]


def _type_demande(texte: str, exclus: list[str]) -> str | None:
    """Type d'entité recherché (« which methods… »), en ignorant les mots qui font partie des noms cités."""
    for type_, mots in MOTS_TYPE.items():
        if any(_contient(texte, (m,)) and not any(m in e for e in exclus) for m in mots):
            return type_
    return None


def comprendre_par_regles(g: Graphe, question: str) -> dict | None:
    """Intention, nœuds et type recherché, ou None si les règles ne suffisent pas."""
    noeuds = detecter_noeuds(g, question)
    texte = extraction.normaliser(question)
    noms = [extraction.normaliser(g.nom(i)) for i in noeuds]
    type_cible = _type_demande(texte, noms)
    if len(noeuds) >= 2:
        return {"intent": "connection", "entities": noeuds[:2], "entity_type": None}
    if len(noeuds) == 1:
        for intention in ("gaps", "similar", "related"):
            if _contient(texte, MOTS_INTENTION[intention]):
                return {"intent": intention, "entities": noeuds, "entity_type": type_cible}
        if type_cible and type_cible != g.type(noeuds[0]):
            return {"intent": "related", "entities": noeuds, "entity_type": type_cible}
        return {"intent": "overview", "entities": noeuds, "entity_type": None}
    if _contient(texte, MOTS_INTENTION["top"]) or (type_cible and type_cible != "Document"):
        return {"intent": "top", "entities": [], "entity_type": type_cible if type_cible != "Document" else None}
    return None


SCHEMA_LLM = {
    "type": "object",
    "properties": {
        "intent": {"type": "string", "enum": ["overview", "related", "connection", "similar", "top", "gaps", "none"]},
        "entities": {"type": "array", "items": {"type": "string"}},
        "entity_type": {"type": "string", "enum": [*TYPES_ENTITES, "Document", ""]},
    },
    "required": ["intent", "entities", "entity_type"],
}


def _resoudre(g: Graphe, nom: str) -> str | None:
    """Nœud du graphe qui porte ce nom (égalité après normalisation, sinon inclusion)."""
    cible = extraction.normaliser(nom)
    if not cible:
        return None
    egaux = [i for i in g.noeuds if cible in _alias(g, i)]
    if egaux:
        return egaux[0]
    proches = [i for i in g.noeuds if len(cible) >= 4 and any(cible in a or a in cible for a in _alias(g, i))]
    return g.trier(proches)[0] if proches else None


def comprendre_par_llm(g: Graphe, question: str) -> dict | None:
    """Interprétation par le modèle de langue, limitée aux noms du graphe. None si elle échoue."""
    noms = [g.nom(i) for i in sorted(g.noeuds, key=lambda i: -len(g.voisins(i)))[:MAX_NOMS_LLM]]
    systeme = (
        "Tu aides à interroger un graphe de connaissances scientifique. Choisis l'intention de la question : "
        "overview (décrire une entité ou un document), related (entités présentes dans les mêmes documents "
        "qu'une entité), connection (lien entre deux entités), similar (documents proches d'un document), "
        "top (entités les plus fréquentes), gaps (entités jamais associées à une entité), none (la question ne "
        "porte pas sur le graphe). Recopie exactement les noms cités, choisis dans la liste fournie, et indique "
        "le type d'entité recherché s'il y en a un. N'invente aucun nom : si aucun ne correspond, renvoie une liste vide."
    )
    try:
        r = llm.chat([{"role": "system", "content": systeme},
                      {"role": "user", "content": f"Noms du graphe : {' | '.join(noms)}\nQuestion : {question}"}],
                     SCHEMA_LLM, etape="reasoning", timeout=DELAI_LLM)
    except (llm.OllamaIndisponible, OSError, ValueError, KeyError) as e:
        logger.warning("Reasoning Agent : modèle de langue indisponible (%s)", e)
        return None
    if r.get("intent") not in ("overview", "related", "connection", "similar", "top", "gaps"):
        return None
    noeuds = []
    for nom in r.get("entities", [])[:2]:
        i = _resoudre(g, nom)
        if i and i not in noeuds:
            noeuds.append(i)
    type_cible = r.get("entity_type") or None
    besoin = {"overview": 1, "related": 1, "similar": 1, "gaps": 1, "connection": 2, "top": 0}[r["intent"]]
    if len(noeuds) < besoin:
        return None
    return {"intent": r["intent"], "entities": noeuds[:max(besoin, 1)] if besoin else [],
            "entity_type": type_cible if type_cible in (*TYPES_ENTITES, "Document") else None}


# ---------- Analyses ----------

def _pluriel(n: int, mot: str) -> str:
    """« 1 entity », « 2 entities », « 3 documents »."""
    if n == 1:
        return f"{n} {mot}"
    return f"{n} {mot[:-1]}ies" if mot.endswith("y") else f"{n} {mot}s"


def _accord(n: int) -> str:
    return "appears" if n == 1 else "appear"


def _liste(noms: list[str], max_noms: int = 5) -> str:
    if not noms:
        return "none"
    noms = [f"« {n} »" for n in noms]
    if len(noms) > max_noms:
        return ", ".join(noms[:max_noms]) + f" and {len(noms) - max_noms} more"
    return noms[0] if len(noms) == 1 else ", ".join(noms[:-1]) + " and " + noms[-1]


def _item(label: str, node_ids: list[str], count: int, note: str, links: list[dict]) -> dict:
    return {"label": label, "node_ids": node_ids, "count": count, "note": note, "links": links}


def apercu(g: Graphe, x: str, type_cible: str | None) -> dict:
    """Documents d'une entité, ou entités d'un document (filtrées par type si demandé)."""
    if g.est_document(x):
        entites = [y for y in g.entites_du_doc.get(x, set()) if type_cible in (None, "Document", g.type(y))]
        entites = sorted(entites, key=lambda y: (TYPES_ENTITES.index(g.type(y)), g.nom(y).lower()))
        if not entites:
            return {"status": "no_result", "items": [], "spotlight": [x],
                    "answer": f"« {g.nom(x)} » has no validated {PLURIEL[type_cible]} in your graph."}
        par_type = Counter(g.type(y) for y in entites)
        detail = ", ".join(_pluriel(n, t.lower()) for t, n in par_type.items())
        items = [_item(g.nom(y), [y], len(g.preuves[(x, y)]), f"{g.type(y)} · {VERBE.get(g.lien(x, y)['relation'], '')}",
                       [g.lien(x, y)]) for y in entites[:MAX_RESULTATS * 2]]
        return {"status": "answered", "items": items, "spotlight": [x, *entites],
                "answer": f"« {g.nom(x)} » has {_pluriel(len(entites), 'validated entity')} in your graph "
                          f"({detail}): {_liste([g.nom(y) for y in entites])}."}
    docs = sorted(g.docs_de_l_entite.get(x, set()), key=lambda d: (-len(g.preuves[(d, x)]), g.nom(d).lower()))
    if not docs:
        return {"status": "no_result", "items": [], "spotlight": [x],
                "answer": f"« {g.nom(x)} » has no validated relation in your graph."}
    avec = Counter(y for d in docs for y in g.entites_du_doc[d] if y != x)
    souvent = [g.nom(y) for y, _ in sorted(avec.items(), key=lambda c: (-c[1], g.nom(c[0]).lower()))[:3]]
    items = [_item(g.nom(d), [d], len(g.preuves[(d, x)]), VERBE.get(g.lien(d, x)["relation"], ""), [g.lien(d, x)])
             for d in docs[:MAX_RESULTATS]]
    texte = f"« {g.nom(x)} » ({g.type(x).lower()}) appears in {_pluriel(len(docs), 'document')} of your graph: " \
            f"{_liste([g.nom(d) for d in docs])}."
    if souvent:
        texte += f" It is most often found with {_liste(souvent)}."
    return {"status": "answered", "items": items, "spotlight": [x, *docs], "answer": texte}


def associes(g: Graphe, x: str, type_cible: str | None) -> dict:
    """Entités présentes dans au moins un document où l'entité x apparaît aussi."""
    if g.est_document(x) or type_cible == "Document":
        return apercu(g, x, None if type_cible == "Document" else type_cible)   # « which papers use X ? »
    partages: dict[str, set[str]] = {}
    for d in g.docs_de_l_entite.get(x, set()):
        for y in g.entites_du_doc[d]:
            if y != x and type_cible in (None, g.type(y)):
                partages.setdefault(y, set()).add(d)
    if not partages:
        return {"status": "no_result", "items": [], "spotlight": [x],
                "answer": f"No {SINGULIER[type_cible]} appears in the same documents as « {g.nom(x)} » in your graph."}
    ordre = sorted(partages, key=lambda y: (-len(partages[y]), g.nom(y).lower()))[:MAX_RESULTATS]
    items = []
    for y in ordre:
        docs = g.trier(partages[y])
        liens = [lien for d in docs[:3] for lien in (g.lien(d, x), g.lien(d, y))]
        items.append(_item(g.nom(y), [y, *docs], len(docs), f"{g.type(y)} · {_pluriel(len(docs), 'shared document')}", liens))
    resume = ", ".join(f"« {g.nom(y)} » ({_pluriel(len(partages[y]), 'document')})" for y in ordre[:5])
    return {"status": "answered", "items": items,
            "spotlight": [x, *ordre, *{d for y in ordre for d in partages[y]}],
            "answer": f"{_pluriel(len(partages), SINGULIER[type_cible])} {_accord(len(partages))} in the same documents "
                      f"as « {g.nom(x)} »: {resume}. Appearing in the same document does not prove they were "
                      f"combined: check the sentences."}


def chemins(g: Graphe, a: str, b: str) -> list[list[str]]:
    """Plus courts chemins de a à b (au plus MAX_CHEMINS), dans un ordre stable."""
    distance, parents = {a: 0}, {a: []}
    file = deque([a])
    while file:
        n = file.popleft()
        if distance[n] >= MAX_SAUTS or (b in distance and distance[n] >= distance[b]):
            continue
        for v in g.trier(g.voisins(n)):
            if v not in distance:
                distance[v] = distance[n] + 1
                parents[v] = [n]
                file.append(v)
            elif distance[v] == distance[n] + 1:
                parents[v].append(n)
    if b not in distance:
        return []
    resultats: list[list[str]] = []

    def remonter(n: str, suite: list[str]) -> None:
        if len(resultats) >= MAX_CHEMINS:
            return
        if n == a:
            resultats.append([a, *suite])
            return
        for p in parents[n]:
            remonter(p, [n, *suite])

    remonter(b, [])
    return resultats


def connexion(g: Graphe, a: str, b: str) -> dict:
    """Comment deux nœuds sont reliés : documents communs, ou chaîne de relations validées."""
    if a == b:
        return {"status": "not_understood", "items": [], "spotlight": [a],
                "answer": "Name two different entities or documents to find how they are connected."}
    trouves = chemins(g, a, b)
    if not trouves:
        return {"status": "no_result", "items": [], "spotlight": [a, b],
                "answer": f"No chain of validated relations connects « {g.nom(a)} » and « {g.nom(b)} » in your graph "
                          f"(searched up to {MAX_SAUTS} steps)."}
    items = []
    for chemin in trouves:
        liens = [g.lien_entre(chemin[k], chemin[k + 1]) for k in range(len(chemin) - 1)]
        items.append(_item(" → ".join(g.nom(n) for n in chemin), chemin, len(chemin) - 1,
                           _pluriel(len(chemin) - 1, "step"), liens))
    longueur = len(trouves[0]) - 1
    if longueur == 2 and not g.est_document(a) and not g.est_document(b):
        communs = g.trier(g.docs_de_l_entite[a] & g.docs_de_l_entite[b])
        texte = f"« {g.nom(a)} » and « {g.nom(b)} » appear together in {_pluriel(len(communs), 'document')}: " \
                f"{_liste([g.nom(d) for d in communs])}."
    elif longueur == 1:
        texte = f"« {g.nom(a)} » and « {g.nom(b)} » are directly linked by a validated relation."
    else:
        texte = f"« {g.nom(a)} » and « {g.nom(b)} » are not directly linked, but a chain of {longueur} validated " \
                f"relations connects them: {items[0]['label']}."
        if len(trouves) > 1:
            texte += f" {len(trouves) - 1} other chain{'s' if len(trouves) > 2 else ''} of the same length exist."
    return {"status": "answered", "items": items, "spotlight": list(dict.fromkeys(n for c in trouves for n in c)),
            "answer": texte}


def similaires(g: Graphe, x: str) -> dict:
    """Documents qui partagent le plus d'entités avec le document x (ou entités du même type proches de x)."""
    if not g.est_document(x):
        return associes(g, x, g.type(x))
    propres = g.entites_du_doc.get(x, set())
    scores = []
    for d, autres in g.entites_du_doc.items():
        communes = propres & autres
        if d != x and communes:
            scores.append((d, communes, len(communes) / len(propres | autres)))
    if not scores:
        return {"status": "no_result", "items": [], "spotlight": [x],
                "answer": f"No other document of your graph shares a validated entity with « {g.nom(x)} »."}
    scores.sort(key=lambda s: (-len(s[1]), -s[2], g.nom(s[0]).lower()))
    items = []
    for d, communes, jaccard in scores[:MAX_RESULTATS]:
        communes = g.trier(communes)
        liens = [lien for y in communes[:3] for lien in (g.lien(x, y), g.lien(d, y))]
        items.append(_item(g.nom(d), [d, *communes], len(communes),
                           f"shares {_liste([g.nom(y) for y in communes], 3)} · overlap {jaccard:.0%}", liens))
    resume = ", ".join(f"« {g.nom(d)} » ({_pluriel(len(c), 'shared entity')})" for d, c, _ in scores[:5])
    return {"status": "answered", "items": items, "spotlight": [x, *[s[0] for s in scores[:MAX_RESULTATS]]],
            "answer": f"{_pluriel(len(scores), 'document')} share validated entities with « {g.nom(x)} »: {resume}."}


def plus_frequentes(g: Graphe, type_cible: str | None) -> dict:
    """Entités présentes dans le plus grand nombre de documents."""
    entites = sorted(g.entites(type_cible), key=lambda y: (-len(g.docs_de_l_entite[y]), g.nom(y).lower()))
    quoi = PLURIEL[type_cible]
    if not entites:
        return {"status": "no_result", "items": [], "spotlight": [], "answer": f"Your graph has no validated {quoi} yet."}
    items = [_item(g.nom(y), [y], len(g.docs_de_l_entite[y]), f"{g.type(y)} · {_pluriel(len(g.docs_de_l_entite[y]), 'document')}",
                   [g.lien(d, y) for d in g.trier(g.docs_de_l_entite[y])[:2]]) for y in entites[:MAX_RESULTATS]]
    resume = ", ".join(f"« {g.nom(y)} » ({_pluriel(len(g.docs_de_l_entite[y]), 'document')})" for y in entites[:5])
    return {"status": "answered", "items": items, "spotlight": entites[:MAX_RESULTATS],
            "answer": f"The most frequent {quoi} in your graph: {resume}."}


def pistes(g: Graphe, x: str, type_cible: str | None) -> dict:
    """Entités d'un type jamais présentes dans un document où x apparaît : des pistes à vérifier."""
    if g.est_document(x):
        return {"status": "not_understood", "items": [], "spotlight": [x],
                "answer": "To look for untested combinations, name a method, dataset, result or concept."}
    if type_cible in (None, "Document"):
        type_cible = {"Dataset": "Method", "Method": "Dataset"}.get(g.type(x), "Method")
    voisines = {y for d in g.docs_de_l_entite.get(x, set()) for y in g.entites_du_doc[d]}
    candidates = [y for y in g.entites(type_cible) if y != x and y not in voisines]
    if not candidates:
        return {"status": "no_result", "items": [], "spotlight": [x],
                "answer": f"Every {SINGULIER[type_cible]} of your graph already appears in a document with « {g.nom(x)} »."}
    candidates.sort(key=lambda y: (-len(g.docs_de_l_entite[y]), g.nom(y).lower()))
    items = [_item(g.nom(y), [y], len(g.docs_de_l_entite[y]),
                   f"in {_pluriel(len(g.docs_de_l_entite[y]), 'document')}, never with « {g.nom(x)} »",
                   [g.lien(g.trier(g.docs_de_l_entite[y])[0], y)]) for y in candidates[:MAX_RESULTATS]]
    return {"status": "answered", "items": items, "spotlight": [x, *candidates[:MAX_RESULTATS]],
            "answer": f"In your validated graph, {_pluriel(len(candidates), SINGULIER[type_cible])} never "
                      f"{_accord(len(candidates))} in the same document "
                      f"as « {g.nom(x)} »: {_liste([g.nom(y) for y in candidates])}. These are leads to check, not "
                      f"confirmed research gaps: they only reflect the documents you validated."}


# ---------- Agent ----------

def _description(g: Graphe, intent: str, noeuds: list[str], type_cible: str | None) -> str:
    noms = [f"« {g.nom(i)} »" for i in noeuds]
    quoi = PLURIEL[type_cible]
    return {
        "overview": lambda: f"describe {noms[0]}" + (f" (its {quoi})" if type_cible and g.est_document(noeuds[0]) else ""),
        "related": lambda: f"find the {quoi} that appear with {noms[0]}",
        "connection": lambda: f"find how {noms[0]} and {noms[1]} are connected",
        "similar": lambda: f"find what is similar to {noms[0]}",
        "top": lambda: f"list the most frequent {quoi}",
        "gaps": lambda: f"find {quoi} never found with {noms[0]}",
    }[intent]()


def _sans_reponse(question: str, g: Graphe, status: str, answer: str, steps: list[str], understood_by: str = "none") -> dict:
    suggestions = sorted(g.entites(), key=lambda y: (-len(g.docs_de_l_entite[y]), g.nom(y).lower()))[:8]
    return {"question": question, "intent": None, "understood_by": understood_by, "entities": [], "target_type": None,
            "status": status, "answer": answer, "items": [], "steps": steps, "spotlight": [],
            "suggestions": [g.noeud(i) for i in suggestions]}


def raisonner(vue: dict, question: str = "", intent: str | None = None, entities: list[str] | None = None,
              entity_type: str | None = None, utiliser_llm: bool = True) -> dict:
    """Répond à une question (ou à une analyse choisie) à partir du graphe validé `vue`."""
    g = Graphe(vue)
    steps = [f"Read your validated graph: {_pluriel(len(g.entites_du_doc), 'document')}, "
             f"{len(g.docs_de_l_entite)} entities and {_pluriel(g.nb_relations, 'relation')} (your data only)."]
    if g.nb_relations == 0:
        return _sans_reponse(question, g, "empty_graph",
                             "Your graph is empty: approve proposals in the Review tab, then ask again.", steps)

    # 1. Comprendre la question.
    if intent:
        noeuds = [i for i in (entities or []) if i in g.noeuds and g.voisins(i)]
        comprise, par = {"intent": intent, "entities": noeuds, "entity_type": entity_type}, "form"
        steps.append("Analysis chosen in the interface.")
    else:
        comprise, par = comprendre_par_regles(g, question), "rules"
        if comprise is None and utiliser_llm:
            steps.append("No name of your graph was recognised by the keyword rules: asking the language model.")
            comprise, par = comprendre_par_llm(g, question), "llm"
        if comprise is None:
            steps.append("The question could not be linked to a node of your graph.")
            return _sans_reponse(question, g, "not_understood",
                                 "I could not find a method, dataset, result, concept or document of your graph in this "
                                 "question. Name one of them, for example one of the suggestions below.", steps)
    intent, noeuds, type_cible = comprise["intent"], comprise["entities"], comprise["entity_type"]
    besoin = 2 if intent == "connection" else 0 if intent == "top" else 1
    if len(noeuds) < besoin:
        return _sans_reponse(question, g, "not_understood",
                             f"This analysis needs {_pluriel(besoin, 'node')} of your graph.", steps, par)
    steps.append(("Understood with keyword rules: " if par == "rules" else
                  "Interpreted by the language model (names checked against your graph): " if par == "llm" else
                  "Analysis: ") + _description(g, intent, noeuds, type_cible) + ".")
    logger.info("Reasoning Agent : intention=%s noeuds=%s type=%s (par %s)", intent, noeuds, type_cible, par)

    # 2. Parcourir le graphe.
    resultat = {
        "overview": lambda: apercu(g, noeuds[0], type_cible),
        "related": lambda: associes(g, noeuds[0], type_cible),
        "connection": lambda: connexion(g, noeuds[0], noeuds[1]),
        "similar": lambda: similaires(g, noeuds[0]),
        "top": lambda: plus_frequentes(g, type_cible),
        "gaps": lambda: pistes(g, noeuds[0], type_cible),
    }[intent]()

    # 3. Vérifier : chaque résultat doit porter au moins une phrase d'une relation validée.
    items = [it for it in resultat["items"] if it["links"] and all(l["evidences"] for l in it["links"])]
    phrases = sum(len(l["evidences"]) for it in items for l in it["links"])
    if resultat["status"] == "answered":
        steps.append(f"Graph search: {_pluriel(len(items), 'result')}.")
        steps.append(f"Verification: every result is backed by the exact sentences of validated relations "
                     f"({_pluriel(phrases, 'sentence')} shown).")
    else:
        steps.append("Graph search: nothing in your validated graph answers this question.")
    logger.info("Reasoning Agent : statut=%s resultats=%d phrases=%d", resultat["status"], len(items), phrases)
    return {"question": question, "intent": intent, "understood_by": par, "entities": [g.noeud(i) for i in noeuds],
            "target_type": type_cible, "status": resultat["status"], "answer": resultat["answer"], "items": items,
            "steps": steps, "spotlight": [i for i in resultat["spotlight"] if i in g.noeuds], "suggestions": []}

