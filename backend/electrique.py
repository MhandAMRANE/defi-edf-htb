"""La physique du réseau : où passe l'électricité, à quelle tension, et est-ce que les ouvrages tiennent ?

Le moteur (backend/moteur.py) répond à « le poste est-il relié à une source ? ». Ce module répond à
« ce chemin peut-il vraiment porter la charge ? », avec les lois de l'électricité :

  1. Répartition des flux en courant alternatif (méthode de Newton-Raphson, comme les logiciels des
     gestionnaires de réseau) : à partir des consommations et des productions, on résout les lois de
     Kirchhoff sur le réseau. On obtient le transit de chaque ligne (MW, MVA), la tension de chaque poste,
     les pertes. Les câbles souterrains (forte capacité) font monter la tension, les longues antennes
     chargées la font baisser : le calcul le voit.
  2. Tenue au « 2e défaut » (N-1) des transits : si une ligne de plus tombait, son transit se reporterait
     sur les autres. Les facteurs de report (LODF, calculés sur le modèle linéarisé du réseau) donnent ce
     report sans refaire tout le calcul, pour toutes les pertes possibles d'un coup.
  3. Transformateurs : la puissance appelée par le poste reste-t-elle sous la puissance des transformateurs
     en service ?

Unités : système « par unité » (base 100 MVA, 90 kV), standard en calcul de réseau.
Les grandeurs électriques des lignes sont CRÉÉES (scripts/enrichir_reseau.py) : les résultats sont indicatifs.
"""

import math
from dataclasses import dataclass

import networkx as nx
import numpy as np

from backend import moteur
from backend.modele import Topologie


@dataclass(frozen=True)
class CaracLigne:
    r: float          # ohm (toute la ligne)
    x: float          # ohm
    b_us: float       # microsiemens
    s_hiver: float    # MVA admissibles en permanence
    s_ete: float
    type_pose: str    # aerien | souterrain | aero_souterrain
    longueur_km: float

    def s_max(self, saison: str) -> float:
        return self.s_hiver if saison == "hiver" else self.s_ete


def distance_km(lat1, lon1, lat2, lon2) -> float:
    p = math.radians
    a = math.sin(p(lat2 - lat1) / 2) ** 2 + math.cos(p(lat1)) * math.cos(p(lat2)) * math.sin(p(lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(a))


def carac_defaut(topo: Topologie, nom: str, conducteur: dict | None = None, sinuosite: float = 1.15) -> CaracLigne:
    """Quand les caractéristiques n'ont pas été créées en base : ligne aérienne Almélec 228 mm² (valeurs usuelles)."""
    c = conducteur or {"r": 0.146, "x": 0.40, "b": 2.85, "i_hiver": 650, "i_ete": 540}
    l = topo.lignes[nom]
    a, b = topo.postes[l.depart], topo.postes[l.arrivee]
    km = max(0.5, distance_km(a.lat, a.lon, b.lat, b.lon) * sinuosite)
    u = l.tension_kv or 90
    return CaracLigne(c["r"] * km, c["x"] * km, c["b"] * km, math.sqrt(3) * u * c["i_hiver"] / 1000,
                      math.sqrt(3) * u * c["i_ete"] / 1000, "aerien", round(km, 2))


# ============================================================================ modèle électrique (barres)
def _barres(topo: Topologie, hors: frozenset):
    """Regroupe les jeux de barres reliés par un couplage fermé en une seule « barre » électrique."""
    g = moteur.graphe(topo, hors)
    couplages = nx.Graph()
    couplages.add_nodes_from(g.nodes)
    lignes = []
    for u, v, k in g.edges(keys=True):
        if k.startswith("DJC:"):
            couplages.add_edge(u, v)
        else:
            lignes.append((k[2:], u, v))
    barre = {}
    for i, groupe in enumerate(sorted(nx.connected_components(couplages), key=lambda m: sorted(m))):
        for j in groupe:
            barre[j] = i
    return g, barre, lignes


def _parts_production(topo: Topologie, cfg: dict, semaine: int) -> dict[str, float]:
    prod = cfg.get("production", {})
    parts = {k: float(v) for k, v in (prod.get("postes") or {}).items() if k in topo.postes and not k.startswith("_")}
    if parts:
        return parts
    sources = topo.params.get("alimentation", {}).get("sources") or []
    if sources:
        return {s: 1.0 for s in sources}
    for site in prod.get("sites") or []:
        d, poste = min((distance_km(site["lat"], site["lon"], p.lat, p.lon), p.nom) for p in topo.postes.values())
        if d <= prod.get("rayon_km", 20):
            parts[poste] = parts.get(poste, 0.0) + float(site["part"])
    if parts:
        return parts
    coeur = moteur.coeur_maille(topo)
    parts = {p: topo.postes[p].conso.get(semaine, 0.0) for p in coeur}
    if sum(parts.values()) <= 0:
        parts = {p: 1.0 for p in coeur}
    return {p: v for p, v in parts.items() if v > 0}


def noms_production(topo: Topologie, cfg: dict) -> dict[str, list[str]]:
    """Le nom lisible des moyens de production rattachés à chaque poste (sites publics de config/secours.json)."""
    prod = cfg.get("production", {})
    if (prod.get("postes") and any(not k.startswith("_") for k in prod["postes"])) or topo.params.get("alimentation", {}).get("sources"):
        return {}
    noms = {}
    for site in prod.get("sites") or []:
        d, poste = min((distance_km(site["lat"], site["lon"], p.lat, p.lon), p.nom) for p in topo.postes.values())
        if d <= prod.get("rayon_km", 20):
            noms.setdefault(poste, []).append(site["nom"])
    return noms


def ecoulement(topo: Topologie, hors: frozenset, semaine: int, saison: str,
               carac: dict[str, CaracLigne], cfg: dict, extra: dict[str, float] | None = None) -> dict:
    """Répartition des flux AC + tenue N-1 des transits + charge des transformateurs.
    extra : MW de consommation en plus par poste (ce qu'un poste reprend en 20 kV pour un voisin coupé)."""
    e = cfg.get("electrique", {})
    sb, fp = e.get("base_mva", 100), e.get("facteur_puissance", 0.95)
    tan_phi = math.tan(math.acos(fp))
    g, barre, lignes = _barres(topo, hors)
    sous_tension = moteur.jdb_sous_tension(topo, g)
    alimentes = moteur.postes_alimentes(topo, hors)
    actives = sorted({barre[j] for j in sous_tension})
    if not actives:
        return {"converge": True, "lignes": {}, "postes": {}, "transfos": [], "n1": [], "pertes_mw": 0.0, "avertissements": []}
    idx = {b: i for i, b in enumerate(actives)}
    n = len(actives)
    avert = []

    # ---- consommations (sur la barre d'un transformateur en service) et charge des transformateurs
    p_charge = np.zeros(n)
    transfos = []
    for p in topo.postes.values():
        mw = (p.conso.get(semaine) or 0.0) + (extra or {}).get(p.nom, 0.0)
        if not mw or p.nom not in alimentes:
            continue
        en_service = [t for t in p.transformateurs if t.id not in hors and t.disjoncteur not in hors
                      and t.jeu_de_barres in sous_tension]
        jdb = en_service[0].jeu_de_barres if en_service else next((j for j in p.jeux_de_barres if j in sous_tension), None)
        if jdb is None:
            continue
        p_charge[idx[barre[jdb]]] += mw
        if en_service:
            capacite = sum(t.puissance_mva for t in en_service)
            charge = 100 * mw / fp / capacite
            if charge > 100:
                transfos.append({"poste": p.nom, "charge_pct": round(charge, 1), "capacite_mva": capacite,
                                 "transformateurs_en_service": len(en_service)})

    # ---- îlots électriques et productions
    reseau = nx.Graph()
    reseau.add_nodes_from(range(n))
    branches = []
    for nom, u, v in lignes:
        if u in sous_tension and v in sous_tension and barre[u] != barre[v]:
            l = topo.lignes[nom]
            # orientation : départ -> arrivée de la ligne
            a = topo.postes[l.depart].lignes[nom]
            bu, bv = (idx[barre[a]], idx[barre[v if a == u else u]])
            branches.append((nom, bu, bv, carac[nom]))
            reseau.add_edge(bu, bv)
    parts = _parts_production(topo, cfg, semaine)
    part_barre = np.zeros(n)
    for poste, part in parts.items():
        j = next((j for j in topo.postes[poste].jeux_de_barres if j in sous_tension), None)
        if j is not None:
            part_barre[idx[barre[j]]] += part
    ancres = {idx[barre[j]] for j in moteur.noeuds_sources(topo) if j in sous_tension}
    p_prod = np.zeros(n)
    type_barre = np.zeros(n, dtype=int)  # 0 = charge (PQ), 1 = production (PV), 2 = référence (slack)
    for ilot in nx.connected_components(reseau):
        ilot = sorted(ilot)
        prod = [i for i in ilot if part_barre[i] > 0]
        if not prod:
            prod = [i for i in ilot if i in ancres] or [max(ilot, key=lambda i: (reseau.degree(i), -i))]
            if p_charge[ilot].sum() > 0:
                avert.append("Îlot sans production connue : une barre de référence fournit la consommation.")
            for i in prod:
                part_barre[i] = 1.0
        total = part_barre[prod].sum()
        for i in prod:
            p_prod[i] = part_barre[i] / total * p_charge[ilot].sum()
            type_barre[i] = 1
        type_barre[max(prod, key=lambda i: (part_barre[i], -i))] = 2

    # ---- matrice d'admittance (lignes en modèle en pi)
    zb = 90.0 ** 2 / sb
    y = np.zeros((n, n), dtype=complex)
    params = []
    for nom, a, b, c in branches:
        ys = 1 / complex(max(c.r, 1e-4) / zb, max(c.x, 1e-3) / zb)
        bsh = c.b_us * 1e-6 * zb
        y[a, a] += ys + 0.5j * bsh
        y[b, b] += ys + 0.5j * bsh
        y[a, b] -= ys
        y[b, a] -= ys
        params.append((ys, bsh))

    # ---- Newton-Raphson (formulation polaire)
    v_prod = e.get("tension_production_pu", 1.0)
    vm = np.where(type_barre > 0, v_prod, 1.0)
    va = np.zeros(n)
    p_sp = (p_prod - p_charge) / sb
    q_sp = -p_charge * tan_phi / sb
    pv_pq = np.where(type_barre != 2)[0]
    pq = np.where(type_barre == 0)[0]
    converge = False
    for _ in range(30):
        v = vm * np.exp(1j * va)
        i_barre = y @ v
        s = v * np.conj(i_barre)
        ecart = np.concatenate([p_sp[pv_pq] - s.real[pv_pq], q_sp[pq] - s.imag[pq]])
        if not np.all(np.isfinite(ecart)):
            break
        if np.max(np.abs(ecart), initial=0) < 1e-8:
            converge = True
            break
        dv = np.diag(v)
        ds_dva = 1j * dv @ np.conj(np.diag(i_barre) - y @ dv)
        ds_dvm = dv @ np.conj(y @ np.diag(v / np.abs(v))) + np.conj(np.diag(i_barre)) @ np.diag(v / np.abs(v))
        jac = np.block([[ds_dva.real[np.ix_(pv_pq, pv_pq)], ds_dvm.real[np.ix_(pv_pq, pq)]],
                        [ds_dva.imag[np.ix_(pq, pv_pq)], ds_dvm.imag[np.ix_(pq, pq)]]])
        try:
            dx = np.linalg.solve(jac, ecart)
        except np.linalg.LinAlgError:
            break
        va[pv_pq] += dx[: len(pv_pq)]
        vm[pq] += dx[len(pv_pq):]
        if np.any(vm <= 0.3):
            break
    if not converge:
        avert.append("Le calcul des flux ne converge pas : réseau trop chargé pour ce schéma (effondrement de tension probable).")
    v = vm * np.exp(1j * va)

    # ---- transits, tensions, pertes
    res_lignes, p_mw, q_mvar, s_max = {}, [], [], []
    pertes = 0.0
    for (nom, a, b, c), (ys, bsh) in zip(branches, params):
        ia = (v[a] - v[b]) * ys + v[a] * 0.5j * bsh
        ib = (v[b] - v[a]) * ys + v[b] * 0.5j * bsh
        sa, sb_ = v[a] * np.conj(ia) * sb, v[b] * np.conj(ib) * sb
        smva = max(abs(sa), abs(sb_))
        pertes += (sa + sb_).real
        lim = c.s_max(saison)
        res_lignes[nom] = {"p_mw": round(float(sa.real), 1), "s_mva": round(float(smva), 1),
                           "charge_pct": round(float(100 * smva / lim), 1), "s_max_mva": lim}
        p_mw.append(sa.real)
        q_mvar.append(sa.imag)
        s_max.append(lim)
    res_postes = {}
    for p in topo.postes.values():
        j = next((j for j in p.jeux_de_barres if j in sous_tension), None)
        if j is not None:
            u = float(vm[idx[barre[j]]])
            res_postes[p.nom] = {"u_pu": round(u, 3), "u_kv": round(u * (p.tension_kv or 90), 1)}

    # ---- tenue N-1 des transits (facteurs de report LODF sur le modèle linéarisé)
    n1 = []
    if branches and converge:
        bmat = np.zeros((n, n))
        for nom, a, b, c in branches:
            bx = 1 / (max(c.x, 1e-3) / zb)
            bmat[a, a] += bx
            bmat[b, b] += bx
            bmat[a, b] -= bx
            bmat[b, a] -= bx
        libres = np.where(type_barre != 2)[0]
        xmat = np.zeros((n, n))
        if len(libres):
            xmat[np.ix_(libres, libres)] = np.linalg.pinv(bmat[np.ix_(libres, libres)])
        f = np.array([a for _, a, _, _ in branches])
        t = np.array([b for _, _, b, _ in branches])
        xl = np.array([max(c.x, 1e-3) / zb for *_, c in branches])
        # phi[l, k] : variation du flux de l pour 1 pu transféré de l'origine à l'extrémité de k
        phi = (xmat[np.ix_(f, f)] - xmat[np.ix_(f, t)] - xmat[np.ix_(t, f)] + xmat[np.ix_(t, t)]) / xl[:, None]
        p_arr, q_arr, smax_arr = np.array(p_mw), np.array(q_mvar), np.array(s_max) * e.get("surcharge_temporaire", 1.2)
        pires = {}
        for k in range(len(branches)):
            denom = 1 - phi[k, k]
            if denom < 1e-6:
                continue  # la perte de k coupe le réseau en deux : traité par l'analyse de connexité
            apres = p_arr + phi[:, k] / denom * p_arr[k]
            charge = 100 * np.sqrt(apres ** 2 + q_arr ** 2) / smax_arr
            charge[k] = 0
            for l in np.where(charge > 100)[0]:
                if branches[l][0] not in pires or charge[l] > pires[branches[l][0]]["charge_pct"]:
                    pires[branches[l][0]] = {"ligne": branches[l][0], "perte": branches[k][0],
                                             "charge_pct": round(float(charge[l] * e.get("surcharge_temporaire", 1.2)), 1)}
        n1 = sorted(pires.values(), key=lambda d: -d["charge_pct"])
    # production réellement injectée par poste (la référence compense aussi les pertes) et consommation
    s_barre = v * np.conj(y @ v) * sb
    poste_barre = {}
    for p in topo.postes.values():
        for j in p.jeux_de_barres:
            if j in sous_tension:
                poste_barre.setdefault(idx[barre[j]], p.nom)
    production, conso = {}, {}
    for i in range(n):
        g = float(s_barre[i].real + p_charge[i])
        if type_barre[i] > 0 and g > 0.05:
            production[poste_barre[i]] = production.get(poste_barre[i], 0.0) + round(g, 1)
        if p_charge[i] > 0:
            conso[poste_barre[i]] = conso.get(poste_barre[i], 0.0) + round(float(p_charge[i]), 1)
    return {"converge": converge, "lignes": res_lignes, "postes": res_postes, "transfos": transfos, "n1": n1,
            "production": production, "conso": conso,
            "pertes_mw": round(float(pertes), 2), "avertissements": avert}


# ============================================================================ d'où vient l'électricité d'un poste ?
def tracer(topo: Topologie, flux: dict, cible: str, carac: dict[str, CaracLigne], noms: dict[str, list[str]] | None = None) -> dict | None:
    """Origine de l'électricité consommée par un poste, et le chemin qu'elle prend.

    Méthode du « partage proportionnel » (Bialek, 1996), utilisée pour attribuer les flux aux producteurs :
    à chaque poste, l'électricité qui en sort est un mélange, dans les mêmes proportions, de tout ce qui y entre
    (production locale + lignes arrivantes). En remontant les flux depuis le poste, on obtient la part de chaque
    moyen de production dans sa consommation. Le chemin affiché est celui qui apporte le plus d'électricité de
    la source principale, ligne par ligne."""
    if not flux or cible not in flux.get("postes", {}):
        return None
    noms = noms or {}
    entrees: dict[str, list[tuple[str, str, float]]] = {}   # poste -> [(ligne, poste amont, MW)]
    for nom, v in flux["lignes"].items():
        l = topo.lignes[nom]
        amont, aval = (l.depart, l.arrivee) if v["p_mw"] >= 0 else (l.arrivee, l.depart)
        if abs(v["p_mw"]) > 0.05:
            entrees.setdefault(aval, []).append((nom, amont, abs(v["p_mw"])))
    postes = sorted(set(flux["postes"]))
    k = {p: i for i, p in enumerate(postes)}
    prod = np.array([flux["production"].get(p, 0.0) for p in postes])
    passage = prod + np.array([sum(mw for *_, mw in entrees.get(p, [])) for p in postes])
    a = np.eye(len(postes))
    for p, liste in entrees.items():
        for _, amont, mw in liste:
            if passage[k[amont]] > 0:
                a[k[p], k[amont]] -= mw / passage[k[amont]]
    try:
        m = np.linalg.inv(a)
    except np.linalg.LinAlgError:
        return None
    t = k[cible]
    if passage[t] <= 0:
        return None
    parts = {p: float(m[t, k[p]] * prod[k[p]] / passage[t]) for p in postes if prod[k[p]] > 0}
    parts = {p: v for p, v in parts.items() if v > 0.01}
    if not parts:
        return None
    conso = flux["conso"].get(cible, 0.0)
    sources = sorted(({"poste": p, "noms": noms.get(p, []), "part_pct": round(100 * v), "mw": round(v * conso, 1),
                       "production_mw": flux["production"][p]} for p, v in parts.items()), key=lambda x: -x["part_pct"])
    principale = sources[0]["poste"]
    part_de = lambda poste: (m[k[poste], k[principale]] * prod[k[principale]] / passage[k[poste]]) if passage[k[poste]] > 0 else 0

    # chemin : depuis le poste, on remonte la ligne qui apporte le plus d'électricité de la source principale
    chemin, poste, vus, km = [], cible, {cible}, 0.0
    while poste != principale and len(chemin) < 30:
        candidats = [(mw * part_de(amont), nom, amont, mw) for nom, amont, mw in entrees.get(poste, []) if amont not in vus]
        if not candidats:
            break
        _, nom, amont, mw = max(candidats)
        chemin.append({"ligne": nom, "de": amont, "vers": poste, "mw": round(mw, 1),
                       "charge_pct": flux["lignes"][nom]["charge_pct"], "km": carac[nom].longueur_km})
        km += carac[nom].longueur_km
        vus.add(amont)
        poste = amont
    chemin.reverse()
    nom = lambda x: " et ".join(x["noms"]) if x["noms"] else f"la production raccordée à {x['poste']}"
    total = sum(flux["production"].values()) or 1
    p0 = sources[0]
    pourquoi = (f"Personne ne « choisit » la source : l'électricité suit d'elle-même les chemins qui lui résistent le moins "
                f"(lois de Kirchhoff). Elle vient donc surtout d'une production à la fois proche et puissante : "
                f"{nom(p0)}, à {km:.0f} km de lignes, qui fournit {p0['production_mw']:.0f} MW "
                f"({100 * p0['production_mw'] / total:.0f} % de la production de l'île).")
    if len(sources) > 1:
        pourquoi += f" Le reste arrive d'autres productions par d'autres lignes : {', '.join(f'{nom(x)} ({x['part_pct']} %)' for x in sources[1:3])}."
    return {"poste": cible, "conso_mw": conso, "sources": sources, "source_principale": principale,
            "chemin": chemin, "km": round(km, 1), "complet": poste == principale, "pourquoi": pourquoi}
