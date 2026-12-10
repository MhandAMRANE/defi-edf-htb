"""Tests de l'analyse causale : les propriétés mathématiques de Shapley, puis des cas de réseau inventés
dont on connaît la bonne réponse (pas besoin de base de données)."""
from itertools import permutations
from math import factorial

import numpy as np
import pytest

from backend import causal, moteur
from tests.test_moteur import reseau

# ---------------------------------------------------------------- mathématiques


def shapley_par_les_ordres(v, n):
    """Définition directe : contribution marginale moyenne sur les n! ordres d'arrivée."""
    phi = np.zeros(n)
    for ordre in permutations(range(n)):
        m = 0
        for i in ordre:
            phi[i] += v[m | 1 << i] - v[m]
            m |= 1 << i
    return phi / factorial(n)


@pytest.mark.parametrize("graine", range(5))
def test_shapley_exact_egale_la_definition_et_somme_au_total(graine):
    rng = np.random.default_rng(graine)
    n = 4
    v = rng.uniform(0, 10, 1 << n)
    v[0] = 0
    phi = causal.shapley_exact(v, n)
    assert np.allclose(phi, shapley_par_les_ordres(v, n))
    assert phi.sum() == pytest.approx(v[-1] - v[0])          # efficacité : les parts font le total


def test_interaction_positive_pour_un_et_negative_pour_un_ou():
    # « ET » : le risque n'existe que si les deux sont absents (cumul) ; « OU » : l'un ou l'autre suffit
    et = np.array([0, 0, 0, 1.0])
    ou = np.array([0, 1.0, 1.0, 1.0])
    assert causal.interactions_exactes(et, 2)[0, 1] == pytest.approx(1)
    assert causal.interactions_exactes(ou, 2)[0, 1] == pytest.approx(-1)
    assert np.allclose(causal.shapley_exact(et, 2), [0.5, 0.5])  # symétrie


# ---------------------------------------------------------------- réseaux inventés
# Une boucle P1-P2-P3-P4 + une antenne P4-P5 + un double circuit P1-P6
BOUCLE = ["P1-P2", "P2-P3", "P3-P4", "P4-P1", "P4-P5", "P1-P6_A", "P1-P6_B"]
CONSO = {"P1": 10, "P2": 20, "P3": 30, "P4": 40, "P5": 5, "P6": 6}
SEM = (3, "hiver")


def analyse(lignes, hors, natures=None):
    topo = reseau(lignes, CONSO)
    natures = natures or {}
    joueurs = [causal.Joueur(i, natures.get(i, "travaux"), i) for i in sorted(hors)]
    jeu = causal.Jeu(topo, frozenset(), joueurs, (SEM, SEM))
    return causal.analyser(topo, jeu, "charge_risque_mw", {"mode": "absolu", "instant": None, "reference": None,
                                                           "semaine": 3, "saison": "hiver"})


def joueur(r, i):
    return next(j for j in r["joueurs"] if j["id"] == i)


def test_ouvrage_sans_effet_a_une_part_nulle():
    r = analyse(BOUCLE, {"L:P1-P6_A", "L:P2-P3"})
    # le circuit A expose P6 ; la boucle ouverte expose P2, P3... indépendamment : pas d'interaction
    assert sum(j["shapley"]["charge_risque_mw"] for j in r["joueurs"]) == pytest.approx(r["total"]["charge_risque_mw"])
    assert joueur(r, "L:P1-P6_A")["shapley"]["charge_risque_mw"] == pytest.approx(6)
    assert all(abs(i["valeur"]) < 1e-6 for i in r["interactions"]) or not r["interactions"]


def test_deux_circuits_coupes_ensemble_creent_la_coupure_par_cumul():
    r = analyse(BOUCLE, {"L:P1-P6_A", "L:P1-P6_B"})
    assert r["postes_coupes"] == ["P6"]
    # chacun seul expose P6 (N-1), ensemble ils le coupent : même charge -> redondance sur la charge à risque
    a, b = joueur(r, "L:P1-P6_A"), joueur(r, "L:P1-P6_B")
    assert a["shapley"]["charge_risque_mw"] == pytest.approx(b["shapley"]["charge_risque_mw"]) == pytest.approx(3)
    # mais pour la COUPURE c'est un cumul : aucun des deux ne coupe seul
    assert a["shapley"]["postes_coupes"] == pytest.approx(0.5) and a["seul"]["postes_coupes"] == 0
    assert r["causes_minimales"] == [["L:P1-P6_A"], ["L:P1-P6_B"]]


def test_le_recours_minimal_supprime_vraiment_le_risque():
    hors = {"L:P1-P6_A", "L:P2-P3", "L:P3-P4"}
    r = analyse(BOUCLE, hors)
    obj = next(o for o in r["recours"]["objectifs"] if o["cle"] == "aucun_risque")
    topo = reseau(BOUCLE, CONSO)
    for s in obj["solutions"]:
        reste = frozenset(hors - set(s["ouvrages"]))
        assert not causal.evaluer(topo, reste, *SEM).a_risque
        # minimal : retirer un ouvrage de moins ne suffit plus
        for i in s["ouvrages"]:
            assert causal.evaluer(topo, reste | {i}, *SEM).a_risque
    courbe = r["recours"]["courbe"]
    assert courbe[0]["restant"] == r["total"]["charge_risque_mw"] and courbe[-1]["restant"] == 0
    assert all(a["restant"] >= b["restant"] for a, b in zip(courbe, courbe[1:]))


def test_une_panne_ne_fait_pas_partie_du_recours():
    r = analyse(BOUCLE, {"L:P1-P6_A", "L:P2-P3"}, natures={"L:P1-P6_A": "panne"})
    assert r["recours"]["decalables"] == ["L:P2-P3"]
    obj = next(o for o in r["recours"]["objectifs"] if o["cle"] == "aucun_risque")
    assert obj["impossible"] and "pannes" in obj["raison"]


def test_cause_necessaire_et_explication():
    r = analyse(BOUCLE, {"L:P4-P1", "L:P1-P6_A"})
    assert r["explication"] and "Charge à risque" in r["explication"][0]
    roles = {j["id"]: j["role"] for j in r["joueurs"]}
    assert set(roles.values()) <= {"cause_reelle", "cause_necessaire", "aggravant"}


def test_contraste_explique_l_ecart_entre_deux_situations():
    topo = reseau(BOUCLE, CONSO)
    ref = frozenset({"L:P2-P3"})
    joueurs = [causal.Joueur("L:P1-P6_A", "travaux", "A", ajoute=True), causal.Joueur("L:P2-P3", "travaux", "B", ajoute=False)]
    jeu = causal.Jeu(topo, ref, joueurs, (SEM, SEM))
    r = causal.analyser(topo, jeu, "charge_risque_mw", {"mode": "contraste", "instant": None, "reference": None, "semaine": 3, "saison": "hiver"})
    ecart = r["total"]["charge_risque_mw"] - r["reference_valeurs"]["charge_risque_mw"]
    assert sum(j["shapley"]["charge_risque_mw"] for j in r["joueurs"]) == pytest.approx(ecart)
    assert joueur(r, "L:P2-P3")["shapley"]["charge_risque_mw"] < 0 < joueur(r, "L:P1-P6_A")["shapley"]["charge_risque_mw"]
    assert r["recours"] is None


def test_monte_carlo_approche_le_calcul_exact(monkeypatch):
    hors = {"L:P1-P6_A", "L:P2-P3", "L:P4-P5"}
    exact = analyse(BOUCLE, hors)
    monkeypatch.setattr(causal, "MAX_EXACT", 1)
    mc = analyse(BOUCLE, hors)
    assert mc["methode"]["type"] == "monte_carlo"
    for j in exact["joueurs"]:
        m = joueur(mc, j["id"])
        assert m["shapley"]["charge_risque_mw"] == pytest.approx(j["shapley"]["charge_risque_mw"], abs=3 * m["erreur"]["charge_risque_mw"] + 0.5)
    moteur.postes_alimentes.cache_clear()
