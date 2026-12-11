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


def test_la_date_conseillee_ouvre_un_chantier_couvert_avec_ses_consommations(client):
    periode = client.get("/periode").json()
    assert periode["instant_conseille"] == "2027-01-04T08:00:00"
    situation = client.get(
        "/visualisation", params={"instant": periode["instant_conseille"]}
    ).json()
    assert situation["donnees"]["couvert"] is True
    assert any(o["origine"] == "prevision" for o in situation["indisponibles"])
    assert any(p["secours"]["conso_mw"] is not None for p in situation["postes"])


def test_une_simulation_et_son_rapport_partagent_la_meme_configuration(client):
    scenario = {
        "instant": "2027-01-04T10:00",
        "consignations": [{"type": "ligne", "id": "2"}],
    }
    r = client.post("/simulation", json=scenario)
    assert r.status_code == 200, r.text
    assert r.json()["analyse"]["postes_isoles"] == [
        "Poste02",
        "Poste03",
        "Poste04",
        "Poste05",
    ]
    html = client.post("/export/rapport", json=scenario)
    assert html.status_code == 200
    assert (
        "Poste05" in html.text
        and "Sous-schémas" in html.text
        and "Contrainte de démonstration" in html.text
    )
    assert (
        client.get("/situation", params={"instant": "2027-01-04T10:00"}).json()[
            "analyse"
        ]["postes_isoles"]
        == []
    )


def test_les_transits_viennent_de_lheure_historique_choisie(client):
    s = client.get("/situation", params={"instant": "2025-01-04T10:30"}).json()
    assert s["lignes"][0]["transit_mw"] == 13
    futur = client.get("/situation", params={"instant": "2027-01-04T10:00"}).json()
    assert all(l["transit_mw"] is None for l in futur["lignes"])


def test_la_fin_exclusive_et_la_couverture_sont_respectees(client):
    s = client.get("/situation", params={"instant": "2027-01-04T18:00"}).json()
    assert s["lignes"][0]["etat"] == "en_service"
    hors = client.get("/etat", params={"instant": "2026-01-04T10:00"}).json()
    assert not hors["couvert"]
    assert all(l["etat"] == "inconnu" for l in hors["lignes"])


def test_les_identifiants_et_intervalles_invalides_sont_refuses(client):
    assert (
        client.post(
            "/simulation",
            json={
                "instant": "2027-01-04T10:00",
                "consignations": [{"type": "ligne", "id": "999"}],
            },
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/simulation",
            json={
                "instant": "2027-01-04T10:00",
                "consignations": [
                    {
                        "type": "ligne",
                        "id": "1",
                        "debut": "2027-01-04T10:00",
                        "fin": "2027-01-03T10:00",
                    }
                ],
            },
        ).status_code
        == 422
    )
    assert (
        client.get("/situation", params={"instant": "2027-01-04T10:00Z"}).status_code
        == 422
    )


def test_export_svg_et_sous_schema(client):
    r = client.post("/export/rapport?format=svg", json={"instant": "2027-01-04T10:00"})
    assert r.status_code == 200
    assert (
        "<svg" in r.text
        and "Poste01-Poste02_A" in r.text
        and "Poste01-Poste02_B" in r.text
    )
    assert (
        client.get(
            "/postes/2/schema", params={"instant": "2027-01-04T10:00"}
        ).status_code
        == 200
    )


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
    s = client.get("/situation", params={"instant": "2028-01-04T10:00"}).json()
    assert s["lignes"][1]["etat"] == "travaux"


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


def test_la_nouvelle_interface_utilise_le_reseau_importe(client):
    r = client.get(
        "/visualisation",
        params={"instant": "2027-01-04T10:00", "fictifs": "L:Poste01-Poste02_B"},
    )
    assert r.status_code == 200, r.text
    s = r.json()
    assert len(s["postes"]) == 5
    assert len(s["lignes"]) == 6
    assert s["donnees"]["couvert"]
    assert s["kpis"]["postes_sans_alimentation"] == 4
    assert s["avertissements"]
    assert (
        client.get("/situation", params={"instant": "2027-01-04T10:00"}).json()[
            "analyse"
        ]["postes_isoles"]
        == []
    )


def test_la_nouvelle_interface_ne_deduit_pas_un_etat_hors_couverture(client):
    r = client.get("/visualisation", params={"instant": "2026-01-04T10:00"})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["donnees"]["couvert"] is False
    assert all(l["etat"] == "inconnu" for l in s["lignes"])
    assert s["risques"] == []
    assert s["kpis"]["postes_sans_alimentation"] is None


def test_details_et_frise_de_la_nouvelle_interface(client):
    for chemin, nom in [
        ("/detail/poste", "Poste03"),
        ("/detail/ligne", "Poste01-Poste02_A"),
    ]:
        r = client.get(chemin, params={"nom": nom, "instant": "2027-01-04T10:00"})
        assert r.status_code == 200, r.text
        assert r.json()["nom"] == nom
    r = client.get(
        "/frise", params={"debut": "2027-01-04T00:00", "fin": "2027-01-05T00:00"}
    )
    assert r.status_code == 200, r.text
    assert len(r.json()) >= 2
    assert (
        client.get(
            "/visualisation",
            params={"instant": "2027-01-04T10:00", "fictifs": "L:absente"},
        ).status_code
        == 400
    )


def test_exports_de_la_nouvelle_interface(client):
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


def test_meme_consignation_datee_sur_carte_detail_et_frise(client):
    import json

    nom = "Poste01-Poste02_B"
    debut, fin = "2027-01-04T09:00:00", "2027-01-04T11:00:00"
    c = json.dumps([{"id": f"L:{nom}", "debut": debut, "fin": fin}])
    params = {"instant": "2027-01-04T10:00", "consignations": c}
    carte = client.get("/visualisation", params=params)
    assert carte.status_code == 200
    assert (
        next(l for l in carte.json()["lignes"] if l["nom"] == nom)["etat"]
        == "consigne_fictif"
    )
    detail = client.get("/detail/ligne", params={**params, "nom": nom}).json()
    assert detail["etat"] == "consigne_fictif"
    assert detail["consignations"]["en_cours"]["source"] == "simulation"
    frise = client.get(
        "/frise",
        params={
            "debut": "2027-01-04T08:30",
            "fin": "2027-01-04T11:30",
            "consignations": c,
        },
    ).json()
    assert [(s["debut"], s["niveau"]) for s in frise] == [
        ("2027-01-04T08:30:00", "orange"),
        (debut, "rouge"),
        (fin, "orange"),
    ]
    assert (
        client.get(
            "/detail/ligne", params={**params, "instant": fin, "nom": nom}
        ).json()["etat"]
        == "en_service"
    )
    html = client.get("/rapport", params=params).text
    assert "Sous-schémas des postes concernés" in html
    assert nom in html and "Contrainte de démonstration" in html


def test_disponibilite_hors_couverture_inconnue(client):
    r = client.get(
        "/lignes/1/disponibilite",
        params={
            "debut": "2026-03-01T00:00",
            "fin": "2026-04-01T00:00",
        },
    )
    assert r.status_code == 200
    assert r.json()["disponibilite_pct"] is None
    assert r.json()["par_mois"] == [{"mois": "2026-03", "disponibilite_pct": None}]


def test_cycle_de_vie_d_une_annotation(client):
    t = {"instant": "2027-01-10T10:00"}
    note = {"ouvrage": "L:Poste02-Poste03", "texte": "Capacité réduite (fictif)", "auteur": "Test", "degrade": True}
    r = client.post("/annotations", json=note)
    assert r.status_code == 201, r.text
    id_ = r.json()["id"]
    s = client.get("/visualisation", params=t).json()
    ligne = next(l for l in s["lignes"] if l["nom"] == "Poste02-Poste03")
    assert ligne["etat"] == "degrade" and ligne["annotations"][0]["texte"] == note["texte"]
    assert "Capacité réduite (fictif)" in client.get("/rapport", params=t).text
    assert client.delete(f"/annotations/{id_}").status_code == 204
    assert client.delete(f"/annotations/{id_}").status_code == 404
    s = client.get("/visualisation", params=t).json()
    assert next(l for l in s["lignes"] if l["nom"] == "Poste02-Poste03")["etat"] == "en_service"


def test_une_annotation_invalide_est_refusee(client):
    base = {"texte": "x", "auteur": "Test"}
    assert client.post("/annotations", json={**base, "ouvrage": "L:absente"}).status_code == 404
    assert client.post("/annotations", json={**base, "ouvrage": "P:Poste01", "degrade": True}).status_code == 422
    assert client.post("/annotations", json={**base, "ouvrage": "Poste01"}).status_code == 422
    assert client.post("/annotations", json={**base, "ouvrage": "L:Poste02-Poste03",
                                             "debut": "2027-02-01T00:00", "fin": "2027-01-01T00:00"}).status_code == 422


def test_solutions_de_secours(client):
    base = {"instant": "2027-01-04T10:00", "pertes": "L:Poste01-Poste02_A", "fictifs": "L:Poste01-Poste02_B"}
    r = client.get("/secours", params=base)
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["probleme"]["a_traiter"]
    assert all("L:Poste01-Poste02_A" not in sol["id"] for sol in s["solutions"])   # la perte n'est jamais restituée
    assert any(o["ouvrage"] == "L:Poste01-Poste02_A" for o in s["non_restituables"])
    for sol in s["solutions"]:
        assert sol["etapes"][0]["type"] == "depart" and sol["delai_h"] > 0
    bloque = client.get("/secours", params={**base, "bloques": "L:Poste01-Poste02_B"}).json()
    assert all("L:Poste01-Poste02_B" not in sol["id"] for sol in bloque["solutions"])
    assert client.get("/secours", params={**base, "delais": "L:Poste01-Poste02_B=abc"}).status_code == 400
    assert client.get("/secours", params={"instant": "2026-01-04T10:00"}).status_code == 409
    centre = client.get("/secours", params={**base, "poste": "Poste02"})
    assert centre.status_code == 200, centre.text
    assert centre.json()["probleme"]["cible"]["poste"] == "Poste02"
    assert {"postes", "deficit_mw", "hypothese"} <= set(centre.json()["hta"])
    assert client.get("/secours", params={**base, "poste": "Inconnu"}).status_code == 404


def test_constat_de_reunion_retrouve_a_une_autre_date(client):
    base = {"instant": "2027-01-04T10:00", "titre": "Consignation acceptée", "auteur": "Équipe essai",
            "texte": "Risque N-1 accepté sous surveillance.", "reunion": "2027-01-05"}
    r = client.post("/constats", data=base, files={"fichier": ("compte-rendu.txt", b"Compte rendu", "text/plain")})
    assert r.status_code == 201, r.text
    c = r.json()
    situ = client.get("/visualisation", params={"instant": "2027-01-04T10:00"}).json()
    assert c["signature"] == situ["signature"] and c["fichier_octets"] == len(b"Compte rendu")
    # la frise porte la même empreinte sur la période de cette situation
    frise = client.get("/frise", params={"debut": "2027-01-01T00:00", "fin": "2027-02-01T00:00"}).json()
    assert any(s["signature"] == c["signature"] for s in frise)
    memes = client.get("/constats", params={"signature": c["signature"]}).json()   # la base de test peut en garder d'anciens
    assert memes[0]["id"] == c["id"] and {x["signature"] for x in memes} == {c["signature"]}
    # une simulation change la situation, donc l'empreinte
    autre = client.get("/visualisation", params={"instant": "2027-01-04T10:00", "fictifs": "L:Poste01-Poste02_B"}).json()
    assert autre["signature"] != c["signature"]
    f = client.get(f"/constats/{c['id']}/fichier")
    assert f.status_code == 200 and f.content == b"Compte rendu"
    assert f.headers["content-disposition"].startswith("attachment") and f.headers["x-content-type-options"] == "nosniff"
    # modifier : nouveau texte, compte rendu retiré ; la situation (empreinte) ne change pas
    m = client.put(f"/constats/{c['id']}", data={"titre": "Consignation refusée", "auteur": "Équipe essai",
                                                 "texte": "Finalement refusée.", "retirer_fichier": "true"})
    assert m.status_code == 200, m.text
    assert m.json()["titre"] == "Consignation refusée" and m.json()["fichier_nom"] is None and m.json()["signature"] == c["signature"]
    assert client.put(f"/constats/{c['id']}", data={"titre": "x", "auteur": "y", "texte": ""}).status_code == 400
    assert client.put("/constats/999999", data={"titre": "x", "auteur": "y", "texte": "z"}).status_code == 404
    # enregistrer sur son ordinateur : le constat en Markdown
    e = client.get(f"/constats/{c['id']}/export")
    assert e.status_code == 200 and e.headers["content-disposition"].startswith("attachment")
    assert "# Consignation refusée" in e.text and "Finalement refusée." in e.text
    assert client.delete(f"/constats/{c['id']}").status_code == 204
    assert client.get(f"/constats/{c['id']}/fichier").status_code == 404


def test_constat_refuse_les_saisies_invalides(client):
    base = {"instant": "2027-01-04T10:00", "titre": "Titre", "auteur": "Équipe essai"}
    assert client.post("/constats", data=base).status_code == 400                     # ni texte ni fichier
    assert client.post("/constats", data=base, files={"fichier": ("x.exe", b"MZ", "application/octet-stream")}).status_code == 400
    assert client.post("/constats", data={**base, "texte": "x", "instant": "2030-01-01T10:00"}).status_code == 409


def test_grandeurs_electriques_pour_les_modes_de_la_carte(client):
    t = {"instant": "2027-01-04T10:00"}
    g = client.get("/grandeurs", params=t)
    assert g.status_code == 200, g.text
    g = g.json()
    situ = client.get("/visualisation", params=t).json()
    assert set(g["lignes"]) == {l["nom"] for l in situ["lignes"]} and set(g["postes"]) == {p["nom"] for p in situ["postes"]}
    en_service = [x for x in g["lignes"].values() if x["en_service"]]
    assert en_service and all(x["courant_a"] > 0 and x["charge_pct"] >= 0 for x in en_service if abs(x["p_mw"]) > 0.5)
    assert all(x["u_kv"] is None or 70 < x["u_kv"] < 110 for x in g["postes"].values())
    assert any(x["producteur"] for x in g["postes"].values())
    # une ligne en perte simulée n'a plus de transit
    perdue = next(n for n, x in g["lignes"].items() if x["en_service"])
    g2 = client.get("/grandeurs", params={**t, "pertes": f"L:{perdue}"}).json()
    assert g2["lignes"][perdue]["en_service"] is False and g2["lignes"][perdue]["p_mw"] is None
    assert client.get("/grandeurs", params={"instant": "2031-01-01T00:00"}).status_code in (409, 422)


@pytest.mark.parametrize('csv', [
    b'ligne;debut;fin\n',
    b'ligne;debut;fin\nInconnue;2027-01-04 08:00;2027-01-04 18:00\n',
])
def test_remplacer_un_planning_avec_un_fichier_sans_chantier_valide_est_refuse(client, csv):
    fenetre = {'debut': '2027-01-01T00:00', 'fin': '2035-01-01T00:00'}
    evenements = client.get('/evenements', params=fenetre).json()
    journal = client.get('/imports').json()
    periode = client.get('/periode').json()
    r = client.post('/travaux/importer?remplacer_planning=true', files={'fichier': ('invalide.csv', csv, 'text/csv')})
    assert r.status_code == 400, r.text
    assert client.get('/evenements', params=fenetre).json() == evenements
    assert client.get('/imports').json() == journal
    assert client.get('/periode').json() == periode


def test_un_chantier_identique_nest_pas_duplique_dans_le_fichier_ou_au_reimport(client):
    csv = b'ligne;debut;fin;motif\n' + b'Poste01-Poste02_B;2031-02-03 08:00;2031-02-03 18:00;Doublon fictif\n' * 2
    fichiers = {'fichier': ('doublon.csv', csv, 'text/csv')}
    premier = client.post('/travaux/importer', files=fichiers)
    assert premier.status_code == 200, premier.text
    assert premier.json()['nb_importees'] == 1
    assert premier.json()['nb_doublons'] == 1
    second = client.post('/travaux/importer', files=fichiers)
    assert second.status_code == 200, second.text
    assert second.json()['nb_importees'] == 0
    assert second.json()['nb_doublons'] == 2
    evenements = client.get('/evenements', params={'debut': '2031-02-03T00:00', 'fin': '2031-02-04T00:00'}).json()
    assert len(evenements) == 1


@pytest.mark.parametrize('path, params', [
    ('/resume', {'debut': '2027-01-01T00:00', 'jours': 0}),
    ('/travaux/conflits', {'debut': '2027-01-02T00:00', 'fin': '2027-01-01T00:00'}),
    ('/evenements', {'debut': '2027-01-02T00:00', 'fin': '2027-01-01T00:00'}),
])
def test_une_fenetre_invalide_est_refusee_par_les_outils_de_planning(client, path, params):
    r = client.get(path, params=params)
    assert r.status_code in (400, 422), r.text


def test_une_date_hors_couverture_ne_produit_pas_un_score_nul_dans_la_nouvelle_vue(client):
    import io
    from docx import Document

    params = {'instant': '2026-01-04T10:00'}
    s = client.get('/visualisation', params=params).json()
    assert s['donnees']['couvert'] is False
    assert s['robustesse']['score'] is None
    assert s['bilan_postes'] == []
    html = client.get('/rapport', params=params).text
    assert '0/100' not in html and '0 / 100' not in html
    assert 'Non déterminé : hors couverture' in html
    document = Document(io.BytesIO(client.get('/rapport', params={**params, 'format': 'docx'}).content))
    texte = ' '.join([p.text for p in document.paragraphs] + [c.text for table in document.tables for row in table.rows for c in row.cells])
    assert '0/100' not in texte and '0 / 100' not in texte
    assert 'Non déterminé : hors couverture' in texte


def test_les_statistiques_globales_respectent_la_couverture_et_les_chevauchements(client):
    from commun.db import get_engine
    from sqlalchemy import text

    hors = client.get('/statistiques', params={'debut': '2026-03-01T00:00', 'fin': '2026-04-01T00:00'}).json()
    assert hors['disponibilite_moyenne_pct'] is None
    assert all(l['disponibilite_pct'] is None for l in hors['lignes'])
    engine = get_engine()
    with engine.begin() as conn:
        id_ = conn.execute(text("INSERT INTO etats_lignes(ligne_id,etat,debut,fin,source,motif) VALUES (1,'travaux','2027-01-04 10:00','2027-01-04 16:00','prevision','Chevauchement fictif') RETURNING id")).scalar()
    try:
        params = {'debut': '2027-01-04T08:00', 'fin': '2027-01-04T18:00'}
        globales = client.get('/statistiques', params=params).json()
        ligne = next(l for l in globales['lignes'] if l['ligne_id'] == 1)
        fiche = client.get('/lignes/1/disponibilite', params=params).json()
        assert ligne['disponibilite_pct'] == fiche['disponibilite_pct'] == 0
        assert ligne['heures_indisponible'] == fiche['heures_indisponible'] == 10
    finally:
        with engine.begin() as conn:
            conn.execute(text('DELETE FROM etats_lignes WHERE id=:id'), {'id': id_})
        engine.dispose()


def test_deux_imports_simultanes_du_meme_chantier_ne_creent_quun_evenement(client):
    from concurrent.futures import ThreadPoolExecutor

    csv = b'ligne;debut;fin;motif\nPoste01-Poste02_B;2032-02-02 08:00;2032-02-02 18:00;Import simultane fictif\n'
    def importer(_):
        return client.post('/travaux/importer', files={'fichier': ('simultane.csv', csv, 'text/csv')})
    with ThreadPoolExecutor(max_workers=2) as pool:
        reponses = list(pool.map(importer, range(2)))
    assert all(r.status_code == 200 for r in reponses), [r.text for r in reponses]
    assert sorted(r.json()['nb_importees'] for r in reponses) == [0, 1]
    evenements = client.get('/evenements', params={'debut': '2032-02-02T00:00', 'fin': '2032-02-03T00:00'}).json()
    assert len(evenements) == 1


@pytest.mark.parametrize('debut, fin, evalue', [
    ('2027-01-04T08:00', '2027-01-04T18:00', True),
    ('2026-03-01T08:00', '2026-03-01T18:00', False),
    ('2025-12-31T20:00', '2026-01-01T04:00', False),
    ('2026-12-31T20:00', '2027-01-01T04:00', False),
    ('2025-12-31T20:00', '2026-01-01T00:00', True),
])
def test_la_simulation_de_chantier_signale_les_fenetres_non_entierement_couvertes(
    client, debut, fin, evalue
):
    r = client.post('/travaux/simuler', json={'ligne_id': 2, 'debut': debut, 'fin': fin})
    assert r.status_code == 200, r.text
    resultat = r.json()
    assert resultat['evalue'] is evalue
    assert isinstance(resultat['score_sans_chantier'], (int, float))
    assert isinstance(resultat['score_avec_chantier'], (int, float))
    if not evalue:
        assert 'indéterminés' in resultat['message']


def test_analyse_causale_d_une_situation_et_application_du_recours(client):
    # une date à risque du jeu de test
    frise = client.get("/frise", params={"debut": "2027-01-01T00:00", "fin": "2028-01-01T00:00"}).json()
    seg = next((s for s in frise if s["couvert"] and s["niveau"] != "vert"), None)
    if seg is None:
        pytest.skip("aucune période à risque dans le jeu de test")
    t = seg["debut"][:16]
    r = client.get("/causalite", params={"instant": t})
    assert r.status_code == 200, r.text
    r = r.json()
    total = r["total"]["charge_risque_mw"]
    assert sum(j["shapley"]["charge_risque_mw"] for j in r["joueurs"]) == pytest.approx(total, abs=0.05)
    assert r["explication"] and r["methode"]["type"] in ("exacte", "monte_carlo")
    # appliquer la correction minimale (chantiers remis en service) supprime vraiment le risque
    obj = next(o for o in r["recours"]["objectifs"] if o["cle"] == "aucun_risque")
    if obj["solutions"]:
        s = obj["solutions"][0]["ouvrages"]
        situ = client.get("/visualisation", params={"instant": t, "restitues": ",".join(s)}).json()
        assert situ["kpis"]["postes_sans_alimentation"] == 0 and situ["kpis"]["postes_menaces"] == 0
    # contraste : la même date contre le 1er janvier ; les parts expliquent l'écart
    c = client.get("/causalite", params={"instant": t, "instant_ref": "2027-01-01T00:00", "metrique": "postes_a_risque"}).json()
    ecart = c["total"]["postes_a_risque"] - c["reference_valeurs"]["postes_a_risque"]
    assert sum(j["shapley"]["postes_a_risque"] for j in c["joueurs"]) == pytest.approx(ecart, abs=0.05)
    assert client.get("/causalite", params={"instant": t, "metrique": "inconnue"}).status_code == 422


def test_responsabilite_des_ouvrages_sur_une_periode(client):
    r = client.get("/causalite/periode", params={"debut": "2027-01-01T00:00", "fin": "2027-04-01T00:00"})
    assert r.status_code == 200, r.text
    r = r.json()
    assert r["total"] == pytest.approx(sum(c["attribue"] for c in r["classement"]), rel=0.02) or len(r["classement"]) == 20
    assert all(c["decalable"] in (True, False) for c in r["classement"])
    assert client.get("/causalite/periode", params={"debut": "2027-04-01T00:00", "fin": "2027-01-01T00:00"}).status_code == 400


def test_la_limite_de_400_jours_inclut_les_heures_de_la_periode_causale(client):
    from datetime import datetime, timedelta

    debut = datetime(2027, 1, 1)
    fin = debut + timedelta(days=400, hours=1)
    r = client.get('/causalite/periode', params={'debut': debut.isoformat(), 'fin': fin.isoformat()})
    assert r.status_code == 400, r.text[:200]


def test_le_contraste_causal_conserve_les_restitutions_propres_a_chaque_scenario(client):
    instant = '2027-01-04T10:00'
    ouvrage = 'L:Poste01-Poste02_A'
    params = {'instant': instant, 'instant_ref': instant, 'restitues_ref': ouvrage}
    r = client.get('/causalite', params=params)
    assert r.status_code == 200, r.text
    contraste = r.json()
    a = client.get('/causalite', params={'instant': instant}).json()
    b = client.get('/causalite', params={'instant': instant, 'restitues': ouvrage}).json()
    assert contraste['total'] == a['total']
    assert contraste['reference_valeurs'] == b['total']
    inverse = client.get('/causalite', params={
        'instant': instant, 'restitues': ouvrage, 'instant_ref': instant,
    }).json()
    assert inverse['total'] == b['total']
    assert inverse['reference_valeurs'] == a['total']
