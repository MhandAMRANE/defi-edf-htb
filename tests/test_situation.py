"""Contrats de la situation du réseau sur une connexion factice : aucune base n'est ouverte."""

from datetime import datetime
from types import SimpleNamespace

import pytest

from backend import modele, situation

T = datetime(2027, 1, 4, 10)


class Row(SimpleNamespace):
    @property
    def _mapping(self):
        return vars(self)


class Conn:
    def __init__(self, couvert=True, annotations=()):
        self.couvert = couvert
        self.annotations = list(annotations)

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
        elif "FROM annotations" in sql:
            t = (params or {}).get("t")
            o = (params or {}).get("o")
            data = [
                a
                for a in self.annotations
                if (o is None or a["ouvrage"] == o)
                and (t is None or ((a["debut"] is None or a["debut"] <= t) and (a["fin"] is None or t < a["fin"])))
            ]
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
    config = tmp_path / "parametres.json"
    config.write_text(
        '{"alimentation": {"sources": ["P1"]}, "saisons": {"mois_hiver": [11,12,1,2,3,4]}}'
    )
    monkeypatch.setenv("HTB_CONFIG", str(config))
    situation.invalider()
    yield config
    situation.invalider()


def test_hors_couverture_ne_transforme_pas_les_inconnus_en_coupures():
    s = situation.situation(Conn(False), T, [], [])
    assert s["donnees"]["couvert"] is False
    assert s["indisponibles"] == []
    assert {l["etat"] for l in s["lignes"]} == {"inconnu"}
    assert {p["statut"] for p in s["postes"]} == {"inconnu"}
    assert s["kpis"]["postes_sans_alimentation"] is None
    assert s["risques"] == []


def test_un_secours_inconnu_ne_devient_pas_suffisant_dans_le_message():
    s = situation.situation(Conn(), T, ["L:P1-P2"], [])
    assert s["coupes"][0]["deficit_mw"] is None
    assert s["kpis"]["deficit_max_mw"] is None
    assert "inconnu" in s["message"]["action"].lower()


def test_la_frise_marque_les_segments_hors_couverture():
    f = situation.frise(Conn(False), T, datetime(2027, 1, 5), [], [])
    assert f[0]["couvert"] is False
    assert f[0]["postes_sans_alimentation"] is None


def test_les_details_hors_couverture_ne_concluent_pas_a_l_alimentation():
    detail = situation.detail_poste(Conn(False), "P2", T, [], [])
    assert detail["couvert"] is False
    assert detail["alimente"] is None
    assert detail["chemins"]["nombre"] is None


def test_la_configuration_existante_definit_sources_et_saisons():
    params = modele.lire_parametres()
    assert params["alimentation"]["sources"] == ["P1"]
    assert 4 in params["saisons"]["mois_hiver"]


def test_un_changement_de_configuration_recharge_la_topologie(config_isolee):
    a = situation.topologie(Conn())
    config_isolee.write_text('{"alimentation": {"sources": ["P2"]}}')
    b = situation.topologie(Conn())
    assert a is not b
    assert b.params["alimentation"]["sources"] == ["P2"]


def test_les_exports_conservent_inconnus_et_avertissements():
    import io
    from docx import Document
    from backend import rapport

    s = situation.situation(Conn(False), T, [], [])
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

    s = situation.situation(Conn(), T, ["L:P1-P2"], [])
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

    s = situation.situation(DoubleConn(), T, ["L:P1-P2_A"], [])
    assert s["risques"][0]["deficit_mw"] is None
    assert "inconnu" in s["message"]["probleme"].lower()


def note(ouvrage, texte, degrade=False, debut=None, fin=None, id_=1):
    return dict(id=id_, ouvrage=ouvrage, texte=texte, degrade=degrade, debut=debut, fin=fin,
                auteur="Test", cree_le=datetime(2026, 12, 1))


def test_une_ligne_degradee_reste_en_service_et_compte_dans_le_n1():
    conn = Conn(annotations=[note("L:P1-P2", "Capacité réduite", degrade=True)])
    s = situation.situation(conn, T, [], [])
    ligne = s["lignes"][0]
    assert ligne["etat"] == "degrade"
    assert [a["texte"] for a in ligne["annotations"]] == ["Capacité réduite"]
    assert s["postes"][1]["statut"] == "alimente"      # la ligne dégradée alimente toujours P2
    assert ligne["fragile_par_construction"] is True     # sa perte couperait P2 : elle reste dans l'analyse N-1
    detail = situation.detail_poste(conn, "P2", T, [], [])
    assert detail["schema"]["departs"][0]["etat_ligne"] == "degrade"


def test_une_simple_note_ne_change_pas_l_etat_mais_reste_visible():
    conn = Conn(annotations=[note("L:P1-P2", "Isolateur à surveiller"), note("P:P2", "Accès difficile", id_=2)])
    s = situation.situation(conn, T, [], [])
    assert s["lignes"][0]["etat"] == "en_service"
    assert s["lignes"][0]["annotations"][0]["texte"] == "Isolateur à surveiller"
    assert s["postes"][1]["annotations"][0]["texte"] == "Accès difficile"
    assert len(s["annotations"]) == 2


def test_une_annotation_hors_de_sa_periode_ne_s_applique_pas():
    conn = Conn(annotations=[note("L:P1-P2", "Chantier voisin", degrade=True,
                                  debut=datetime(2027, 2, 1), fin=datetime(2027, 3, 1))])
    s = situation.situation(conn, T, [], [])
    assert s["lignes"][0]["etat"] == "en_service"
    assert s["lignes"][0]["annotations"] == []
    detail = situation.detail_ligne(conn, "P1-P2", T, [], [])
    assert detail["annotations"][0]["active"] is False   # la fiche la montre quand même, comme inactive


def test_les_rapports_reprennent_les_annotations():
    from backend import rapport

    conn = Conn(annotations=[note("L:P1-P2", "Capacité <réduite>", degrade=True)])
    s = situation.situation(conn, T, [], [])
    html = rapport.en_html(s)
    assert "Annotations des utilisateurs" in html and "Capacité &lt;réduite&gt;" in html
    assert b"#00908a" in rapport.carte(s, "svg").lower()  # couleur « dégradée », distincte de l'orange N-1
