"""Intégration sur une base de test dédiée, jamais sur la base de l'utilisateur.

TEST_DATABASE_URL et DATABASE_URL doivent désigner la même base isolée.
"""

import os
import pytest
from sqlalchemy import create_engine


@pytest.fixture(scope="module")
def client():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL absent : test PostGIS non exécuté")
    if os.getenv("DATABASE_URL") != url:
        pytest.fail("DATABASE_URL doit désigner TEST_DATABASE_URL pour les tests API")
    from scripts.demo import charger_demo

    engine = create_engine(url)
    with engine.begin() as conn:
        charger_demo(conn, remplacer=True)
    os.environ["HTB_CONFIG"] = "config/demo.json"
    from fastapi.testclient import TestClient
    from backend.main import app

    with TestClient(app) as c:
        yield c
    engine.dispose()


def test_une_simulation_et_son_rapport_partagent_le_meme_moteur(client):
    scenario = {"instant": "2027-01-04T10:00", "fictifs": "L:Poste01-Poste02_B"}
    s = client.get("/situation", params=scenario).json()
    assert sorted(c["poste"] for c in s["coupes"]) == ["Poste02", "Poste03", "Poste04", "Poste05"]
    html = client.get("/rapport", params=scenario)
    assert html.status_code == 200
    assert "Poste05" in html.text and "Contrainte fictive" in html.text
    sans = client.get("/situation", params={"instant": "2027-01-04T10:00"}).json()
    assert sans["coupes"] == []


def test_le_planning_et_la_carte_donnent_le_meme_diagnostic(client):
    """Un seul moteur : le score du planning suit la situation affichée sur la carte."""
    from backend import analyse
    from backend.main import engine

    with engine.connect() as conn:
        a = analyse.analyser(conn, __import__("datetime").datetime(2027, 1, 4, 10), frozenset({2}))
    s = client.get("/situation", params={"instant": "2027-01-04T10:00", "fictifs": "L:Poste01-Poste02_B"}).json()
    assert a["niveau"] == "rouge"
    assert a["postes_isoles"] == sorted(c["poste"] for c in s["coupes"])


def test_les_transits_viennent_de_lheure_historique_choisie(client):
    s = client.get("/situation", params={"instant": "2025-01-04T10:30"}).json()
    assert s["lignes"][0]["transit_mw"] == 13
    futur = client.get("/situation", params={"instant": "2027-01-04T10:00"}).json()
    assert all(l["transit_mw"] is None for l in futur["lignes"])


def test_la_fin_exclusive_et_la_couverture_sont_respectees(client):
    s = client.get("/situation", params={"instant": "2027-01-04T18:00"}).json()
    assert s["lignes"][0]["etat"] == "en_service"
    hors = client.get("/situation", params={"instant": "2026-01-04T10:00"}).json()
    assert not hors["donnees"]["couvert"]
    assert all(l["etat"] == "inconnu" for l in hors["lignes"])


def test_les_identifiants_et_intervalles_invalides_sont_refuses(client):
    t = "2027-01-04T10:00"
    assert client.get("/situation", params={"instant": t, "fictifs": "L:absente"}).status_code == 400
    assert client.get("/situation", params={"instant": "2027-01-04T10:00Z"}).status_code == 422
    assert client.get("/frise", params={"debut": t, "fin": "2027-01-03T10:00"}).status_code == 400


def test_une_disponibilite_annuelle_najoute_pas_un_mois_vide(client):
    r = client.get("/lignes/1/disponibilite")
    assert r.status_code == 200
    assert len(r.json()["par_mois"]) == 12


def test_limport_de_travaux_hors_couverture_reste_visible(client):
    csv = b"ligne;debut;fin;motif\nPoste01-Poste02_B;2028-01-04 08:00;2028-01-04 18:00;Fictif\n"
    r = client.post(
        "/travaux/importer", files={"fichier": ("travaux.csv", csv, "text/csv")}
    )
    assert r.status_code == 200, r.text
    assert client.get("/imports").json()[0]["fichier"] == "travaux.csv"
    s = client.get("/situation", params={"instant": "2028-01-04T10:00"}).json()
    assert s["donnees"]["couvert"]   # l'import étend la période couverte : le chantier importé est visible
    assert next(l for l in s["lignes"] if l["nom"] == "Poste01-Poste02_B")["etat"] == "consigne"


def test_une_ligne_absente_et_une_duree_invalide_sont_refusees(client):
    assert (
        client.post(
            "/travaux/simuler",
            json={
                "ligne_id": 999,
                "debut": "2027-01-04T08:00",
                "fin": "2027-01-04T18:00",
            },
        ).status_code
        == 404
    )
    assert (
        client.get(
            "/travaux/meilleures-dates",
            params={
                "ligne_id": 1,
                "duree_heures": 0,
                "debut": "2027-01-01T08:00",
                "fin": "2027-02-01T08:00",
            },
        ).status_code
        == 422
    )


def test_un_classeur_sans_indisponibilite_peut_etre_importe(client):
    import pandas as pd
    from ingestion.importer_edf import charger
    from commun.db import get_engine
    from sqlalchemy import text

    f = {
        "postes": pd.DataFrame(
            {"name": ["P1", "P2"], "Latitude": [42, 42.1], "Longitude": [9, 9.1]}
        ),
        "lignes": pd.DataFrame({"name": ["P1-P2"]}),
        "lignes_dispo_histo": pd.DataFrame(
            {
                "timestamp": pd.date_range("2025-01-01", periods=2, freq="h"),
                "P1-P2": [1, 1],
            }
        ),
        "lignes_dispo_prev": pd.DataFrame(
            {
                "timestamp": pd.date_range("2027-01-01", periods=2, freq="h"),
                "P1-P2": [1, 1],
            }
        ),
        "lignes_puissance_histo": pd.DataFrame(
            {
                "timestamp": pd.date_range("2025-01-01", periods=2, freq="h"),
                "P1-P2": [10, 11],
            }
        ),
        "evenements_prev": pd.DataFrame(
            columns=["name", "outage_begin", "outage_end", "duration_h"]
        ),
        "contraintes_texte": pd.DataFrame(
            columns=["line", "constraint number", "texte"]
        ),
        "contrainte_postes_antenne": pd.DataFrame(
            [["Titre", ""], ["hiver", 15], ["ete", 10], ["semaine", "P2"], [1, 20]]
        ),
    }
    engine = get_engine()
    with engine.connect() as conn:
        transaction = conn.begin()
        try:
            bilan = charger(conn, f, {}, "fictif.xlsx")
            assert bilan["consignations_2025"] == 0
            assert conn.execute(text("SELECT count(*) FROM etats_lignes")).scalar() == 0
        finally:
            transaction.rollback()
    engine.dispose()


def test_la_situation_utilise_le_reseau_importe(client):
    r = client.get("/situation", params={"instant": "2027-01-04T10:00", "fictifs": "L:Poste01-Poste02_B"})
    assert r.status_code == 200, r.text
    s = r.json()
    assert len(s["postes"]) == 5
    assert len(s["lignes"]) == 6
    assert s["donnees"]["couvert"]
    assert s["kpis"]["postes_sans_alimentation"] == 4


def test_la_situation_ne_deduit_pas_un_etat_hors_couverture(client):
    r = client.get("/situation", params={"instant": "2026-01-04T10:00"})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["donnees"]["couvert"] is False
    assert all(l["etat"] == "inconnu" for l in s["lignes"])
    assert s["risques"] == []
    assert s["kpis"]["postes_sans_alimentation"] is None


def test_details_et_frise(client):
    for chemin, nom in [("/detail/poste", "Poste03"), ("/detail/ligne", "Poste01-Poste02_A")]:
        r = client.get(chemin, params={"nom": nom, "instant": "2027-01-04T10:00"})
        assert r.status_code == 200, r.text
        assert r.json()["nom"] == nom
    r = client.get("/frise", params={"debut": "2027-01-04T00:00", "fin": "2027-01-05T00:00"})
    assert r.status_code == 200, r.text
    assert len(r.json()) >= 2


def test_exports(client):
    import io
    from docx import Document

    scenario = {"instant": "2027-01-04T10:00", "pertes": "L:Poste01-Poste02_B"}
    for format_, signature in [("svg", b"<?xml"), ("png", b"\x89PNG")]:
        r = client.get("/export/carte", params={**scenario, "format": format_})
        assert r.status_code == 200, r.text[:300]
        assert r.content.startswith(signature)
    html = client.get("/rapport", params={**scenario, "format": "html"})
    assert html.status_code == 200, html.text
    assert "Poste05" in html.text
    docx = client.get("/rapport", params={**scenario, "format": "docx"})
    assert docx.status_code == 200, docx.text[:100]
    document = Document(io.BytesIO(docx.content))
    assert document.tables and document.inline_shapes
    csv = client.get("/export/etat", params=scenario)
    assert csv.status_code == 200 and "Poste01-Poste02_B;" in csv.text


def test_cycle_de_vie_d_une_annotation(client):
    t = {"instant": "2027-01-10T10:00"}
    note = {"ouvrage": "L:Poste02-Poste03", "texte": "Capacité réduite (fictif)", "auteur": "Test", "degrade": True}
    r = client.post("/annotations", json=note)
    assert r.status_code == 201, r.text
    id_ = r.json()["id"]
    s = client.get("/situation", params=t).json()
    ligne = next(l for l in s["lignes"] if l["nom"] == "Poste02-Poste03")
    assert ligne["etat"] == "degrade" and ligne["annotations"][0]["texte"] == note["texte"]
    assert "Capacité réduite (fictif)" in client.get("/rapport", params=t).text
    assert client.delete(f"/annotations/{id_}").status_code == 204
    assert client.delete(f"/annotations/{id_}").status_code == 404
    s = client.get("/situation", params=t).json()
    assert next(l for l in s["lignes"] if l["nom"] == "Poste02-Poste03")["etat"] == "en_service"


def test_une_annotation_invalide_est_refusee(client):
    base = {"texte": "x", "auteur": "Test"}
    assert client.post("/annotations", json={**base, "ouvrage": "L:absente"}).status_code == 404
    assert client.post("/annotations", json={**base, "ouvrage": "P:Poste01", "degrade": True}).status_code == 422
    assert client.post("/annotations", json={**base, "ouvrage": "Poste01"}).status_code == 422
    assert client.post("/annotations", json={**base, "ouvrage": "L:Poste02-Poste03", "texte": ""}).status_code == 422
    assert client.post("/annotations", json={**base, "ouvrage": "L:Poste02-Poste03",
                                             "debut": "2027-02-01T00:00", "fin": "2027-01-01T00:00"}).status_code == 422
