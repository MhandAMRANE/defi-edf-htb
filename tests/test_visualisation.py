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
            t, o = (params or {}).get("t"), (params or {}).get("o")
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
    config = tmp_path / "reseau.json"
    config.write_text(
        '{"sources": ["P1"], "mois_ete": [5,6,7,8,9,10], "equipements": [], "annotations": []}'
    )
    monkeypatch.setenv("HTB_CONFIG", str(config))
    visualisation.invalider()
    yield config
    visualisation.invalider()


def test_seuls_les_avertissements_fondes_sur_les_donnees_sont_affiches():
    couverte = visualisation.situation(Conn(), T, [], [])
    assert couverte["avertissements"] == []
    detail = visualisation.detail_poste(Conn(), "P2", T, [], [])
    assert detail["hypothese"] == ""

    hors_couverture = visualisation.situation(Conn(False), T, [], [])
    assert hors_couverture["avertissements"] == [hors_couverture["donnees"]["libelle"]]
    sans_source = SimpleNamespace(params={"alimentation": {"sources": []}})
    assert visualisation.avertissements(sans_source, {"couvert": True, "hypotheses": ["Hypothèse métier"]}) == ["Hypothèse métier"]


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


def note(ouvrage, texte, degrade=False, debut=None, fin=None, id_=1):
    return dict(id=id_, ouvrage=ouvrage, texte=texte, degrade=degrade, debut=debut, fin=fin,
                auteur="Test", cree_le=datetime(2026, 12, 1))


def test_une_note_saisie_degrade_la_ligne_sans_la_couper():
    conn = Conn(annotations=[note("L:P1-P2", "Capacité réduite", degrade=True)])
    s = visualisation.situation(conn, T, [], [])
    ligne = s["lignes"][0]
    assert ligne["etat"] == "degrade"
    assert ligne["annotation"] == "Capacité réduite"
    assert [a["auteur"] for a in ligne["annotations"]] == ["Test"]
    assert s["postes"][1]["statut"] == "alimente"
    assert ligne["fragile_par_construction"] is True   # elle reste dans l'analyse N-1


def test_une_simple_note_reste_visible_sans_changer_l_etat():
    conn = Conn(annotations=[note("L:P1-P2", "Isolateur à surveiller"), note("P:P2", "Accès difficile", id_=2)])
    s = visualisation.situation(conn, T, [], [])
    assert s["lignes"][0]["etat"] == "en_service"
    assert s["postes"][1]["annotations"][0]["texte"] == "Accès difficile"
    assert len(s["annotations"]) == 2
    assert visualisation.detail_poste(conn, "P2", T, [], [])["annotations"][0]["texte"] == "Accès difficile"


def test_une_note_hors_de_sa_periode_ne_s_applique_pas_mais_reste_dans_la_fiche():
    conn = Conn(annotations=[note("L:P1-P2", "Chantier voisin", degrade=True,
                                  debut=datetime(2027, 2, 1), fin=datetime(2027, 3, 1))])
    s = visualisation.situation(conn, T, [], [])
    assert s["lignes"][0]["etat"] == "en_service" and s["lignes"][0]["annotations"] == []
    detail = visualisation.detail_ligne(conn, "P1-P2", T, [], [])
    assert detail["annotations"][0]["active"] is False


def test_notes_de_configuration_et_notes_saisies_se_cumulent(config_isolee):
    config_isolee.write_text(
        '{"sources":["P1"],"annotations":[{"ligne_id":1,"texte":"Note de configuration"}]}'
    )
    conn = Conn(annotations=[note("L:P1-P2", "Note saisie", degrade=True)])
    ligne = visualisation.situation(conn, T, [], [])["lignes"][0]
    assert ligne["etat"] == "degrade"
    assert {a["auteur"] for a in ligne["annotations"]} == {"Test", "configuration"}


@pytest.mark.parametrize(
    ('couvert', 'fictifs', 'score', 'postes'),
    [(True, [], 75, ['P2']), (True, ['L:P1-P2'], 0, ['P2']), (False, [], None, [])],
)
def test_le_bilan_et_la_robustesse_restituent_les_indicateurs_historiques(
    couvert, fictifs, score, postes
):
    from backend import situation as historique

    conn = Conn(couvert)
    s = visualisation.situation(conn, T, fictifs, [])
    ancien = historique.projection(visualisation.topologie(conn), s, [])
    assert s['robustesse'] == {**ancien['analyse'], 'score': ancien['analyse']['score'] if couvert else None}
    assert s['robustesse']['score'] == score
    assert [r['poste'] for r in s['bilan_postes']] == postes
    assert [r['poste'] for r in s['bilan_postes']] == [r['poste'] for r in ancien['secours']]
    for r, avant in zip(s['bilan_postes'], ancien['secours']):
        assert (r['conso_mw'], r['reprise_mw'], r['deficit_mw'], r['texte']) == (
            avant['consommation_mw'], avant['capacite_mw'], avant['deficit_mw'], avant['scenario']
        )
        assert r['isole'] == (r['poste'] in ancien['analyse']['postes_isoles'])
    if couvert and not fictifs:
        assert s['risques'] == []
        assert s['bilan_postes'], 'Le bilan comprend aussi les risques structurels du réseau complet'


def test_les_fiches_restituent_les_metadonnees_importees_du_referentiel():
    class ConnAvecReferences(Conn):
        def execute(self, query, params=None):
            lignes = super().execute(query, params)
            if "FROM postes" in str(query):
                for ligne in lignes:
                    ligne.tension_kv = 63
                    ligne.code = f"REF-{ligne.nom}"
            elif "FROM lignes l" in str(query):
                for ligne in lignes:
                    ligne.tension_kv = 225
                    ligne.code = "REF-L1"
            return lignes

    conn = ConnAvecReferences()
    poste = visualisation.detail_poste(conn, "P2", T, [], [])
    assert poste["tension_kv"] == 63
    assert poste["code"] == "REF-P2"
    assert poste["lat"] == 42
    assert poste["lon"] == 9.2
    ligne = visualisation.detail_ligne(conn, "P1-P2", T, [], [])
    assert ligne["tension_kv"] == 225
    assert ligne["code"] == "REF-L1"
    assert ligne["depart"] == "P1"
    assert ligne["arrivee"] == "P2"
