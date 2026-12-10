"""Contrats de visualisation sur une connexion factice : aucune base n'est ouverte."""

from datetime import datetime
from types import SimpleNamespace

import pytest

from backend import modele, visualisation

T = datetime(2027, 1, 4, 10)


class Row(SimpleNamespace):
    @property
    def _mapping(self):
        return vars(self)


class Conn:
    def __init__(self, couvert=True):
        self.couvert = couvert

    def execute(self, query, params=None):
        sql = " ".join(str(query).split())
        if "FROM couvertures" in sql:
            data = (
                [
                    dict(
                        source="prevision",
                        debut=datetime(2027, 1, 1),
                        fin=datetime(2028, 1, 1),
                        hypothese=None,
                    )
                ]
                if self.couvert
                else []
            )
        elif "FROM etat_reseau" in sql:
            data = (
                []
                if self.couvert
                else [
                    dict(nom="P1-P2", etat="inconnu", source=None, motif=None, fin=None)
                ]
            )
        elif "FROM postes" in sql:
            data = [dict(nom=f"P{i}", lat=42, lon=9 + i / 10) for i in [1, 2]]
        elif "FROM lignes l" in sql:
            data = [dict(id=1, nom="P1-P2", depart="P1", arrivee="P2")]
        elif "FROM consommations" in sql:
            data = [dict(poste="P2", semaine=1, mw=12)]
        elif "FROM reprises" in sql:
            data = []
        elif (
            "FROM contraintes" in sql
            or "FROM transits" in sql
            or "FROM etats_lignes" in sql
        ):
            data = []
        else:
            raise AssertionError(f"Requête inattendue : {sql}")
        return [Row(**r) for r in data]


@pytest.fixture(autouse=True)
def config_isolee(tmp_path, monkeypatch):
    config = tmp_path / "reseau.json"
    config.write_text(
        '{"sources": ["P1"], "mois_ete": [5,6,7,8,9,10], "equipements": [], "annotations": []}'
    )
    monkeypatch.setenv("HTB_CONFIG", str(config))
    visualisation.invalider()
    yield config
    visualisation.invalider()


def test_hors_couverture_ne_transforme_pas_les_inconnus_en_coupures():
    s = visualisation.situation(Conn(False), T, [], [])
    assert s["donnees"]["couvert"] is False
    assert s["indisponibles"] == []
    assert {l["etat"] for l in s["lignes"]} == {"inconnu"}
    assert {p["statut"] for p in s["postes"]} == {"inconnu"}
    assert s["kpis"]["postes_sans_alimentation"] is None
    assert s["risques"] == []


def test_un_secours_inconnu_ne_devient_pas_suffisant_dans_le_message():
    s = visualisation.situation(Conn(), T, ["L:P1-P2"], [])
    assert s["coupes"][0]["deficit_mw"] is None
    assert s["kpis"]["deficit_max_mw"] is None
    assert "inconnu" in s["message"]["action"].lower()


def test_la_frise_marque_les_segments_hors_couverture():
    f = visualisation.frise(Conn(False), T, datetime(2027, 1, 5), [], [])
    assert f[0]["couvert"] is False
    assert f[0]["postes_sans_alimentation"] is None


def test_les_details_hors_couverture_ne_concluent_pas_a_l_alimentation():
    detail = visualisation.detail_poste(Conn(False), "P2", T, [], [])
    assert detail["couvert"] is False
    assert detail["alimente"] is None
    assert detail["chemins"]["nombre"] is None


def test_la_configuration_existante_definit_sources_et_saisons():
    params = modele.lire_parametres()
    assert params["alimentation"]["sources"] == ["P1"]
    assert 4 in params["saisons"]["mois_hiver"]


def test_un_changement_de_configuration_recharge_la_topologie(config_isolee):
    a = visualisation.topologie(Conn())
    config_isolee.write_text('{"sources": ["P2"], "mois_ete": [6,7,8]}')
    b = visualisation.topologie(Conn())
    assert a is not b
    assert b.params["alimentation"]["sources"] == ["P2"]


def test_les_exports_conservent_inconnus_et_avertissements():
    import io
    from docx import Document
    from backend import rapport

    s = visualisation.situation(Conn(False), T, [], [])
    s["avertissements"].append("Avertissement <externe>")
    html = rapport.en_html(s)
    assert "Inconnu" in html
    assert "Avertissement &lt;externe&gt;" in html
    assert "Non déterminé : hors couverture" in html
    assert "None" not in html
    assert b"inconnu" in rapport.carte(s, "svg").lower()
    assert rapport.carte(s, "png").startswith(b"\x89PNG")
    doc = Document(io.BytesIO(rapport.en_word(s)))
    texte = " ".join(p.text for p in doc.paragraphs) + " ".join(
        c.text for t in doc.tables for r in t.rows for c in r.cells
    )
    assert "Avertissement <externe>" in texte
    assert "Inconnu" in texte
    assert "None" not in texte


def test_le_rapport_conserve_le_deficit_inconnu():
    from backend import rapport

    s = visualisation.situation(Conn(), T, ["L:P1-P2"], [])
    assert "Inconnu" in rapport.en_html(s)


def test_un_risque_n1_avec_reprise_absente_ne_somme_pas_un_deficit_nul():
    class DoubleConn(Conn):
        def execute(self, query, params=None):
            if "FROM lignes l" in str(query):
                return [
                    Row(id=i, nom=f"P1-P2_{suffixe}", depart="P1", arrivee="P2")
                    for i, suffixe in [(1, "A"), (2, "B")]
                ]
            return super().execute(query, params)

    s = visualisation.situation(DoubleConn(), T, ["L:P1-P2_A"], [])
    assert s["risques"][0]["deficit_mw"] is None
    assert "inconnu" in s["message"]["probleme"].lower()


def test_une_annotation_degradee_ne_coupe_pas_la_ligne(config_isolee):
    config_isolee.write_text(
        '{"sources":["P1"],"annotations":[{"ligne_id":1,"texte":"Capacité réduite","degrade":true}]}'
    )
    s = visualisation.situation(Conn(), T, [], [])
    assert s["lignes"][0]["etat"] == "degrade"
    assert s["lignes"][0]["annotation"] == "Capacité réduite"
    assert s["postes"][1]["statut"] == "alimente"
    detail = visualisation.detail_poste(Conn(), "P2", T, [], [])
    assert detail["schema"]["departs"][0]["etat_ligne"] == "degrade"
