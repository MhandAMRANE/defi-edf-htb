"""Reprise d'un poste coupé par le réseau 20 kV (HTA) des postes voisins encore alimentés.

Quand le réseau 90 kV ne peut pas réalimenter un poste (ou en attendant qu'il le puisse), on bascule ses départs
20 kV sur ceux des postes voisins. Chaque voisin ne peut donner que la marge de ses transformateurs, et chaque
liaison 20 kV a sa propre capacité.

Algorithme :
  1. Répartition : un « flot maximum à coût minimum » (networkx) sur le graphe
         source -> voisin (marge de ses transformateurs) -> poste coupé (capacité de la liaison 20 kV) -> puits
     (consommation du poste). Il reprend le plus de MW possible et, à égalité, le plus vite (coût = délai de
     manœuvre). Plusieurs postes coupés qui partagent des voisins sont départagés au mieux, pas au premier servi.
  2. Vérification physique : la reprise est ajoutée comme consommation des voisins et on recalcule les flux du
     90 kV. Si une ligne devient surchargée, on plafonne les voisins qui la chargent et on recommence (8 tours max).
  3. Remise sous tension par paliers : après une coupure longue, la charge appelle plus que d'habitude
     (redémarrage simultané des appareils) ; on la remet par morceaux, toutes les 15 min.
  4. S'il reste un déficit : délestage tournant (chacun coupé à tour de rôle) et groupes électrogènes mobiles.
"""

import math

import networkx as nx

from backend import electrique, moteur
from backend.modele import Topologie

U = 10  # le flot travaille en entiers : 1 unité = 0,1 MW


def _marge(topo: Topologie, v: str, semaine: int, cfg: dict, hors: frozenset = frozenset()) -> float:
    """Ce que les transformateurs du voisin peuvent encore donner (surcharge temporaire admise)."""
    e = cfg.get("electrique", {})
    p = topo.postes[v]
    sous_tension = moteur.jdb_sous_tension(topo, moteur.graphe(topo, hors))
    disponibles = [t for t in p.transformateurs if t.id not in hors and t.disjoncteur not in hors
                   and t.jeu_de_barres in sous_tension]
    return max(0.0, sum(t.puissance_mva for t in disponibles) * e.get("facteur_puissance", 0.95)
               * e.get("surcharge_temporaire", 1.2) - (p.conso.get(semaine) or 0.0))


def _repartir(besoins: dict, liens: list, plafond: dict) -> dict:
    """Flot max à coût min. Retourne {(voisin, poste): MW}."""
    g = nx.DiGraph()
    for v, cap in plafond.items():
        g.add_edge("S", ("v", v), capacity=math.floor(cap * U + 1e-9), weight=0)
    for p, mw in besoins.items():
        g.add_edge(("p", p), "T", capacity=math.floor(mw * U + 1e-9), weight=0)
    for p, l, cap in liens:
        g.add_edge(("v", l["secours"]), ("p", p), capacity=math.floor(cap * U + 1e-9),
                   weight=int(l["delai_min"]) * 100 + int(l.get("distance_km") or 0))
    if "S" not in g or "T" not in g:
        return {}
    flot = nx.max_flow_min_cost(g, "S", "T")
    return {(v[1], p[1]): f / U for v, cibles in flot.items() if isinstance(v, tuple) and v[0] == "v"
            for p, f in cibles.items() if f > 0}


def _paliers(liens: list[dict], objectif: float, cfg: dict) -> list[dict]:
    """Remise sous tension par paliers : un palier appelle `facteur` fois sa consommation au démarrage, et la
    somme (déjà remis + appel du palier) doit tenir dans la capacité des liaisons manœuvrées à cet instant."""
    h = cfg.get("hta", {})
    facteur, pas = h.get("reprise_a_froid_facteur", 1.5), h.get("palier_min", 15)
    if not liens or objectif <= 0:
        return []
    temps = sorted({l["delai_min"] for l in liens})
    t, remis, res = temps[0], 0.0, []
    # La fin doit aussi respecter l'appel à froid : on ne force pas le solde.
    # Une précision supérieure à celle de l'affichage évite que l'arrondi du
    # dernier petit palier dépasse la capacité disponible.
    for _ in range(32 * len(temps)):
        cap = sum(l["capacite_mw"] for l in liens if l["delai_min"] <= t)
        prendre = min(objectif - remis, max(0.0, (cap - remis) / facteur))
        prendre = math.floor(prendre * 1_000_000 + 1e-9) / 1_000_000
        if prendre > 0:
            remis = round(remis + prendre, 6)
            res.append({"t_min": t, "mw": prendre, "cumul_mw": remis})
        if objectif - remis <= 1e-6:
            break
        suivants = [x for x in temps if x > t]
        if prendre == 0:
            if not suivants:
                break
            t = suivants[0]
        else:
            t = min(t + pas, suivants[0]) if suivants else t + pas
    return res


def plan(topo: Topologie, cibles: list[str], alim: frozenset, hors: frozenset, semaine: int, saison: str,
         d, cfg: dict, flux_base: dict | None = None) -> dict:
    """La reprise 20 kV des postes `cibles` (coupés) par leurs voisins alimentés."""
    h = cfg.get("hta", {})
    besoins = {p: topo.postes[p].conso.get(semaine) for p in cibles}
    res_postes, limitations = [], []

    if not d.liens_hta:  # pas de table des liaisons 20 kV : la limite de reprise fournie par EDF, sans répartition
        for p, c in besoins.items():
            r = min((topo.postes[p].reprise or {}).get(saison) or 0.0, c or 0.0)
            liens = [{"secours": None, "mw": round(r, 1), "capacite_mw": r, "delai_min": h.get("delai_defaut_min", 30),
                      "telecommande": None, "limite": "limite de reprise EDF"}] if r else []
            res_postes.append(_poste(p, c, liens, cfg))
        return _resultat(res_postes, limitations, cfg, sans_liaisons=True)

    liens = [(p, l, l[saison]) for p in besoins if besoins[p] for l in d.liens_hta.get(p, [])
             if l["secours"] in alim and l.get(saison)]
    plafond = {v: _marge(topo, v, semaine, cfg, hors) for v in {l["secours"] for _, l, _ in liens}}
    pris = _repartir({p: c for p, c in besoins.items() if c}, liens, plafond)

    # vérification physique sur le 90 kV, et plafonnement des voisins qui surchargent une ligne
    if pris:
        base = flux_base or electrique.ecoulement(topo, hors, semaine, saison, d.carac, cfg)
        for _ in range(8):
            extra = {}
            for (v, _p), mw in pris.items():
                extra[v] = extra.get(v, 0.0) + mw
            flux = electrique.ecoulement(topo, hors, semaine, saison, d.carac, cfg, extra)
            trop = [(nom, x) for nom, x in flux["lignes"].items()
                    if x["charge_pct"] > max(100, base["lignes"].get(nom, {}).get("charge_pct", 0))]
            if not trop:
                break
            for nom, x in trop:
                s0 = base["lignes"].get(nom, {}).get("s_mva", 0.0)
                autorise = max(0.0, x["s_max_mva"] - s0) / max(x["s_mva"] - s0, 1e-6)
                for v, mw in extra.items():  # quels voisins chargent cette ligne ?
                    seul = electrique.ecoulement(topo, hors, semaine, saison, d.carac, cfg, {v: mw})
                    if seul["lignes"].get(nom, {}).get("s_mva", 0.0) - s0 > 0:
                        plafond[v] = min(plafond[v], mw * autorise * 0.95)
                limitations.append({"ligne": nom, "charge_pct": x["charge_pct"]})
            pris = _repartir({p: c for p, c in besoins.items() if c}, liens, plafond)
        else:
            # Ne jamais annoncer une répartition calculée au dernier tour sans
            # avoir vérifié ses flux. L'absence de reprise conserve l'état initial.
            pris = {}

    plafonnes = {v for v in plafond if plafond[v] < _marge(topo, v, semaine, cfg, hors) - 1e-6}
    par_voisin = {v: sum(mw for (voisin, _), mw in pris.items() if voisin == v) for v in plafond}
    for p, c in besoins.items():
        retenus = []
        for q, l, cap in sorted(liens, key=lambda x: (x[1]["delai_min"], x[1].get("distance_km") or 0)):
            mw = pris.get((l["secours"], p), 0.0)
            if q != p or mw < 0.05:
                continue
            limite = ("lignes 90 kV" if l["secours"] in plafonnes and mw >= plafond[l["secours"]] - 0.1
                      else "transformateurs du voisin" if mw >= plafond[l["secours"]] - 0.1
                      else "liaison 20 kV" if mw >= cap - 0.1 else None)
            # Les paliers de plusieurs cibles partagent eux aussi la marge du
            # voisin : chacune n'en réserve que sa part de la reprise totale.
            reserve = plafond[l["secours"]] * mw / par_voisin[l["secours"]]
            retenus.append({"secours": l["secours"], "mw": round(mw, 1), "capacite_mw": min(cap, reserve),
                            "delai_min": l["delai_min"], "telecommande": l["telecommande"],
                            "distance_km": l.get("distance_km"), "limite": limite})
        res_postes.append(_poste(p, c, retenus, cfg))
    return _resultat(res_postes, limitations, cfg)


def _poste(p: str, conso: float | None, liens: list[dict], cfg: dict) -> dict:
    if conso is None:
        return {"poste": p, "conso_mw": None, "reprise_mw": None, "deficit_mw": None, "delai_min": None, "liens": [],
                "paliers": False, "etapes": [], "texte": "consommation inconnue"}
    repris = min(conso, sum(l["mw"] for l in liens))
    deficit = max(0.0, conso - repris)
    etapes = _paliers(liens, repris, cfg)
    texte = ("aucune reprise possible par le 20 kV" if not liens else
             f"{repris:.1f} MW repris sur {conso:.1f} MW" + (" (total)" if deficit < 0.05 else f", déficit {deficit:.1f} MW"))
    return {"poste": p, "conso_mw": round(conso, 1), "reprise_mw": round(repris, 1), "deficit_mw": round(deficit, 1),
            "part_pct": round(100 * repris / conso) if conso else None,
            "delai_min": max((l["delai_min"] for l in liens), default=None),
            "fin_min": etapes[-1]["t_min"] if etapes else None,
            "liens": liens, "etapes": etapes, "paliers": len(etapes) > 1, "texte": texte,
            "propositions": _propositions(repris, deficit, conso, cfg)}


def _propositions(repris: float, deficit: float, conso: float, cfg: dict) -> list[dict]:
    """Pour le déficit : au plus deux pistes, chiffrées simplement."""
    if deficit < 0.05:
        return []
    h = cfg.get("hta", {})
    res = []
    if repris > 0:
        cycle = h.get("delestage_cycle_h", 2)
        coupure = round(cycle * 60 * deficit / conso)
        res.append({"type": "delestage", "texte": f"Délestage tournant : chaque groupe de clients privé d'électricité "
                                                  f"environ {coupure} min toutes les {cycle:g} h, à tour de rôle."})
    taille, maxi = h.get("groupe_electrogene_mw", 1.0), h.get("groupe_electrogene_max", 10)
    n = math.ceil(deficit / taille)
    if n <= maxi:
        res.append({"type": "groupes", "nombre": n, "texte": f"Groupes électrogènes mobiles : {n} × {taille:g} MW, "
                                                             f"sur place en {h.get('groupe_electrogene_delai_h', 4):g} h environ."})
    return res


def _resultat(postes: list[dict], limitations: list[dict], cfg: dict, sans_liaisons: bool = False) -> dict:
    conso = sum(p["conso_mw"] or 0 for p in postes)
    repris = sum(p["reprise_mw"] or 0 for p in postes)
    return {"postes": postes, "conso_mw": round(conso, 1), "reprise_mw": round(repris, 1),
            "deficit_mw": round(max(0.0, conso - repris), 1), "limitations": limitations,
            "hypothese": ("Liaisons 20 kV entre postes créées par hypothèse (distances, zones urbaines) : "
                          "EDF n'a pas fourni le réseau 20 kV. Chiffres illustratifs."
                          if not sans_liaisons else "Limites de reprise fournies par EDF, sans le détail des liaisons 20 kV.")}
