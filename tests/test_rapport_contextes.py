"""Contexte exporté : mêmes objets, filtres et données dans les deux documents."""

import io
import importlib
import json
from contextlib import nullcontext
from datetime import datetime
from types import SimpleNamespace
from xml.etree import ElementTree as ET

import pytest
from docx import Document
from fastapi.testclient import TestClient

from backend import main, rapport, visualisation
from test_exports import donnees, texte_word
from test_visualisation import Conn, Row


T = datetime(2027, 1, 4, 10)
NOUVELLES = ("fiche_selection", "consommation_selection", "transit_selection", "disponibilite_selection", "historique_selection", "planning", "hypotheses")


def module_contexte():
    return importlib.import_module("backend.rapport_contexte")


@pytest.fixture
def donnees_isolees(tmp_path, monkeypatch):
    cfg = tmp_path / "reseau.json"
    cfg.write_text('{"sources":["P1"],"mois_ete":[5,6,7,8,9,10],"equipements":[],"annotations":[]}')
    monkeypatch.setenv("HTB_CONFIG", str(cfg))
    visualisation.invalider()
    yield
    visualisation.invalider()


def test_les_rubriques_contextuelles_ne_modifient_pas_les_anciens_rapports():
    assert len(rapport.normaliser_sections()) == 12
    assert not set(NOUVELLES) & set(rapport.normaliser_sections())
    for cle in NOUVELLES:
        assert rapport.normaliser_sections([cle]) == (cle,)


@pytest.mark.parametrize("params", [
    {"sel": "autre:P1"},
    {"sel": "poste:"},
    {"focus": "JDB:P1:1"},
    {"sections": "fiche_selection"},
    {"sel": "poste:P1", "sections": "transit_selection"},
    {"sel": "ligne:P1-P2", "sections": "consommation_selection"},
    {"sections": "planning"},
    {"planning_debut": "2027-01-04T00:00"},
    {"planning_debut": "2027-01-04T00:00", "planning_fin": "2027-02-05T00:00"},
    {"planning_ids": "1,x,2"},
    {"planning_ids": "0"},
    {"planning_ids": ",1"},
    {"planning_ids": ",".join(str(i) for i in range(1, 502))},
    {"planning_etat": "invente"},
])
def test_un_contexte_invalide_est_refuse_avant_la_base(params, monkeypatch):
    class BaseInterdite:
        def connect(self):
            pytest.fail("Le contexte doit être validé avant la base")

    monkeypatch.setattr(main, "engine", BaseInterdite())
    reponse = TestClient(main.app).get("/rapport", params={"instant": T.isoformat(), **params})
    assert reponse.status_code == 400


def test_la_selection_sa_focalisation_et_son_poste_sain_sont_conserves(donnees_isolees):
    rc = module_contexte()
    conn = Conn()
    situ = visualisation.situation(conn, T, [], [])
    options = rc.preparer_options("poste:P1", "JDB:P1:1", ["fiche_selection", "schemas"])
    contexte = rc.charger_contexte(conn, situ, options, ["fiche_selection", "schemas"])
    texte = str(contexte["rubriques"]["fiche_selection"])
    assert "JDB:P1:1" in texte and "P1" in texte
    assert [p["nom"] for p in contexte["details_postes"]] == ["P1"]
    opts = rc.preparer_options("equipement:JDB:P1:1", None, ["fiche_selection"])
    equipement = rc.charger_contexte(conn, situ, opts, ["fiche_selection"])
    assert equipement["selection"]["nom"] == "JDB:P1:1"
    assert "P1" in str(equipement["rubriques"]["fiche_selection"])


def test_un_objet_absent_et_un_focus_sur_un_autre_poste_sont_refuses(donnees_isolees):
    rc = module_contexte()
    conn = Conn()
    situ = visualisation.situation(conn, T, [], [])
    for sel, focus, erreur in (("poste:P99", None, KeyError), ("poste:P1", "JDB:P2:1", ValueError)):
        options = rc.preparer_options(sel, focus, ["fiche_selection"])
        with pytest.raises(erreur):
            rc.charger_contexte(conn, situ, options, ["fiche_selection"])


def test_les_graphiques_reutilisent_le_profil_et_les_limites_du_poste(donnees_isolees):
    rc = module_contexte()
    conn = Conn()
    situ = visualisation.situation(conn, T, [], [])
    options = rc.preparer_options("poste:P2", None, ["consommation_selection"])
    contexte = rc.charger_contexte(conn, situ, options, ["consommation_selection"])
    graphe = contexte["rubriques"]["consommation_selection"]["graphe"]
    assert graphe["x"] == [1]
    assert graphe["y"] == [12]
    assert graphe["seuils"] == []


class ConnPlanning:
    def __init__(self):
        self.requetes = []

    def execute(self, query, params):
        self.requetes.append((str(query), params))
        lignes = [
            dict(id=1, ligne_id=1, nom="P1-P2", etat="travaux", debut=datetime(2027, 1, 3), fin=datetime(2027, 1, 5), source="prevision", motif="travaux <importés>"),
            dict(id=2, ligne_id=1, nom="P1-P2", etat="panne", debut=datetime(2027, 1, 4), fin=None, source="historique", motif="Autre"),
        ]
        ids = params.get("ids")
        return [Row(**l) for l in lignes if (ids is None or l["id"] in ids) and (params.get("etat") is None or l["etat"] == params["etat"])]


def test_les_identifiants_du_planning_priment_sur_la_recherche_de_ville():
    rc = module_contexte()
    conn = ConnPlanning()
    situ, _ = donnees()
    options = rc.preparer_options(None, None, ["planning"], planning_debut=datetime(2027, 1, 4), planning_fin=datetime(2027, 1, 11), planning_ids="1", planning_recherche="Ville visible uniquement dans l’interface", planning_etat="travaux")
    contexte = rc.charger_contexte(conn, situ, options, ["planning"])
    rubrique = contexte["rubriques"]["planning"]
    texte = str(rubrique)
    assert "travaux <importés>" in texte and "Autre" not in texte
    assert "03/01/2027" in texte and "05/01/2027" in texte
    assert conn.requetes[0][1]["ids"] == [1]
    assert conn.requetes[0][1]["debut"] == datetime(2027, 1, 4)
    assert conn.requetes[0][1]["fin"] == datetime(2027, 1, 11)
    assert "e.debut < :fin" in conn.requetes[0][0]
    assert "e.fin > :debut" in conn.requetes[0][0]


def test_un_planning_explicitement_vide_ne_redevient_pas_complet():
    rc = module_contexte()
    conn = ConnPlanning()
    situ, _ = donnees()
    options = rc.preparer_options(None, None, ["planning"], planning_debut=datetime(2027, 1, 4), planning_fin=datetime(2027, 1, 11), planning_ids="")
    contexte = rc.charger_contexte(conn, situ, options, ["planning"])
    assert contexte["rubriques"]["planning"]["tableaux"][0]["lignes"] == []
    assert conn.requetes == []


@pytest.mark.parametrize("format_", ["html", "word"])
def test_les_nouvelles_rubriques_sont_choisies_et_les_textes_echappes(format_, monkeypatch):
    rc = module_contexte()
    situ, details = donnees()
    contexte = {"rubriques": {
        "fiche_selection": {"notes": ["Équipement JDB:P1:1 <sélectionné>"], "tableaux": [{"entetes": ["Champ", "Valeur"], "lignes": [["Nom", "<script>ouvrage</script>"]], "largeurs": [4, 13]}]},
        "consommation_selection": {"notes": ["Profil de référence hors simulation"], "graphe": {"x": [1, 2, 3], "y": [12, None, 18], "etiquettes": ["S1", "S2", "S3"], "unite": "MW", "seuils": [], "caption": "Profil sélectionné"}},
    }}
    if format_ == "html":
        texte = rapport.en_html(situ, details, sections=["fiche_selection", "consommation_selection"], contexte=contexte)
        assert "&lt;script&gt;ouvrage&lt;/script&gt;" in texte
        assert "<script>ouvrage</script>" not in texte
        assert "Profil sélectionné" in texte
    else:
        texte, doc = texte_word(rapport.en_word(situ, details, sections=["fiche_selection", "consommation_selection"], contexte=contexte))
        assert "<script>ouvrage</script>" in texte
        assert len(doc.inline_shapes) == 1
    assert "Équipement JDB:P1:1" in texte
    assert "État détaillé des lignes" not in texte

    def dessin_interdit(*args, **kwargs):
        pytest.fail("Un graphique décoché ne doit pas être dessiné")

    monkeypatch.setattr(rc, "dessiner_graphique", dessin_interdit)
    if format_ == "html":
        rapport.en_html(situ, details, sections=["fiche_selection"], contexte=contexte)
    else:
        rapport.en_word(situ, details, sections=["fiche_selection"], contexte=contexte)


def test_les_valeurs_manquantes_coupent_la_courbe():
    rc = module_contexte()
    graphe = {"x": [1, 2, 3, 4, 5], "y": [12, 14, None, 18, 19], "etiquettes": ["1", "2", "3", "4", "5"], "unite": "MW", "seuils": [], "caption": "Série incomplète"}
    svg = ET.fromstring(rc.dessiner_graphique(graphe, "svg"))
    groupe = next(e for e in svg.iter() if e.get("id") == "serie-selection")
    trace = groupe.find("{http://www.w3.org/2000/svg}path")
    assert trace.get("d").count("M") == 2
    assert rc.dessiner_graphique(graphe, "png").startswith(b"\x89PNG")


@pytest.mark.parametrize("format_", ["html", "docx"])
def test_http_reconstruit_le_meme_objet_avec_sa_simulation_et_son_focus(format_, donnees_isolees, monkeypatch):
    class BaseFictive:
        def connect(self):
            return nullcontext(Conn())

    monkeypatch.setattr(main, "engine", BaseFictive())
    reponse = TestClient(main.app).get("/rapport", params={
        "instant": T.isoformat(), "sel": "poste:P2", "focus": "JDB:P2:1",
        "fictifs": "JDB:P2:1", "sections": "fiche_selection,consommation_selection,schemas", "format": format_,
    })
    assert reponse.status_code == 200, reponse.text[:200]
    if format_ == "html":
        texte = reponse.text
        assert 'id="consommation_selection"' in texte
    else:
        texte, doc = texte_word(reponse.content)
        assert len(doc.inline_shapes) >= 2
    assert "JDB:P2:1" in texte
    assert "Consignation simulée" in texte
    assert "12 MW" in texte
    assert "Consommation du poste sélectionné" in texte


def test_http_un_objet_absent_ne_disparait_pas_silencieusement(donnees_isolees, monkeypatch):
    class BaseFictive:
        def connect(self):
            return nullcontext(Conn())

    monkeypatch.setattr(main, "engine", BaseFictive())
    reponse = TestClient(main.app).get("/rapport", params={"instant": T.isoformat(), "sel": "poste:P99", "sections": "fiche_selection"})
    assert reponse.status_code == 404
    assert "P99" in reponse.json()["detail"]


def test_les_hypotheses_exportees_sont_les_parametres_actifs(donnees_isolees):
    rc = module_contexte()
    conn = Conn()
    situ = visualisation.situation(conn, T, [], [])
    options = rc.preparer_options(None, None, ["hypotheses"])
    contexte = rc.charger_contexte(conn, situ, options, ["hypotheses"])
    lignes = dict(contexte["rubriques"]["hypotheses"]["tableaux"][0]["lignes"])
    assert lignes["alimentation.sources"] == '["P1"]'
    assert lignes["saisons.mois_hiver"] == '[1, 2, 3, 4, 11, 12]'


def test_disponibilite_et_historique_conservent_les_bornes_et_les_inconnus(donnees_isolees):
    rc = module_contexte()

    class ConnHistorique(Conn):
        def execute(self, query, params=None):
            sql = str(query)
            if "min(debut) AS d" in sql:
                return [Row(d=datetime(2025, 1, 1), f=datetime(2026, 1, 1))]
            if "WITH mois AS" in sql:
                assert params["d"] == datetime(2025, 1, 1)
                assert params["f"] == datetime(2026, 1, 1)
                return [Row(mois="2025-01", heures=744, heures_couvertes=744, heures_indisponibles=0), Row(mois="2025-02", heures=672, heures_couvertes=0, heures_indisponibles=0)]
            if "debut <= now()" in sql or "debut > now()" in sql:
                return []
            if "SELECT etat, debut, fin, source, motif FROM etats_lignes" in sql:
                return [Row(etat="travaux", debut=datetime(2025, 1, 4), fin=datetime(2025, 1, 5), source="historique", motif="Remplacement")]
            return super().execute(query, params)

    conn = ConnHistorique()
    situ = visualisation.situation(conn, T, [], [])
    choix = ["disponibilite_selection", "historique_selection"]
    options = rc.preparer_options("ligne:P1-P2", None, choix)
    contexte = rc.charger_contexte(conn, situ, options, choix)
    dispo = contexte["rubriques"]["disponibilite_selection"]
    assert dispo["graphe"]["y"] == [100, None]
    assert "01/01/2025" in str(dispo["notes"]) and "01/01/2026" in str(dispo["notes"])
    assert "hors simulation" in str(dispo["notes"])
    assert "Remplacement" in str(contexte["rubriques"]["historique_selection"])


def test_http_transmet_le_scenario_complet_au_contexte(donnees_isolees, monkeypatch):
    rc = module_contexte()
    appels = []
    charger = rc.charger_contexte

    class BaseFictive:
        def connect(self):
            return nullcontext(Conn())

    def capturer(conn, situ, options, sections, **scenario):
        appels.append((options["selection"], options["focus"], scenario, visualisation.RESTITUES.get()))
        return charger(conn, situ, options, sections, **scenario)

    monkeypatch.setattr(main, "engine", BaseFictive())
    monkeypatch.setattr(rc, "charger_contexte", capturer)
    reponse = TestClient(main.app).get("/rapport", params={
        "instant": T.isoformat(), "sel": "poste:P2", "focus": "JDB:P2:1", "sections": "fiche_selection",
        "fictifs": "JDB:P1:1", "pertes": "JDB:P2:1", "restitues": "L:P1-P2",
        "consignations": json.dumps([{"id": "DJL:P2:P1-P2", "debut": "2027-01-04T08:00", "fin": "2027-01-04T18:00"}]),
    })
    assert reponse.status_code == 200, reponse.text
    selection, focus, scenario, restitues = appels[0]
    assert selection == {"type": "poste", "nom": "P2"}
    assert focus == "JDB:P2:1"
    assert scenario["fictifs"] == ["JDB:P1:1"]
    assert scenario["pertes"] == ["JDB:P2:1"]
    assert scenario["consignations"][0].id == "DJL:P2:P1-P2"
    assert restitues == frozenset({"L:P1-P2"})


def test_les_graphiques_mw_gardent_une_base_zero_sans_masquer_les_transits_negatifs(monkeypatch):
    rc = module_contexte()
    limites = []

    def relever(fig, format_):
        limites.append(fig.axes[0].get_ylim())
        return b"figure"

    monkeypatch.setattr(rc.sous_schemas, "en_image", relever)
    for valeurs in ([12, 14], [-3, 4]):
        rc.dessiner_graphique({"x": [1, 2], "y": valeurs, "etiquettes": ["1", "2"], "unite": "MW", "seuils": [], "caption": "Transit"})
    assert limites[0][0] == 0
    assert limites[1][0] < -3
