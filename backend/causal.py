"""Analyse causale : POURQUOI une situation est à risque, et QUE CHANGER pour qu'elle ne le soit plus.

Le moteur du réseau (backend/moteur.py) est un modèle topologique pédagogique : on peut lui poser des
questions « et si ? » et attribuer le risque calculé selon ses hypothèses. Les réponses expliquent
ce modèle ; elles ne certifient pas la sécurité physique du réseau.

1. Le jeu. Les « joueurs » sont les ouvrages indisponibles (chantiers, simulations, pannes). Pour chaque
   coalition S de joueurs, on simule le réseau où SEULS les ouvrages de S sont indisponibles et on mesure le
   risque v(S) (charge à risque en MW, postes coupés, postes exposés à une perte de plus, déficit de secours).
   Le risque de référence v(aucun) est soustrait : les parts expliquent v(tous) - v(aucun).

2. L'attribution (valeurs de Shapley, 1953). La part de chaque joueur est sa contribution marginale moyenne
   v(S + i) - v(S), sur tous les ordres d'arrivée possibles. C'est la seule répartition qui est à la fois
   complète (les parts font exactement le total), symétrique, nulle pour un ouvrage sans effet et additive.
   Jusqu'à MAX_EXACT joueurs, toutes les coalitions sont simulées (calcul exact) ; au-delà, on tire des ordres
   au hasard (Monte-Carlo, tirages antithétiques, graine fixe) et on donne l'erreur type.

3. Les interactions (indice d'interaction de Shapley, Grabisch 1999). Pour deux ouvrages A et B :
   v(S + A + B) - v(S + A) - v(S + B) + v(S), en moyenne. Positif = SYNERGIE : c'est leur cumul qui crée le
   risque (typique du N-1 : chacun seul ne coupe rien, les deux ensemble isolent un poste). Négatif =
   REDONDANCE : l'un ou l'autre suffit.

4. Les causes opérationnelles du modèle. Un ensemble suffisant minimal est un groupe d'ouvrages qui,
   indisponibles seuls, suffisent à créer le risque, sans sous-ensemble suffisant. Le champ cause_reelle
   signifie appartenance à un de ces groupes ; il n'implémente pas toute la définition de Halpern et Pearl.
   Un ouvrage est nécessaire si le remettre seul en service supprime tout le risque.

5. Les contrefactuels (recours minimal, Wachter et al. 2017). Parmi les ouvrages qu'on peut décaler
   (chantiers et simulations, pas les pannes), le plus petit ensemble à remettre en service pour supprimer
   le risque, et la courbe « avec k chantiers décalés, il reste … ».

6. Le contraste. « Pourquoi A est pire que B ? » : on part de la situation B et les joueurs sont les
   différences (ouvrages en plus, ouvrages rendus, changement de consommation). Les parts expliquent l'écart.

7. La responsabilité sur une période : les parts de Shapley de chaque segment de la barre du temps,
   pondérées par sa durée (MW·h attribués), et le gain contrefactuel si chaque chantier avait été décalé.

Tout est déterministe et reproductible : même situation, même réponse.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from math import factorial, sqrt

import numpy as np

from backend import moteur, visualisation
from backend.modele import Topologie

MAX_EXACT = 11              # 2^11 = 2 048 simulations au plus pour le calcul exact
PERMUTATIONS_MC = 300       # ordres tirés (x2 avec l'ordre inverse) au-delà
MAX_RECOURS = 6             # taille maximale des recours cherchés au-delà de MAX_EXACT joueurs
MAX_RECHERCHES = 4096       # budget total des recherches combinatoires pour les jeux estimés
EPS = 1e-6

METRIQUES = {
    "charge_risque_mw": {"libelle": "Charge à risque", "unite": "MW",
                         "aide": "consommation des postes coupés ou exposés à une perte supplémentaire"},
    "charge_coupee_mw": {"libelle": "Charge coupée", "unite": "MW", "aide": "consommation des postes sans alimentation"},
    "deficit_mw": {"libelle": "Déficit de secours", "unite": "MW",
                   "aide": "ce que les secours ne pourraient pas reprendre, sur les postes coupés ou exposés"},
    "postes_a_risque": {"libelle": "Postes à risque", "unite": "postes", "aide": "postes coupés ou exposés (perte supplémentaire)"},
    "postes_coupes": {"libelle": "Postes coupés", "unite": "postes", "aide": "postes sans alimentation"},
    "postes_menaces": {"libelle": "Postes exposés à une perte supplémentaire", "unite": "postes",
                       "aide": "postes qu'une perte supplémentaire couperait"},
}
NATURES = {
    "travaux": "chantier (consignation)", "simulation": "consignation simulée", "panne": "panne",
    "perte": "perte simulée", "hors_service": "hors service", "consommation": "consommation de la semaine",
}
DECALABLES = {"travaux", "simulation"}


# ============================================================================ le modèle : un état du réseau
@dataclass(frozen=True)
class Etat:
    coupes: frozenset
    menaces: frozenset
    valeurs: dict = field(hash=False, compare=False)

    @property
    def a_risque(self) -> frozenset:
        return self.coupes | self.menaces


def evaluer(topo: Topologie, hors: frozenset, semaine: int, saison: str) -> Etat:
    """Intervention do(ces ouvrages hors service) : ce que le réseau devient. Résultats mis en cache par le moteur."""
    alim = moteur.postes_alimentes(topo, hors)
    coupes = frozenset(topo.postes) - alim
    nouveaux = moteur.risques_nouveaux(topo, hors)
    menaces = (frozenset().union(*nouveaux.values()) if nouveaux else frozenset()) & alim
    conso = lambda p: topo.postes[p].conso.get(semaine) or 0.0
    deficit = lambda p: moteur.reprise_poste(topo, p, semaine, saison)["deficit_mw"] or 0.0
    risque = coupes | menaces
    return Etat(coupes, menaces, {
        "charge_risque_mw": sum(conso(p) for p in risque),
        "charge_coupee_mw": sum(conso(p) for p in coupes),
        "deficit_mw": sum(deficit(p) for p in risque),
        "postes_a_risque": float(len(risque)),
        "postes_coupes": float(len(coupes)),
        "postes_menaces": float(len(menaces)),
    })


# ============================================================================ le jeu
@dataclass
class Joueur:
    id: str
    nature: str
    libelle: str
    type: str = "ligne"
    ajoute: bool = True       # True : l'ouvrage devient indisponible ; False : il est rendu (contraste)

    @property
    def decalable(self) -> bool:
        return self.nature in DECALABLES and self.ajoute


class Jeu:
    """v(S) : le risque quand seuls les joueurs de S « jouent » (partant de la situation de référence)."""

    def __init__(self, topo: Topologie, reference: frozenset, joueurs: list[Joueur],
                 semaines: tuple[tuple[int, str], tuple[int, str]]):
        self.topo, self.reference, self.joueurs = topo, reference, joueurs
        self.sem_ref, self.sem_cible = semaines
        self.n = len(joueurs)
        self._cache: dict[int, Etat] = {}
        self._recherches = 0

    def autoriser_recherche(self) -> bool:
        """Borne aussi les recherches de recours, indépendamment de l'estimation de Shapley."""
        if self.n <= MAX_EXACT:
            return True
        if self._recherches >= MAX_RECHERCHES:
            return False
        self._recherches += 1
        return True

    def coalition(self, masque: int) -> tuple[frozenset, int, str]:
        hors, (semaine, saison) = set(self.reference), self.sem_ref
        for i, j in enumerate(self.joueurs):
            if masque >> i & 1:
                if j.nature == "consommation":
                    semaine, saison = self.sem_cible
                elif j.ajoute:
                    hors.add(j.id)
                else:
                    hors.discard(j.id)
        return frozenset(hors), semaine, saison

    def etat(self, masque: int) -> Etat:
        if masque not in self._cache:
            self._cache[masque] = evaluer(self.topo, *self.coalition(masque))
        return self._cache[masque]

    @property
    def tous(self) -> int:
        return (1 << self.n) - 1

    @property
    def evaluations(self) -> int:
        return len(self._cache)


# ============================================================================ Shapley et interactions
def _popcount(n: int) -> np.ndarray:
    m = np.arange(1 << n)
    return np.array([bin(x).count("1") for x in m])


def shapley_exact(v: np.ndarray, n: int) -> np.ndarray:
    """φ_i = Σ_{S ⊆ N\\{i}} |S|! (n-|S|-1)! / n! · (v(S ∪ {i}) - v(S))"""
    masques, pc = np.arange(1 << n), _popcount(n)
    w = np.array([factorial(s) * factorial(n - s - 1) / factorial(n) for s in range(n)])
    phi = np.zeros(n)
    for i in range(n):
        b = 1 << i
        sans = masques[(masques & b) == 0]
        phi[i] = np.sum(w[pc[sans]] * (v[sans | b] - v[sans]))
    return phi


def interactions_exactes(v: np.ndarray, n: int) -> np.ndarray:
    """I_ij = Σ_{S ⊆ N\\{i,j}} |S|! (n-|S|-2)! / (n-1)! · (v(S+i+j) - v(S+i) - v(S+j) + v(S))"""
    masques, pc = np.arange(1 << n), _popcount(n)
    inter = np.zeros((n, n))
    if n < 2:
        return inter
    w = np.array([factorial(s) * factorial(n - s - 2) / factorial(n - 1) for s in range(n - 1)])
    for i in range(n):
        for j in range(i + 1, n):
            bi, bj = 1 << i, 1 << j
            s = masques[(masques & (bi | bj)) == 0]
            inter[i, j] = inter[j, i] = np.sum(w[pc[s]] * (v[s | bi | bj] - v[s | bi] - v[s | bj] + v[s]))
    return inter


def shapley_monte_carlo(jeu: Jeu, metriques: list[str]) -> tuple[dict, dict]:
    """Ordres d'arrivée tirés au hasard (graine fixe), chacun suivi de son ordre inverse (tirage antithétique)."""
    rng = random.Random(2026)
    contrib = {m: np.zeros((PERMUTATIONS_MC, jeu.n)) for m in metriques}
    for tirage in range(PERMUTATIONS_MC):
        ordre = rng.sample(range(jeu.n), jeu.n)
        for o in (ordre, ordre[::-1]):
            masque, avant = 0, jeu.etat(0).valeurs
            for i in o:
                masque |= 1 << i
                apres = jeu.etat(masque).valeurs
                for m in metriques:
                    # Les deux ordres d'une paire sont dépendants. Une observation indépendante
                    # est leur moyenne, pas chaque contribution prise séparément.
                    contrib[m][tirage, i] += (apres[m] - avant[m]) / 2
                avant = apres
    phi = {m: np.mean(contrib[m], axis=0) for m in metriques}
    err = {m: np.std(contrib[m], axis=0, ddof=1) / sqrt(PERMUTATIONS_MC) for m in metriques}
    return phi, err


# ============================================================================ causes et recours
@dataclass
class Recherche:
    solutions: list[int]
    complete: bool


def ensembles_minimaux(jeu: Jeu, vrai, candidats: list[int], depart: int = 0, retirer: bool = False,
                       taille_max: int | None = None, cardinal_minimal: bool = False) -> Recherche:
    """Les plus petits sous-ensembles (au sens de l'inclusion) de « candidats » qui rendent vrai(état) vrai.
    retirer=False : on part de « depart » et on AJOUTE le sous-ensemble (ensembles suffisants minimaux) ;
    retirer=True : on part de « depart » et on RETIRE le sous-ensemble (recours minimal).
    cardinal_minimal=True : on s'arrête à la première taille suffisante, pour minimiser le nombre d'ouvrages."""
    trouves: list[int] = []
    limite = len(candidats) if taille_max is None else min(taille_max, len(candidats))
    for k in range(limite + 1):
        for combi in _combinaisons(candidats, k):
            m = sum(1 << i for i in combi)
            if any(t & m == t for t in trouves):
                continue
            if not jeu.autoriser_recherche():
                return Recherche(trouves, False)
            masque = (depart & ~m) if retirer else (depart | m)
            if vrai(jeu.etat(masque)):
                trouves.append(m)
        if cardinal_minimal and trouves:
            return Recherche(trouves, True)
        if len(trouves) >= 12:
            return Recherche(trouves, k == len(candidats))
    return Recherche(trouves, limite == len(candidats))


def _combinaisons(elements: list[int], k: int):
    from itertools import combinations
    return combinations(elements, k)


def _bits(m: int, n: int) -> list[int]:
    return [i for i in range(n) if m >> i & 1]


# ============================================================================ l'analyse
def joueurs_situation(topo: Topologie, hors: frozenset, reels: dict, fictifs, pertes, consignations) -> list[Joueur]:
    simules = set(fictifs) | {c.id for c in consignations}
    res = []
    for i in sorted(hors):
        o = topo.ouvrages[i]
        etat = reels.get(i, {}).get("etat")
        if i in pertes:
            nature = "perte"
        elif etat in {"panne", "hors_service"}:
            # Retirer une simulation superposée ne répare pas une indisponibilité observée.
            nature = etat
        elif etat in {"travaux", "consigne"}:
            nature = "travaux"
        elif i in simules:
            nature = "simulation"
        else:
            etat = reels.get(i, {}).get("etat", "consigne")
            nature = {"consigne": "travaux", "panne": "panne", "hors_service": "hors_service"}.get(etat, "travaux")
        res.append(Joueur(i, nature, o.libelle, o.type))
    return res


def analyser(topo: Topologie, jeu: Jeu, metrique: str, contexte: dict) -> dict:
    n, tous = jeu.n, jeu.tous
    metriques = list(METRIQUES)
    total = jeu.etat(tous).valeurs
    base = jeu.etat(0).valeurs
    exact = n <= MAX_EXACT
    if exact:
        etats = [jeu.etat(m) for m in range(1 << n)]
        v = {m: np.array([e.valeurs[m] for e in etats]) for m in metriques}
        phi = {m: shapley_exact(v[m], n) for m in metriques}
        err = None
        inter = interactions_exactes(v[metrique], n)
    else:
        phi, err = shapley_monte_carlo(jeu, metriques)
        inter = None

    risque_total = jeu.etat(tous)
    absolu = contexte["mode"] == "absolu"
    a_risque = lambda e: bool(e.a_risque)
    indices = list(range(n))
    ouvrages = [i for i in indices if jeu.joueurs[i].nature != "consommation"]

    # causes réelles (ensembles suffisants minimaux) : seulement pour une situation regardée seule
    recherche_causes = ensembles_minimaux(jeu, a_risque, ouvrages, taille_max=None if exact else 3) if absolu and risque_total.a_risque else Recherche([], True)
    minimaux = recherche_causes.solutions
    # Priorité aux corrections applicables avant le détail des causes par poste.
    recours = _recours(jeu, metrique, ouvrages) if absolu else None
    dans_minimal = {i for m in minimaux for i in _bits(m, n)}

    ecart = total[metrique] - base[metrique]
    joueurs = []
    for i, j in enumerate(jeu.joueurs):
        sans = jeu.etat(tous & ~(1 << i))
        seul = jeu.etat(1 << i)
        p = float(phi[metrique][i])
        necessaire = absolu and bool(risque_total.a_risque) and not sans.a_risque
        if abs(p) < EPS and not (i in dans_minimal):
            role = "sans_effet"
        elif p < -EPS:
            role = "attenuant"
        elif necessaire:
            role = "cause_necessaire"
        elif i in dans_minimal:
            role = "cause_reelle"
        else:
            role = "aggravant"
        joueurs.append({
            "id": j.id, "libelle": j.libelle, "court": _court(topo, j), "type": j.type,
            "nature": j.nature, "nature_libelle": NATURES.get(j.nature, j.nature), "decalable": j.decalable,
            "sens": "ajoute" if j.ajoute else "rendu",
            "shapley": {m: round(float(phi[m][i]), 2) for m in metriques},
            "erreur": {m: round(float(err[m][i]), 2) for m in metriques} if err else None,
            "part_pct": round(100 * p / ecart, 1) if abs(ecart) > EPS else 0.0,
            "seul": {m: round(seul.valeurs[m], 2) for m in metriques},
            "sans": {m: round(sans.valeurs[m], 2) for m in metriques},
            "gain_si_rendu": round(total[metrique] - sans.valeurs[metrique], 2),
            "necessaire": necessaire, "cause_reelle": i in dans_minimal, "role": role,
            "postes_crees_seul": sorted(seul.a_risque),
        })
    ordre = sorted(range(n), key=lambda i: -abs(phi[metrique][i]))

    interactions = []
    if inter is not None:
        for a in range(n):
            for b in range(a + 1, n):
                x = float(inter[a, b])
                if abs(x) > EPS:
                    interactions.append({"a": jeu.joueurs[a].id, "b": jeu.joueurs[b].id, "valeur": round(x, 2),
                                         "genre": "synergie" if x > 0 else "redondance"})
        interactions.sort(key=lambda d: -abs(d["valeur"]))

    # par poste : qui est responsable de son risque ?
    postes = []
    if absolu:
        for p in sorted(risque_total.a_risque):
            ind = np.array([1.0 if p in jeu.etat(m).a_risque else 0.0 for m in range(1 << n)]) if exact else None
            phi_p = shapley_exact(ind, n) if exact else None
            vrai_p = lambda e, p=p: p in e.a_risque
            causes = ensembles_minimaux(jeu, vrai_p, ouvrages, taille_max=None if exact else 3)
            decal = [i for i in ouvrages if jeu.joueurs[i].decalable]
            corrections = ensembles_minimaux(jeu, lambda e, p=p: p not in e.a_risque, decal, depart=tous, retirer=True,
                                             taille_max=None if exact else MAX_RECOURS)
            semaine, saison = jeu.sem_cible
            rep = moteur.reprise_poste(topo, p, semaine, saison)
            postes.append({
                "poste": p, "statut": "coupe" if p in risque_total.coupes else "menace",
                "conso_mw": rep["conso_mw"], "deficit_mw": rep["deficit_mw"], "secours": rep["texte"],
                "parts": [{"id": jeu.joueurs[i].id, "pct": round(100 * float(phi_p[i]), 1)}
                          for i in range(n) if phi_p is not None and phi_p[i] > EPS],
                "causes_minimales": [[jeu.joueurs[i].id for i in _bits(m, n)] for m in causes.solutions],
                "causes_completes": causes.complete,
                "corrections_minimales": [[jeu.joueurs[i].id for i in _bits(m, n)] for m in corrections.solutions],
                "corrections_completes": corrections.complete,
            })

    resultat = {
        **contexte,
        "metrique": metrique, "metriques": METRIQUES,
        "methode": {"type": "exacte" if exact else "monte_carlo", "joueurs": n, "coalitions": 1 << n,
                    "simulations": jeu.evaluations, "permutations": None if exact else 2 * PERMUTATIONS_MC},
        "total": {m: round(total[m], 2) for m in metriques},
        "reference_valeurs": {m: round(base[m], 2) for m in metriques},
        "postes_coupes": sorted(risque_total.coupes), "postes_menaces": sorted(risque_total.menaces),
        "joueurs": [joueurs[i] for i in ordre],
        "interactions": interactions,
        "causes_minimales": [[jeu.joueurs[i].id for i in _bits(m, n)] for m in minimaux],
        "causes_completes": recherche_causes.complete,
        "postes": postes,
        "recours": recours,
    }
    resultat["explication"] = expliquer(resultat)
    return resultat


def _recours(jeu: Jeu, metrique: str, ouvrages: list[int]) -> dict:
    n, tous = jeu.n, jeu.tous
    decal = [i for i in ouvrages if jeu.joueurs[i].decalable]
    ids = lambda m: [jeu.joueurs[i].id for i in _bits(m, n)]
    objectifs = []
    limite = len(decal) if n <= MAX_EXACT else min(len(decal), MAX_RECOURS)
    for cle, libelle, vrai in (
        ("aucun_poste_coupe", "Plus aucun poste coupé", lambda e: not e.coupes),
        ("aucun_risque", "Plus aucun risque (ni coupure, ni exposition à une perte supplémentaire)", lambda e: not e.a_risque),
    ):
        if vrai(jeu.etat(tous)):
            objectifs.append({"cle": cle, "libelle": libelle, "deja_atteint": True, "solutions": [], "recherche_complete": True})
            continue
        recherche = ensembles_minimaux(jeu, vrai, decal, depart=tous, retirer=True,
                                       taille_max=limite, cardinal_minimal=True)
        sols = recherche.solutions
        sols.sort(key=lambda m: (bin(m).count("1"), jeu.etat(tous & ~m).valeurs[metrique]))
        objectifs.append({
            "cle": cle, "libelle": libelle, "deja_atteint": False,
            "solutions": [{"ouvrages": ids(m), "restant": round(jeu.etat(tous & ~m).valeurs[metrique], 2)} for m in sols[:6]],
            "recherche_complete": recherche.complete,
            "impossible": not sols and recherche.complete,
            "raison": None if sols else (
                "recherche limitée : aucune solution trouvée dans le budget de calcul ; une correction plus grande reste possible"
                if not recherche.complete else
                "aucune combinaison de chantiers décalables ne supprime le risque dans le modèle ; les pannes et pertes restent indisponibles"
                if decal else "aucun ouvrage décalable (pannes ou pertes seulement)"),
        })
    # la courbe : le meilleur gain possible avec k chantiers décalés
    courbe = [{"k": 0, "ouvrages": [], "restant": round(jeu.etat(tous).valeurs[metrique], 2)}]
    courbe_complete = limite == len(decal)
    for k in range(1, limite + 1):
        meilleur = None
        for combi in _combinaisons(decal, k):
            if not jeu.autoriser_recherche():
                return {"objectifs": objectifs, "courbe": courbe, "courbe_complete": False,
                        "decalables": [jeu.joueurs[i].id for i in decal]}
            masque = sum(1 << i for i in combi)
            if meilleur is None or jeu.etat(tous & ~masque).valeurs[metrique] < jeu.etat(tous & ~meilleur).valeurs[metrique]:
                meilleur = masque
        courbe.append({"k": k, "ouvrages": ids(meilleur), "restant": round(jeu.etat(tous & ~meilleur).valeurs[metrique], 2)})
        if courbe[-1]["restant"] <= EPS:
            courbe_complete = True
            break
    return {"objectifs": objectifs, "courbe": courbe, "courbe_complete": courbe_complete,
            "decalables": [jeu.joueurs[i].id for i in decal]}


def _court(topo: Topologie, j: Joueur) -> str:
    if j.nature == "consommation":
        return "Consommation"
    return visualisation.libelle_court(topo, j.id)


# ============================================================================ l'explication en français
def _nombre(x: float, unite: str) -> str:
    v = f"{x:.1f}".replace(".", ",").replace(",0", "") if unite != "postes" else f"{x:.2f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{v} {unite}" if unite != "postes" else f"{v} poste(s)"


def expliquer(r: dict) -> list[str]:
    m = METRIQUES[r["metrique"]]
    total, ref = r["total"][r["metrique"]], r["reference_valeurs"][r["metrique"]]
    ecart = total - ref
    nom = {j["id"]: j["court"] for j in r["joueurs"]}
    phrases = []
    if r["mode"] == "contraste":
        if abs(ecart) < EPS:
            return [f"{m['libelle']} identique dans les deux situations ({_nombre(total, m['unite'])})."]
        phrases.append(f"{m['libelle']} : {_nombre(total, m['unite'])} contre {_nombre(ref, m['unite'])} dans la situation de référence "
                       f"({'+' if ecart > 0 else ''}{_nombre(ecart, m['unite'])}). Ce qui explique l'écart :")
    else:
        if not r["postes_coupes"] and not r["postes_menaces"]:
            return ["Aucun risque nouveau dans cette situation : rien à expliquer. "
                    "Les ouvrages indisponibles ne coupent aucun poste et n'en exposent aucun à une perte supplémentaire."]
        phrases.append(f"{m['libelle']} : {_nombre(total, m['unite'])} ({m['aide']}).")
        if abs(ref) > EPS:
            phrases.append(f"La situation de référence comporte déjà {_nombre(ref, m['unite'])} : "
                           f"les parts attribuent seulement l'écart de {_nombre(ecart, m['unite'])}.")
    for j in [j for j in r["joueurs"] if abs(j["shapley"][r["metrique"]]) > EPS][:4]:
        sens = "" if j["sens"] == "ajoute" else " (rendu en service)"
        effet = f"{'+' if j['shapley'][r['metrique']] > 0 else ''}{_nombre(j['shapley'][r['metrique']], m['unite'])}"
        phrases.append(f"{j['court']}{sens} : {j['part_pct']:.0f} % ({effet})." if r["mode"] == "absolu" else f"{j['court']}{sens} : {effet}.")
    syn = [i for i in r["interactions"] if i["genre"] == "synergie"][:1] if r["mode"] == "absolu" else []
    for i in syn:
        phrases.append(f"Effet de cumul : {nom[i['a']]} et {nom[i['b']]} ont une interaction positive "
                       f"de {_nombre(i['valeur'], m['unite'])}, moyennée sur les autres combinaisons.")
    if r["mode"] == "absolu":
        nec = [j for j in r["joueurs"] if j["necessaire"]]
        if nec:
            phrases.append(f"Cause nécessaire : remettre {nec[0]['court']} en service supprime à lui seul tout le risque.")
        rec = r["recours"]
        if rec:
            obj = next(o for o in rec["objectifs"] if o["cle"] == "aucun_risque")
            if obj.get("solutions"):
                s = obj["solutions"][0]["ouvrages"]
                phrases.append(f"Correction minimale : décaler {' et '.join(nom[i] for i in s)} "
                               f"({len(s)} chantier{'s' if len(s) > 1 else ''}) suffit à supprimer le risque.")
            elif obj.get("impossible"):
                phrases.append(f"Aucune correction par décalage de chantier : {obj['raison']}.")
            elif not obj.get("recherche_complete", True):
                phrases.append(f"Correction non déterminée : {obj['raison']}.")
    return phrases


# ============================================================================ points d'entrée
def situation(conn, instant: datetime, fictifs, pertes, consignations, metrique: str) -> dict:
    topo = visualisation.topologie(conn)
    reels = visualisation.etats_observes(conn, topo, instant)
    actives = [c for c in consignations if c.active(instant)]
    hors = visualisation.ouvrages_hors(reels) | frozenset(fictifs) | frozenset(c.id for c in actives) | frozenset(pertes)
    sem = moteur.semaine_et_saison(instant, topo.params)
    joueurs = joueurs_situation(topo, hors, reels, fictifs, pertes, actives)
    jeu = Jeu(topo, frozenset(), joueurs, (sem, sem))
    return analyser(topo, jeu, metrique, {"mode": "absolu", "instant": instant, "reference": None,
                                          "semaine": sem[0], "saison": sem[1]})


def contraste(conn, instant: datetime, sim: tuple, instant_ref: datetime, sim_ref: tuple, metrique: str,
              reels_ref: dict | None = None) -> dict:
    """Pourquoi la situation (instant, sim) diffère de la situation de référence (instant_ref, sim_ref).
    reels_ref : états observés de la référence, déjà lus (ses propres restitutions)."""
    topo = visualisation.topologie(conn)

    def lire(t, f, p, c, reels=None):
        reels = reels if reels is not None else visualisation.etats_observes(conn, topo, t)
        actives = [x for x in c if x.active(t)]
        hors = visualisation.ouvrages_hors(reels) | frozenset(f) | frozenset(x.id for x in actives) | frozenset(p)
        return hors, joueurs_situation(topo, hors, reels, f, p, actives)

    hors, jo = lire(instant, *sim)
    hors_ref, jo_ref = lire(instant_ref, *sim_ref, reels=reels_ref)
    nature = {j.id: j for j in jo} | {j.id: j for j in jo_ref}
    joueurs = [Joueur(i, nature[i].nature, nature[i].libelle, nature[i].type, True) for i in sorted(hors - hors_ref)]
    joueurs += [Joueur(i, nature[i].nature, nature[i].libelle, nature[i].type, False) for i in sorted(hors_ref - hors)]
    sem, sem_ref = moteur.semaine_et_saison(instant, topo.params), moteur.semaine_et_saison(instant_ref, topo.params)
    if sem != sem_ref:
        joueurs.append(Joueur("consommation", "consommation", f"Consommation : semaine {sem_ref[0]} → {sem[0]}", "consommation"))
    jeu = Jeu(topo, hors_ref, joueurs, (sem_ref, sem))
    return analyser(topo, jeu, metrique, {"mode": "contraste", "instant": instant, "reference": instant_ref,
                                          "semaine": sem[0], "saison": sem[1]})


def periode(conn, debut: datetime, fin: datetime, fictifs, pertes, consignations, metrique: str) -> dict:
    """Responsabilité de chaque ouvrage dans le risque d'une période : parts de Shapley × durée."""
    topo = visualisation.topologie(conn)
    bornes = set(visualisation.instants_de_changement(conn, topo, debut, fin, consignations))
    # Les MW varient chaque semaine ISO, les limites de reprise à chaque changement de saison.
    # Parcourir les minuits conserve les bornes locales même autour des changements d'heure.
    jour = debut.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    while jour < fin:
        if moteur.semaine_et_saison(jour, topo.params) != moteur.semaine_et_saison(jour - timedelta(microseconds=1), topo.params):
            bornes.add(jour)
        jour += timedelta(days=1)
    instants = sorted(bornes)
    simules = frozenset(fictifs) | frozenset(pertes)
    cumul: dict[str, dict] = {}
    paires: dict[tuple, float] = {}
    total = reference_total = heures_risque = 0.0
    segments = 0
    for k, t in enumerate(instants):
        h = ((instants[k + 1] if k + 1 < len(instants) else fin) - t).total_seconds() / 3600
        if h <= 0 or not visualisation.couverture(conn, t)["couvert"]:
            continue
        reels = visualisation.etats_observes(conn, topo, t)
        actives = [c for c in consignations if c.active(t)]
        hors = visualisation.ouvrages_hors(reels) | simules | frozenset(c.id for c in actives)
        sem = moteur.semaine_et_saison(t, topo.params)
        if not evaluer(topo, hors, *sem).a_risque:
            continue
        joueurs = joueurs_situation(topo, hors, reels, fictifs, pertes, actives)
        jeu = Jeu(topo, frozenset(), joueurs, (sem, sem))
        n = jeu.n
        if n <= MAX_EXACT:
            v = np.array([jeu.etat(m).valeurs[metrique] for m in range(1 << n)])
            phi, inter = shapley_exact(v, n), interactions_exactes(v, n)
        else:
            phi, inter = shapley_monte_carlo(jeu, [metrique])[0][metrique], None
        vt = jeu.etat(jeu.tous).valeurs[metrique]
        total += vt * h
        reference_total += jeu.etat(0).valeurs[metrique] * h
        heures_risque += h
        segments += 1
        for i, j in enumerate(joueurs):
            c = cumul.setdefault(j.id, {"id": j.id, "libelle": j.libelle, "court": visualisation.libelle_court(topo, j.id),
                                        "nature": j.nature, "natures": [], "decalable": j.decalable,
                                        "partiellement_decalable": False, "attribue": 0.0, "gain_si_decale": 0.0,
                                        "heures_cause": 0.0, "heures_necessaire": 0.0, "segments": 0, "pire": None})
            if j.nature not in c["natures"]:
                c["natures"].append(j.nature)
            c["nature"] = j.nature if len(c["natures"]) == 1 else "mixte"
            c["decalable"] = c["decalable"] and j.decalable
            c["partiellement_decalable"] = not c["decalable"] and any(nature in DECALABLES for nature in c["natures"])
            sans = jeu.etat(jeu.tous & ~(1 << i))
            c["attribue"] += float(phi[i]) * h
            if j.decalable:
                c["gain_si_decale"] += (vt - sans.valeurs[metrique]) * h
            c["segments"] += 1
            if phi[i] > EPS:
                c["heures_cause"] += h
                if c["pire"] is None or phi[i] > c["pire"]["part"]:
                    c["pire"] = {"instant": t, "part": round(float(phi[i]), 2)}
            if not sans.a_risque:
                c["heures_necessaire"] += h
        if inter is not None:
            for a in range(n):
                for b in range(a + 1, n):
                    if inter[a, b] > EPS:
                        cle = tuple(sorted((joueurs[a].id, joueurs[b].id)))
                        paires[cle] = paires.get(cle, 0.0) + float(inter[a, b]) * h
    classement = sorted(cumul.values(), key=lambda c: -c["attribue"])
    total_attribue = total - reference_total
    for c in classement:
        c["part_pct"] = round(100 * c["attribue"] / total_attribue, 1) if abs(total_attribue) > EPS else 0.0
        for cle in ("attribue", "gain_si_decale", "heures_cause", "heures_necessaire"):
            c[cle] = round(c[cle], 1)
    return {
        "debut": debut, "fin": fin, "metrique": metrique, "metriques": METRIQUES,
        "total": round(total, 1), "reference_total": round(reference_total, 1),
        "total_attribue": round(total_attribue, 1), "unite": METRIQUES[metrique]["unite"] + "·h",
        "heures_a_risque": round(heures_risque, 1), "segments_a_risque": segments,
        "classement": classement[:20],
        "cumuls": [{"a": a, "b": b, "valeur": round(x, 1)} for (a, b), x in sorted(paires.items(), key=lambda kv: -kv[1])[:5]],
    }
