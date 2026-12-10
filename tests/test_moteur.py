"""Tests du moteur d'analyse sur de petits réseaux inventés (pas besoin de base de données).

Lancer :  .venv/bin/pytest -q
"""

from datetime import datetime
import pytest

from backend import modele, moteur

PARAMS = {
    "alimentation": {"sources": []},
    "analyse_n1": {"types_ouvrages": ["ligne", "disjoncteur_transfo"]},
    "saisons": {"mois_hiver": [11, 12, 1, 2, 3]},
    "modele_postes": {
        "nb_lignes_pour_double_jeu_de_barres": 3,
        "transformateurs_par_poste": 2,
        "puissances_transformateurs_mva": [20, 36, 40],
    },
}


def reseau(
    lignes: list[str],
    conso: dict[str, float] | None = None,
    reprises: dict[str, tuple] | None = None,
):
    """Construit un réseau à partir de noms de lignes « A-B » (suffixe _A/_B pour un double circuit)."""
    postes = sorted({p for l in lignes for p in l.split("_")[0].split("-")})
    conso = conso or {}
    return modele.construire(
        [{"nom": p, "lat": 42 + i / 10, "lon": 9} for i, p in enumerate(postes)],
        [
            {
                "id": i,
                "nom": l,
                "depart": l.split("_")[0].split("-")[0],
                "arrivee": l.split("_")[0].split("-")[1],
            }
            for i, l in enumerate(lignes)
        ],
        [
            {"poste": p, "semaine": s, "mw": v}
            for p, v in conso.items()
            for s in range(1, 53)
        ],
        [
            {"poste": p, "limite_hiver": h, "limite_ete": e}
            for p, (h, e) in (reprises or {}).items()
        ],
        PARAMS,
    )


# Une boucle de 4 postes P1-P2-P3-P4 + une antenne P4-P5 + un double circuit P1-P6
BOUCLE = ["P1-P2", "P2-P3", "P3-P4", "P4-P1", "P4-P5", "P1-P6_A", "P1-P6_B"]


def test_reseau_complet_tout_est_alimente():
    topo = reseau(BOUCLE)
    assert moteur.postes_alimentes(topo, frozenset()) == frozenset(
        {"P1", "P2", "P3", "P4", "P5", "P6"}
    )


def test_seule_l_antenne_est_une_fragilite_structurelle():
    topo = reseau(BOUCLE)
    assert moteur.risques_structurels(topo) == {"L:P4-P5": frozenset({"P5"})}


def test_perdre_l_antenne_coupe_le_poste():
    topo = reseau(BOUCLE)
    assert "P5" not in moteur.postes_alimentes(topo, frozenset({"L:P4-P5"}))


def test_consigner_un_circuit_d_une_ligne_double_cree_un_risque():
    """Le bug de l'ancienne version : un graphe simple fusionnait _A et _B et ne voyait pas ce risque."""
    topo = reseau(BOUCLE)
    risques = moteur.risques_nouveaux(topo, frozenset({"L:P1-P6_A"}))
    assert risques == {"L:P1-P6_B": frozenset({"P6"})}


def test_ouvrir_la_boucle_rend_ses_lignes_critiques():
    topo = reseau(BOUCLE)
    risques = moteur.risques_nouveaux(topo, frozenset({"L:P2-P3"}))
    # la boucle devient une chaîne P2-P1-P4-P3 : chacune de ses lignes coupe désormais quelque chose
    assert set(risques) == {"L:P1-P2", "L:P4-P1", "L:P3-P4"}
    assert risques["L:P3-P4"] == frozenset({"P3"})


def test_un_disjoncteur_de_ligne_ouvert_equivaut_a_la_ligne_hors_service():
    topo = reseau(BOUCLE)
    assert moteur.postes_alimentes(
        topo, frozenset({"DJL:P5:P4-P5"})
    ) == moteur.postes_alimentes(topo, frozenset({"L:P4-P5"}))


def test_jeu_de_barres_et_couplage():
    """P1 a 4 lignes donc 2 jeux de barres reliés par un couplage : perdre un jeu de barres ne coupe pas P1."""
    topo = reseau(BOUCLE)
    assert len(topo.postes["P1"].jeux_de_barres) == 2
    assert "P1" in moteur.postes_alimentes(topo, frozenset({"JDB:P1:1"}))


def test_transformateurs_alimentent_le_poste():
    topo = reseau(BOUCLE, conso={"P2": 10})
    tr = topo.postes["P2"].transformateurs
    assert len(tr) == 2 and tr[0].puissance_mva == 20
    deux = frozenset(t.disjoncteur for t in tr)
    assert "P2" not in moteur.postes_alimentes(topo, deux)
    # avec un transformateur consigné, la perte de l'autre coupe le poste
    risques = moteur.risques_nouveaux(topo, frozenset({tr[0].disjoncteur}))
    assert risques == {tr[1].disjoncteur: frozenset({"P2"})}


def test_reprise_total_partiel():
    topo = reseau(
        BOUCLE, conso={"P5": 12, "P3": 5}, reprises={"P5": (8, 6), "P3": (10, 10)}
    )
    hiver = datetime(2027, 1, 15)
    semaine, saison = moteur.semaine_et_saison(hiver, topo.params)
    assert saison == "hiver"
    r = moteur.reprise_poste(topo, "P5", semaine, saison)
    assert (r["statut"], r["deficit_mw"]) == ("partiel", 4.0)
    assert moteur.reprise_poste(topo, "P3", semaine, saison)["statut"] == "total"
    assert moteur.semaine_et_saison(datetime(2027, 7, 1), topo.params)[1] == "ete"


def test_chemins_independants():
    topo = reseau(BOUCLE)
    assert moteur.chemins(topo, frozenset(), "P3")["nombre"] == 2  # par P2 et par P4
    assert moteur.chemins(topo, frozenset(), "P5")["nombre"] == 1  # antenne
    assert moteur.chemins(topo, frozenset({"L:P2-P3"}), "P3")["nombre"] == 1


def test_sans_source_la_reference_ne_change_pas_de_cote_apres_coupure():
    topo = reseau(["P1-P2", "P2-P3", "P3-P4"])
    assert moteur.postes_alimentes(topo, frozenset({"L:P1-P2"})) == frozenset({"P1"})


def test_une_source_inconnue_est_refusee():
    topo = reseau(BOUCLE)
    topo.params = {**topo.params, "alimentation": {"sources": ["ABSENT"]}}
    with pytest.raises(ValueError, match="Source inconnue"):
        moteur.postes_alimentes(topo, frozenset())


def test_une_source_declaree_dans_un_petit_composant_reste_la_reference():
    topo = reseau(["P1-P2", "P2-P3", "P3-P4"])
    topo.params = {**topo.params, "alimentation": {"sources": ["P4"]}}
    assert moteur.postes_alimentes(topo, frozenset({"L:P3-P4"})) == frozenset({"P4"})


def test_une_consommation_manquante_reste_inconnue():
    topo = reseau(["P1-P2"], reprises={"P2": (10, 10)})
    assert moteur.reprise_poste(topo, "P2", 1, "hiver")["statut"] == "inconnu"


def test_une_reprise_non_finie_reste_inconnue():
    topo = reseau(["P1-P2"], conso={"P2": 10}, reprises={"P2": (float("inf"), 10)})
    r = moteur.reprise_poste(topo, "P2", 1, "hiver")
    assert r["deficit_mw"] is None
    assert r["statut"] == "inconnu"


def test_une_semaine_absente_n_emprunte_pas_la_consommation_precedente():
    topo = reseau(["P1-P2"], conso={"P2": 10}, reprises={"P2": (10, 10)})
    semaine, _ = moteur.semaine_et_saison(datetime(2027, 1, 1), topo.params)
    assert moteur.reprise_poste(topo, "P2", semaine, "hiver")["deficit_mw"] is None
