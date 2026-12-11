"""Plans HTA sur des réseaux fictifs : capacités réellement disponibles et charge reportée."""

from dataclasses import replace

import pytest

from backend import electrique, hta, moteur, secours
from tests.test_moteur import reseau


def scenario(conso, coupures=(), capacite_ligne=None):
    topo = reseau(["P1-P2", "P2-P4", "P2-P5"], conso)
    cfg = secours.lire_config()
    cfg["production"] = {"postes": {"P1": 1.0}}
    carac = {n: electrique.carac_defaut(topo, n) for n in topo.lignes}
    if capacite_ligne is not None:
        carac["P1-P2"] = replace(carac["P1-P2"], s_hiver=capacite_ligne)
    d = secours.Donnees(carac)
    d.liens_hta = {p: [{"secours": "P2", "hiver": 20, "ete": 20, "delai_min": 10,
                        "telecommande": True, "distance_km": 1}]
                  for p in ("P4", "P5")}
    hors = frozenset({"L:P2-P4", "L:P2-P5", *coupures})
    return topo, cfg, d, hors


def plan(topo, cfg, d, hors):
    return hta.plan(topo, ["P4", "P5"], moteur.postes_alimentes(topo, hors), hors, 2, "hiver", d, cfg)


@pytest.mark.parametrize("organe", ["id", "disjoncteur"])
def test_un_transformateur_indisponible_ne_donne_pas_de_marge_au_voisin(organe):
    topo, cfg, d, hors = scenario({"P2": 15, "P4": 15})
    tr = topo.postes["P2"].transformateurs[0]
    hors |= {getattr(tr, organe)}
    r = plan(topo, cfg, d, hors)
    disponible = topo.postes["P2"].transformateurs[1].puissance_mva * .95 * 1.2 - 15
    assert r["reprise_mw"] <= disponible + 1e-6


def test_une_reprise_n_aggrave_pas_une_ligne_deja_surchargee():
    topo, cfg, d, hors = scenario({"P2": 15, "P4": 15}, capacite_ligne=10)
    avant = electrique.ecoulement(topo, hors, 2, "hiver", d.carac, cfg)
    r = plan(topo, cfg, d, hors)
    apres = electrique.ecoulement(topo, hors, 2, "hiver", d.carac, cfg, {"P2": r["reprise_mw"]})
    assert avant["lignes"]["P1-P2"]["charge_pct"] > 100
    assert apres["lignes"]["P1-P2"]["charge_pct"] <= avant["lignes"]["P1-P2"]["charge_pct"]


def test_la_marge_d_un_voisin_est_partagee_entre_tous_les_postes_coupes():
    topo, cfg, d, hors = scenario({"P2": 10, "P4": 10, "P5": 10})
    for t in topo.postes["P2"].transformateurs:
        t.puissance_mva = 10
    r = plan(topo, cfg, d, hors)
    marge = 20 * .95 * 1.2 - 10
    assert r["reprise_mw"] == pytest.approx(marge)
    # Les paliers des deux cibles ne peuvent pas réserver deux fois la marge du même voisin.
    assert sum(l["capacite_mw"] for p in r["postes"] for l in p["liens"]) <= marge + 1e-6


def test_chaque_palier_respecte_l_appel_de_courant_et_les_liaisons_deja_manoeuvrees():
    cfg = secours.lire_config()
    liens = [{"capacite_mw": 6, "delai_min": 10}, {"capacite_mw": 2, "delai_min": 60}]
    etapes = hta._paliers(liens, 8, cfg)
    remis = 0
    for e in etapes:
        disponible = sum(l["capacite_mw"] for l in liens if l["delai_min"] <= e["t_min"])
        assert remis + e["mw"] * cfg["hta"]["reprise_a_froid_facteur"] <= disponible + 1e-6
        remis = e["cumul_mw"]
    assert remis == pytest.approx(8)


def test_les_paliers_attendent_une_liaison_tardive_pour_terminer_la_reprise():
    cfg = secours.lire_config()
    etapes = hta._paliers([{"capacite_mw": 1, "delai_min": 10},
                           {"capacite_mw": 7, "delai_min": 1000}], 8, cfg)
    assert etapes[-1]["t_min"] >= 1000
    assert etapes[-1]["cumul_mw"] == pytest.approx(8)
