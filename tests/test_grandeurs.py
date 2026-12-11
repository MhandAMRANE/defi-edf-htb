"""Grandeurs calculées : une coupure totale conserve la demande, sans inventer des flux."""

from datetime import datetime

from backend import electrique, grandeurs, secours
from tests.test_moteur import reseau


def reseau_hors_tension(conso):
    topo = reseau(["P1-P2"], conso)
    topo.params = {**topo.params, "alimentation": {"sources": ["P1"]}}
    d = secours.Donnees({n: electrique.carac_defaut(topo, n) for n in topo.lignes})
    cfg = secours.lire_config()
    cfg["production"] = {"postes": {"P1": 1.0}}
    hors = frozenset(topo.postes["P1"].jeux_de_barres)
    return grandeurs.calculer(topo, datetime(2027, 1, 12), hors, d, cfg)


def test_un_reseau_entierement_hors_tension_ne_produit_pas_de_flux_fictifs():
    r = reseau_hors_tension({"P2": 10})
    assert r["postes"]["P2"]["conso_mw"] == 10  # demande de la semaine, encore connue
    assert r["resume"]["conso_mw"] == r["resume"]["production_mw"] == r["resume"]["pertes_mw"] == 0
    assert all(p["u_kv"] is None and p["production_mw"] == 0 for p in r["postes"].values())
    assert all(not l["en_service"] and l["p_mw"] is None for l in r["lignes"].values())
    assert r["resume"]["tension_min_kv"] is None
    assert r["resume"]["charge_max_pct"] is None


def test_une_demande_inconnue_reste_inconnue_apres_une_coupure_totale():
    r = reseau_hors_tension({})
    assert r["postes"]["P2"]["conso_mw"] is None
