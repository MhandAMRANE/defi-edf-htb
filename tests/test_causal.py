"""Tests de l'analyse causale : les propriétés mathématiques de Shapley, puis des cas de réseau inventés
dont on connaît la bonne réponse (pas besoin de base de données)."""
from itertools import permutations
from math import factorial
from datetime import datetime
from types import SimpleNamespace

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


def test_sept_chantiers_decalables_ne_sont_pas_annonces_impossibles():
    lignes = [f"P0-P{i}_{circuit}" for i in range(1, 8) for circuit in ("A", "B")]
    hors = {f"L:P0-P{i}_A" for i in range(1, 8)}
    r = analyse(lignes, hors)
    objectif = next(o for o in r["recours"]["objectifs"] if o["cle"] == "aucun_risque")
    assert not objectif["impossible"]
    assert set(objectif["solutions"][0]["ouvrages"]) == hors


def test_une_recherche_bornee_ne_prouve_pas_l_impossibilite():
    # Douze risques indépendants : seul le retour des douze circuits supprime tout le risque.
    lignes = [f"P0-P{i}_{circuit}" for i in range(1, 13) for circuit in ("A", "B")]
    topo = reseau(lignes)
    joueurs = [causal.Joueur(f"L:P0-P{i}_A", "travaux", str(i)) for i in range(1, 13)]
    jeu = causal.Jeu(topo, frozenset(), joueurs, (SEM, SEM))
    # Ce test porte sur le recours, sans le coût de l'estimation des attributions.
    r = causal._recours(jeu, "postes_a_risque", list(range(12)))
    objectif = next(o for o in r["objectifs"] if o["cle"] == "aucun_risque")
    assert not objectif["impossible"]
    assert not objectif["recherche_complete"]
    assert objectif["raison"]


def test_un_fictif_sur_une_panne_ne_rend_pas_la_panne_decalable():
    topo = reseau(BOUCLE, CONSO)
    ouvrage = "L:P1-P6_A"
    joueurs = causal.joueurs_situation(
        topo, frozenset({ouvrage}), {ouvrage: {"etat": "panne"}}, [ouvrage], [], []
    )
    assert joueurs[0].nature == "panne"
    assert not joueurs[0].decalable


class DonneesPeriode:
    """Entrée DB sans changement d'ouvrage pendant la période ; consommation dans la topologie."""

    def __init__(self, debut, fin):
        self.debut, self.fin = debut, fin

    def execute(self, requete, params):
        sql = str(requete)
        if "FROM etats_lignes" in sql:
            return []
        if "FROM couvertures" in sql:
            return [SimpleNamespace(
                debut=self.debut, fin=self.fin, source="prevision", hypothese="Test"
            )]
        if "FROM etat_reseau" in sql:
            return []
        raise AssertionError(sql)


def test_le_cumul_sur_deux_semaines_suit_la_consommation(monkeypatch):
    topo = reseau(["P1-P2_A", "P1-P2_B"], {"P2": 10})
    topo.postes["P2"].conso[2] = 20
    debut, fin = datetime(2027, 1, 4), datetime(2027, 1, 18)
    monkeypatch.setattr(causal.visualisation, "topologie", lambda conn: topo)
    r = causal.periode(DonneesPeriode(debut, fin), debut, fin, ["L:P1-P2_A"], [], [], "charge_risque_mw")
    assert r["total"] == pytest.approx((10 + 20) * 7 * 24)


def test_le_cumul_de_deficit_suit_le_changement_de_saison(monkeypatch):
    topo = reseau(["P1-P2_A", "P1-P2_B"], {"P2": 10}, {"P2": (8, 3)})
    # Le 1er avril 2027 tombe en semaine 13, comme le 31 mars : seule la saison change.
    debut, fin = datetime(2027, 3, 31), datetime(2027, 4, 2)
    monkeypatch.setattr(causal.visualisation, "topologie", lambda conn: topo)
    r = causal.periode(DonneesPeriode(debut, fin), debut, fin, ["L:P1-P2_A"], [], [], "deficit_mw")
    assert r["total"] == pytest.approx((2 + 7) * 24)


def test_l_erreur_monte_carlo_utilise_les_paires_independantes(monkeypatch):
    # Pour un jeu ET à deux joueurs, chaque paire ordre/inverse donne exactement 1/2 chacun.
    # Les deux contributions d'une paire sont dépendantes : leur variance séparée n'est pas l'erreur type.
    monkeypatch.setattr(causal, "PERMUTATIONS_MC", 20)
    jeu = SimpleNamespace(n=2, etat=lambda masque: SimpleNamespace(valeurs={"test": float(masque == 3)}))
    phi, erreur = causal.shapley_monte_carlo(jeu, ["test"])
    assert np.allclose(phi["test"], [0.5, 0.5])
    assert np.allclose(erreur["test"], [0, 0])


def test_l_explication_separe_le_risque_initial_du_risque_attribue():
    # Deux composantes séparées : la deuxième est déjà coupée sur la topologie complète.
    r = analyse(["P1-P2_A", "P1-P2_B", "P3-P4"], {"L:P1-P2_A"})
    assert r["reference_valeurs"]["charge_risque_mw"] > 0
    assert sum(j["shapley"]["charge_risque_mw"] for j in r["joueurs"]) == pytest.approx(
        r["total"]["charge_risque_mw"] - r["reference_valeurs"]["charge_risque_mw"]
    )
    assert any("référence" in p and "déjà" in p for p in r["explication"])


def test_les_recours_proposes_decalent_le_plus_petit_nombre_de_chantiers():
    # Un seul circuit B rendu suffit à réalimenter ; rendre A et son disjoncteur en demande deux.
    r = analyse(["P1-P2_A", "P1-P2_B"], {
        "L:P1-P2_A", "L:P1-P2_B", "DJL:P2:P1-P2_A"
    })
    objectif = next(o for o in r["recours"]["objectifs"] if o["cle"] == "aucun_poste_coupe")
    assert objectif["solutions"]
    assert all(len(s["ouvrages"]) == 1 for s in objectif["solutions"])


def test_le_cumul_separe_le_risque_initial_du_total_attribue(monkeypatch):
    topo = reseau(["P1-P2_A", "P1-P2_B", "P3-P4"], CONSO)
    topo.params = {**topo.params, "alimentation": {"sources": ["P1"]}}
    debut, fin = datetime(2027, 1, 4), datetime(2027, 1, 5)
    monkeypatch.setattr(causal.visualisation, "topologie", lambda conn: topo)
    r = causal.periode(DonneesPeriode(debut, fin), debut, fin, ["L:P1-P2_A"], [], [], "charge_risque_mw")
    assert r.get("reference_total") == pytest.approx((30 + 40) * 24)
    assert r.get("total_attribue") == pytest.approx(20 * 24)
    assert sum(c["part_pct"] for c in r["classement"]) == pytest.approx(100)


def test_le_gain_annuel_par_decalage_exclut_les_segments_en_panne(monkeypatch):
    topo = reseau(["P1-P2_A", "P1-P2_B"], {"P2": 10})
    debut, milieu, fin = datetime(2027, 1, 4), datetime(2027, 1, 5), datetime(2027, 1, 6)
    monkeypatch.setattr(causal.visualisation, "topologie", lambda conn: topo)

    class DonneesNature(DonneesPeriode):
        def execute(self, requete, params):
            sql = str(requete)
            if "FROM etats_lignes" in sql:
                return [SimpleNamespace(debut=milieu, fin=fin)]
            if "FROM etat_reseau" in sql:
                etat = "travaux" if params["t"] < milieu else "panne"
                return [SimpleNamespace(nom="P1-P2_A", etat=etat, source="prevision", motif="Test", fin=fin)]
            return super().execute(requete, params)

    r = causal.periode(DonneesNature(debut, fin), debut, fin, [], [], [], "charge_risque_mw")
    j = r["classement"][0]
    assert j["gain_si_decale"] == pytest.approx(10 * 24)
    assert j["nature"] == "mixte"
    assert j["partiellement_decalable"] and not j["decalable"]
