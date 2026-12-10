"""Tests des solutions de secours et du calcul électrique, sur de petits réseaux inventés (sans base)."""

from dataclasses import replace
from datetime import datetime

import pytest

from backend import electrique, secours
from tests.test_moteur import reseau

INSTANT = datetime(2027, 1, 12, 19)   # hiver, semaine 2
# Boucle P1-P2-P3-P4-P1, antenne P4-P5, ligne double P1-P6 (+ P6-P2 pour que P6 soit bouclé)
BOUCLE = ["P1-P2", "P2-P3", "P3-P4", "P4-P1", "P4-P5", "P1-P6_A", "P1-P6_B", "P6-P2"]
CONSO = {p: 10.0 for p in ("P2", "P3", "P4", "P5", "P6")}


def config(**production):
    cfg = secours.lire_config()
    cfg["production"] = {"postes": production or {"P1": 1.0}}
    return cfg


def donnees(topo, **modifs):
    carac = {n: electrique.carac_defaut(topo, n) for n in topo.lignes}
    for nom, valeurs in modifs.items():
        carac[nom] = replace(carac[nom], **valeurs)
    return secours.Donnees(carac)


def chercher(topo, hors, pertes=(), **options):
    return secours.rechercher(topo, INSTANT, frozenset(hors), frozenset(pertes), options.pop("d", None) or donnees(topo),
                              options.pop("cfg", None) or config(), **options)


# ---------------------------------------------------------------- physique
def test_les_flux_respectent_la_conservation_de_l_energie():
    topo = reseau(BOUCLE, CONSO)
    r = electrique.ecoulement(topo, frozenset(), 2, "hiver", donnees(topo).carac, config())
    assert r["converge"]
    # tout ce qui sort de P1 (la production) = consommation + pertes
    sortant = sum(v["p_mw"] if n.startswith("P1-") else 0 for n, v in r["lignes"].items()) \
        - sum(v["p_mw"] for n, v in r["lignes"].items() if n.endswith("-P1"))
    assert sortant == pytest.approx(sum(CONSO.values()) + r["pertes_mw"], abs=0.3)
    assert 0 < r["pertes_mw"] < 2
    # la tension baisse en s'éloignant de la production
    assert r["postes"]["P5"]["u_pu"] < r["postes"]["P4"]["u_pu"] < r["postes"]["P1"]["u_pu"]


def test_les_facteurs_de_report_predisent_le_flux_apres_une_perte():
    """Le report calculé par LODF doit être proche d'un calcul complet refait sans la ligne."""
    topo = reseau(BOUCLE, CONSO)
    d = donnees(topo, **{n: {"s_hiver": 5.0} for n in topo.lignes})  # capacités minuscules : tout est signalé
    avant = electrique.ecoulement(topo, frozenset(), 2, "hiver", d.carac, config())
    apres = electrique.ecoulement(topo, frozenset({"L:P2-P3"}), 2, "hiver", d.carac, config())
    prevu = next(x for x in avant["n1"] if x["ligne"] == "P3-P4")
    assert prevu["perte"] in ("P2-P3", "P4-P1", "P1-P2")
    reel = apres["lignes"]["P3-P4"]["charge_pct"]
    pires = [x["charge_pct"] for x in avant["n1"] if x["ligne"] == "P3-P4"]
    assert max(pires) >= reel * 0.85


def test_une_ligne_trop_faible_est_signalee_en_surcharge():
    topo = reseau(BOUCLE, CONSO)
    r = electrique.ecoulement(topo, frozenset(), 2, "hiver", donnees(topo, **{"P4-P5": {"s_hiver": 5.0}}).carac, config())
    assert r["lignes"]["P4-P5"]["charge_pct"] > 100


# ---------------------------------------------------------------- délais
def test_les_equipes_travaillent_en_parallele():
    plan = secours.ordonnancer([("A", 2.0), ("B", 2.0), ("C", 1.0)], equipes=2)
    assert max(a["fin_h"] for a in plan) == 3.0
    assert max(a["fin_h"] for a in secours.ordonnancer([("A", 2.0), ("B", 2.0)], equipes=1)) == 4.0


# ---------------------------------------------------------------- recherche
def test_on_restitue_la_ligne_en_travaux_pour_reconnecter_les_postes_coupes():
    topo = reseau(BOUCLE, CONSO, {"P3": (4, 3), "P4": (4, 3), "P5": (4, 3)})
    # la tempête détruit P2-P3 alors que P4-P1 est en travaux : P3, P4 et P5 sont coupés
    r = chercher(topo, {"L:P2-P3", "L:P4-P1"}, pertes={"L:P2-P3"})
    assert [c["poste"] for c in r["probleme"]["coupes"]] == ["P3", "P4", "P5"]
    meilleure = r["solutions"][0]
    assert [a["ouvrage"] for a in meilleure["actions"]] == ["L:P4-P1"]
    assert meilleure["reconnectes"] == ["P3", "P4", "P5"]
    assert meilleure["delai_h"] == secours.lire_config()["restitution_h"]["ligne"]
    assert all("L:P2-P3" not in s["id"] for s in r["solutions"])          # un ouvrage détruit n'est jamais restitué
    assert meilleure["lignes"]["P4-P1"]["role"] == "restituee"
    assert [e["type"] for e in meilleure["etapes"]][-1] in ("fin", "hta")
    # en attendant, le réseau 20 kV reprend une partie de la charge
    assert {h["poste"] for h in r["attente_hta"]} == {"P3", "P4", "P5"}
    assert r["attente_hta"][0]["deficit_mw"] == pytest.approx(6.0)


def test_un_ouvrage_non_restituable_n_est_pas_propose():
    topo = reseau(BOUCLE, CONSO)
    r = chercher(topo, {"L:P2-P3", "L:P4-P1"}, pertes={"L:P2-P3"}, bloques=frozenset({"L:P4-P1"}))
    assert r["solutions"] == []
    assert "20 kV" in r["texte"]


def test_rien_a_faire_quand_le_reseau_est_sur():
    topo = reseau(BOUCLE, CONSO)
    r = chercher(topo, set())
    assert not r["probleme"]["a_traiter"] and r["solutions"] == []


def test_en_tempete_les_deux_circuits_d_une_ligne_double_tombent_ensemble():
    topo = reseau(BOUCLE, CONSO)
    hors = {"L:P6-P2"}  # P6 ne tient plus que par la ligne double P1-P6
    assert not chercher(topo, hors)["probleme"]["a_traiter"]           # en temps normal : 2 circuits, N-1 tenu
    r = chercher(topo, hors, tempete=True)
    assert [m["poste"] for m in r["probleme"]["mode_commun"]] == ["P6"]
    assert [a["ouvrage"] for a in r["solutions"][0]["actions"]] == ["L:P6-P2"]


def test_la_solution_la_plus_rapide_passe_devant_a_gain_egal():
    topo = reseau(BOUCLE, CONSO)
    # P3 coupé : on peut restituer P2-P3 (1 h imposée) ou P3-P4 (2 h)
    r = chercher(topo, {"L:P2-P3", "L:P3-P4"}, delais={"L:P2-P3": 1.0})
    # la seule solution complète (N-1 compris) restitue les deux ; parmi les solutions à une action,
    # P3-P4 est dominée par P2-P3 (même gain, plus lente) et n'est pas proposée
    assert r["solutions"][0]["complete"] and r["solutions"][0]["nb_actions"] == 2
    simples = [s for s in r["solutions"] if s["nb_actions"] == 1]
    assert [s["id"] for s in simples] == ["L:P2-P3"] and simples[0]["delai_h"] == 1.0


def test_un_chemin_qui_ne_tient_pas_electriquement_est_signale():
    topo = reseau(BOUCLE, CONSO)
    d = donnees(topo, **{"P4-P1": {"s_hiver": 15.0}})
    r = chercher(topo, {"L:P2-P3", "L:P4-P1"}, pertes={"L:P2-P3"}, d=d)
    s = r["solutions"][0]
    assert s["surcharges"] and s["surcharges"][0]["ligne"] == "P4-P1"
    assert not s["complete"]
    assert any("P4-P1" in a for a in s["avertissements"])


# ---------------------------------------------------------------- un poste choisi, et d'où vient son électricité
def test_l_origine_de_l_electricite_remonte_jusqu_a_la_source():
    topo = reseau(BOUCLE, CONSO)
    d = donnees(topo)
    flux = electrique.ecoulement(topo, frozenset(), 2, "hiver", d.carac, config())
    o = electrique.tracer(topo, flux, "P5", d.carac)
    assert o["source_principale"] == "P1" and o["sources"][0]["part_pct"] == 100   # seule production : P1
    assert o["complet"] and o["chemin"][0]["de"] == "P1" and o["chemin"][-1] == {**o["chemin"][-1], "ligne": "P4-P5", "vers": "P5"}
    assert "Kirchhoff" in o["pourquoi"]


def test_deux_productions_se_partagent_un_poste():
    topo = reseau(BOUCLE, CONSO)
    d = donnees(topo)
    flux = electrique.ecoulement(topo, frozenset(), 2, "hiver", d.carac, config(P1=0.5, P3=0.5))
    o = electrique.tracer(topo, flux, "P2", d.carac)
    parts = {s["poste"]: s["part_pct"] for s in o["sources"]}
    assert set(parts) == {"P1", "P3"} and sum(parts.values()) == pytest.approx(100, abs=1)


def test_la_recherche_centree_sur_un_poste_ne_parle_que_de_lui():
    topo = reseau(BOUCLE, CONSO, {"P3": (4, 3), "P4": (4, 3), "P5": (4, 3)})
    r = chercher(topo, {"L:P2-P3", "L:P4-P1"}, pertes={"L:P2-P3"}, poste="P5")
    assert r["probleme"]["cible"]["statut"] == "coupe"
    s = r["solutions"][0]
    assert [a["ouvrage"] for a in s["actions"]] == ["L:P4-P1"]
    assert s["etat_cible"] == "fragile"            # réalimenté, mais P4-P5 reste une antenne
    assert s["origine"]["chemin"][-1]["vers"] == "P5"
    assert [h["poste"] for h in r["attente_hta"]] == ["P5"]
    assert "P5" in s["resume"]
    with pytest.raises(KeyError):
        chercher(topo, set(), poste="P99")


# ---------------------------------------------------------------- reprise par le réseau 20 kV (HTA)
from backend import hta, moteur  # noqa: E402

# P1 (production) alimente P2 et P3 ; P4 et P5 sont coupés (leurs lignes 90 kV sont hors service)
ETOILE = ["P1-P2", "P1-P3", "P2-P4", "P3-P5"]
COUPEES = frozenset({"L:P2-P4", "L:P3-P5"})


def lien(secours, mw, delai, km=10):
    return {"secours": secours, "hiver": mw, "ete": mw, "delai_min": delai, "telecommande": delai < 30, "distance_km": km}


def reprendre(conso, liens, **carac):
    topo = reseau(ETOILE, conso)
    d = donnees(topo, **carac)
    d.liens_hta = liens
    alim = moteur.postes_alimentes(topo, COUPEES)
    return hta.plan(topo, ["P4", "P5"], alim, COUPEES, 2, "hiver", d, config())


def test_la_reprise_20kv_partage_les_voisins_au_mieux(monkeypatch):
    # P2 ne peut plus donner que 10 MW (ses transformateurs sont presque pleins), P3 a de la marge mais est lent.
    # Servir P4 en premier par P2 (le plus rapide) laisserait P5 sans rien : l'optimum envoie P3 vers P4.
    vraie_marge = hta._marge
    monkeypatch.setattr(hta, "_marge", lambda topo, v, *a: 10.0 if v == "P2" else vraie_marge(topo, v, *a))
    r = reprendre({"P2": 5, "P3": 5, "P4": 10, "P5": 10},
                  {"P4": [lien("P2", 20, 10), lien("P3", 20, 60)], "P5": [lien("P2", 20, 10)]})
    par = {p["poste"]: {l["secours"]: l["mw"] for l in p["liens"]} for p in r["postes"]}
    assert par == {"P4": {"P3": 10.0}, "P5": {"P2": 10.0}}
    assert r["deficit_mw"] == 0


def test_la_reprise_20kv_ne_surcharge_pas_le_90kv():
    # la ligne qui alimente P3 est faible : P3 ne peut pas reprendre les 10 MW de P4 sans la surcharger
    r = reprendre({"P2": 5, "P3": 5, "P4": 10}, {"P4": [lien("P3", 20, 10)]}, **{"P1-P3": {"s_hiver": 11.0}})
    p4 = r["postes"][0]
    assert r["limitations"] and r["limitations"][0]["ligne"] == "P1-P3"
    assert 0 < p4["reprise_mw"] < 10 and p4["liens"][0]["limite"] == "lignes 90 kV"
    topo = reseau(ETOILE, {"P2": 5, "P3": 5, "P4": 10})
    d = donnees(topo, **{"P1-P3": {"s_hiver": 11.0}})
    flux = electrique.ecoulement(topo, COUPEES, 2, "hiver", d.carac, config(), {"P3": p4["reprise_mw"]})
    assert flux["lignes"]["P1-P3"]["charge_pct"] <= 100


def test_un_deficit_20kv_donne_des_propositions_et_des_paliers():
    r = reprendre({"P2": 5, "P3": 5, "P4": 10}, {"P4": [lien("P2", 6, 10), lien("P3", 2, 60)]})
    p4 = r["postes"][0]
    assert p4["reprise_mw"] == 8.0 and p4["deficit_mw"] == 2.0 and p4["part_pct"] == 80
    assert {x["type"] for x in p4["propositions"]} == {"delestage", "groupes"}
    paliers = p4["etapes"]
    assert paliers[0]["t_min"] == 10 and paliers[0]["mw"] <= 6 / 1.5 + 0.05     # appel de courant à la reprise
    assert paliers[-1]["cumul_mw"] == pytest.approx(8.0)


def test_sans_voisin_alimente_pas_de_reprise_20kv():
    r = reprendre({"P2": 5, "P3": 5, "P4": 10}, {"P4": [lien("P5", 20, 10)]})   # P5 est lui-même coupé
    assert r["postes"][0]["liens"] == [] and r["postes"][0]["deficit_mw"] == 10.0
