from datetime import datetime
import pytest
from backend.situation import evaluer

T = datetime(2027, 1, 4, 10)


@pytest.fixture
def reseau():
    return {
        "postes": [
            {"id": i, "nom": f"P{i}", "longitude": 9 + i * 0.1, "latitude": 42}
            for i in [1, 2, 3]
        ],
        "lignes": [
            {
                "id": i,
                "nom": n,
                "poste_depart_id": a,
                "poste_arrivee_id": b,
                "etat": "en_service",
            }
            for i, n, a, b in [
                (1, "P1-P2_A", 1, 2),
                (2, "P1-P2_B", 1, 2),
                (3, "P2-P3", 2, 3),
            ]
        ],
        "sources": ["P1"],
        "equipements": [],
        "contraintes": [],
        "transits": [],
        "consommations": [{"poste_id": 3, "semaine": 1, "mw": 20}],
        "reprises": [{"poste_id": 3, "limite_hiver": 15, "limite_ete": 10}],
        "couvert": True,
        "mois_ete": [5, 6, 7, 8, 9, 10],
    }


def test_une_seule_ligne_parallele_consignee_cree_un_risque(reseau):
    s = evaluer(reseau, T, [{"type": "ligne", "id": "1"}])
    c = next(c for c in s["analyse"]["contingences"] if c["ouvrage"]["id"] == "2")
    assert c["postes_perdus"] == ["P2", "P3"]
    assert "P2" in s["analyse"]["postes_a_risque"]
    assert s["chemins"][1]["lignes"] == [2]


def test_les_deux_circuits_restant_disponibles_resistent_a_une_perte(reseau):
    s = evaluer(reseau, T)
    assert s["analyse"]["postes_a_risque"] == ["P3"]
    assert not any(
        c["ouvrage"]["id"] in ["1", "2"] for c in s["analyse"]["contingences"]
    )


def test_une_consignation_se_termine_a_sa_borne_exclue(reseau):
    s = evaluer(
        reseau,
        T,
        [
            {
                "type": "ligne",
                "id": "1",
                "debut": "2027-01-04T08:00",
                "fin": "2027-01-04T10:00",
            }
        ],
    )
    assert s["lignes"][0]["etat"] == "en_service"


def test_un_secours_partiel_affiche_un_deficit(reseau):
    s = evaluer(reseau, T, [{"type": "ligne", "id": "3"}])
    r = next(r for r in s["secours"] if r["poste"] == "P3")
    assert (r["semaine"], r["saison"], r["deficit_mw"], r["statut"]) == (
        1,
        "hiver",
        5,
        "partiel",
    )


def test_un_jeu_de_barres_coupe_les_liaisons_du_poste(reseau):
    reseau["equipements"] = [
        {"id": "JB2", "nom": "JB P2", "type": "jeu_barres", "poste": "P2"}
    ]
    s = evaluer(reseau, T, [{"type": "equipement", "id": "JB2"}])
    assert s["analyse"]["postes_isoles"] == ["P2", "P3"]


def test_la_perte_du_dernier_transformateur_coupe_la_desserte(reseau):
    reseau["equipements"] = [
        {"id": "TR3", "nom": "TR P3", "type": "transformateur", "poste": "P3"},
        {
            "id": "DJ3",
            "nom": "DJ TR3",
            "type": "disjoncteur_transformateur",
            "poste": "P3",
            "transformateur": "TR3",
        },
    ]
    s = evaluer(reseau, T, [{"type": "equipement", "id": "DJ3"}])
    assert "P3" in s["analyse"]["postes_isoles"]


def test_une_source_dans_un_petit_composant_reste_la_reference(reseau):
    s = evaluer(reseau, T, [{"type": "ligne", "id": "1"}, {"type": "ligne", "id": "2"}])
    assert s["analyse"]["postes_isoles"] == ["P2", "P3"]


def test_pas_de_donnee_ne_signifie_pas_tout_disponible(reseau):
    reseau["couvert"] = False
    s = evaluer(reseau, T)
    assert all(l["etat"] == "inconnu" for l in s["lignes"])
    assert s["analyse"]["conclusion"] == "indeterminee"


def test_un_ouvrage_inconnu_est_refuse(reseau):
    with pytest.raises(ValueError, match="inconnu"):
        evaluer(reseau, T, [{"type": "ligne", "id": "999"}])


def test_une_absence_de_donnees_de_secours_reste_inconnue(reseau):
    reseau["consommations"] = []
    s = evaluer(reseau, T, [{"type": "ligne", "id": "3"}])
    assert s["secours"][0]["statut"] == "inconnu"
    assert s["secours"][0]["deficit_mw"] is None


def test_la_limite_ete_est_selectionnee_par_la_date(reseau):
    date = datetime(2027, 6, 7, 10)
    reseau["consommations"] = [
        {"poste_id": 3, "semaine": date.isocalendar().week, "mw": 20}
    ]
    s = evaluer(reseau, date, [{"type": "ligne", "id": "3"}])
    assert s["secours"][0]["capacite_mw"] == 10
    assert s["secours"][0]["deficit_mw"] == 10


def test_le_rapport_echappe_les_textes_externes(reseau):
    from backend.rapport import en_html

    reseau["contraintes"] = [{"ligne_id": 3, "texte": "<script>alert(1)</script>"}]
    scenario = evaluer(reseau, T, [{"type": "ligne", "id": "3"}])
    html = en_html(scenario["_visuel"])
    assert "<script>" not in html
    assert "&lt;script&gt;" in html


def test_une_capacite_non_finie_nest_pas_un_secours_suffisant(reseau):
    reseau["reprises"][0]["limite_hiver"] = float("nan")
    s = evaluer(reseau, T, [{"type": "ligne", "id": "3"}])
    assert s["secours"][0]["statut"] == "inconnu"
