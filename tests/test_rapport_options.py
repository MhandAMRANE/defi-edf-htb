"""Contrat HTTP des compositions de rapport, sans connexion à une base."""

import io
from contextlib import nullcontext
from datetime import datetime

import pytest
from docx import Document
from fastapi.testclient import TestClient

from backend import main
from test_exports import donnees


@pytest.fixture
def client(monkeypatch):
    class BaseInterdite:
        def connect(self):
            pytest.fail("La validation doit précéder toute connexion à la base")

    monkeypatch.setattr(main, "engine", BaseInterdite())
    return TestClient(main.app)


def test_une_rubrique_inconnue_est_refusee_avant_de_lire_la_base(client):
    reponse = client.get("/rapport", params={"instant": "2027-01-04T10:00", "sections": "lignes,inventee"})
    assert reponse.status_code == 400
    assert "inconnue" in reponse.json()["detail"]


def test_un_format_inconnu_est_refuse_avant_de_lire_la_base(client):
    reponse = client.get("/rapport", params={"instant": "2027-01-04T10:00", "format": "pdf"})
    assert reponse.status_code == 400


@pytest.mark.parametrize("format_", ["html", "docx"])
@pytest.mark.parametrize("selection,avec_details", [("", False), ("lignes,contraintes", False), ("schemas", True), (None, True)])
def test_la_meme_composition_est_transmise_a_chaque_format(client, monkeypatch, format_, selection, avec_details):
    s, details = donnees()
    appels = []

    class BaseFictive:
        def connect(self):
            return nullcontext(object())

    monkeypatch.setattr(main, "engine", BaseFictive())
    monkeypatch.setattr(main, "_simulation", lambda *args: ([], [], []))

    def snapshot(conn, instant, fictifs, pertes, consignations, avec_details=True):
        appels.append(avec_details)
        assert instant == datetime(2027, 1, 4, 10)
        return s, details if avec_details else []

    monkeypatch.setattr(main, "donnees_rapport", snapshot)
    params = {"instant": "2027-01-04T10:00", "format": format_}
    if selection is not None:
        params["sections"] = selection
    reponse = client.get("/rapport", params=params)
    assert reponse.status_code == 200
    assert appels == [avec_details]
    if format_ == "html":
        texte = reponse.text
    else:
        doc = Document(io.BytesIO(reponse.content))
        texte = " ".join(p.text for p in doc.paragraphs)
        assert reponse.headers["content-disposition"].endswith('.docx"')
    assert ("État détaillé des lignes" in texte) == (selection in (None, "lignes,contraintes"))
    assert ("Sous-schémas des postes concernés" in texte) == (selection in (None, "schemas"))
    assert "Prototype pédagogique" in texte
