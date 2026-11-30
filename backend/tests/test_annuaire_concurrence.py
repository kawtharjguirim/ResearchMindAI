"""
Annuaire des utilisateurs : deux requêtes simultanées pour une même personne ne doivent pas
provoquer d'erreur. Ici, la ligne est créée par une autre requête juste après que la nôtre
a vérifié qu'elle n'existait pas encore.
"""
import pytest

from app.db.session import Base, SessionLocal, engine
from app.models.activity import UserDirectory
from app.services import activity


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


def test_creation_concurrente_n_echoue_pas(monkeypatch):
    # L'autre requête crée la ligne en premier.
    with SessionLocal() as autre:
        autre.add(UserDirectory(user_id="u9", email="ancien@exemple.test", full_name=""))
        autre.commit()

    with SessionLocal() as db:
        lecture_reelle = db.get
        appels = {"n": 0}

        def lecture_avant_creation(modele, cle):
            # Première lecture : la ligne n'est pas encore visible pour cette requête.
            appels["n"] += 1
            return None if appels["n"] == 1 else lecture_reelle(modele, cle)

        monkeypatch.setattr(db, "get", lecture_avant_creation)
        activity.memoriser_utilisateur(db, "u9", "ancien@exemple.test", "")   # ne doit pas lever d'erreur

    with SessionLocal() as db:
        assert db.get(UserDirectory, "u9").email == "ancien@exemple.test"


def test_mise_a_jour_de_l_email_reste_possible():
    with SessionLocal() as db:
        activity.memoriser_utilisateur(db, "u8", "avant@exemple.test", "")
    with SessionLocal() as db:
        activity.memoriser_utilisateur(db, "u8", "apres@exemple.test", "Nom")
    with SessionLocal() as db:
        ligne = db.get(UserDirectory, "u8")
        assert (ligne.email, ligne.full_name) == ("apres@exemple.test", "Nom")
