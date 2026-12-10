"""Le moteur d'analyse du réseau : alimentation des postes, risques N-1, secours, chemins d'alimentation.

Ce module ne lit PAS la base : il ne travaille que sur le modèle (backend/modele.py) et sur l'ensemble des ouvrages
hors service. On peut donc le tester avec un petit réseau inventé (voir tests/test_moteur.py).

Principe (théorie des graphes, bibliothèque networkx) :
  - chaque jeu de barres 90 kV est un nœud ;
  - chaque ligne en service (et ses deux disjoncteurs fermés) est un lien entre deux jeux de barres ;
    les deux circuits d'une ligne double (_A et _B) sont deux liens distincts (multigraphe) ;
  - le disjoncteur de couplage relie les deux jeux de barres d'un même poste ;
  - un jeu de barres est sous tension s'il est relié à une source (par défaut : la plus grande partie du réseau) ;
  - un poste est alimenté si au moins un de ses transformateurs est en service sur un jeu de barres sous tension
    (ou, pour un poste sans transformateur, si un de ses jeux de barres est sous tension).

Risque N-1 : pour chaque ouvrage encore en service, on le retire et on regarde quels postes perdent leur alimentation.
"""

from datetime import datetime
from functools import lru_cache

import networkx as nx

from backend.modele import Topologie

# Ouvrages dont on simule la perte par défaut (réglable dans config/parametres.json, rubrique analyse_n1).
# La perte d'un disjoncteur de ligne équivaut à celle de sa ligne : on ne la teste pas deux fois.
TYPES_N1_DEFAUT = ("ligne", "disjoncteur_transfo")


# ============================================================================ graphe et alimentation
def ligne_active(topo: Topologie, nom: str, hors: frozenset) -> bool:
    """Une ligne transporte l'électricité si elle-même et ses deux disjoncteurs sont en service."""
    l = topo.lignes[nom]
    if l.ouvrage in hors:
        return False
    return all(
        topo.postes[p].disjoncteurs_lignes[nom] not in hors
        and topo.postes[p].lignes[nom] not in hors
        for p in (l.depart, l.arrivee)
    )


def graphe(topo: Topologie, hors: frozenset) -> nx.MultiGraph:
    g = nx.MultiGraph()
    for p in topo.postes.values():
        for j in p.jeux_de_barres:
            if j not in hors:
                g.add_node(j, poste=p.nom)
        if (
            p.couplage
            and p.couplage not in hors
            and all(j in g for j in p.jeux_de_barres)
        ):
            g.add_edge(p.jeux_de_barres[0], p.jeux_de_barres[1], key=p.couplage)
    for l in topo.lignes.values():
        a = topo.postes[l.depart].lignes[l.nom]
        b = topo.postes[l.arrivee].lignes[l.nom]
        if ligne_active(topo, l.nom, hors) and a in g and b in g:
            g.add_edge(a, b, key=l.ouvrage)
    return g


def jdb_sous_tension(topo: Topologie, g: nx.MultiGraph) -> set[str]:
    """Les jeux de barres reliés à une source d'électricité."""
    morceaux = list(nx.connected_components(g))
    if not morceaux:
        return set()
    sources = noeuds_sources(topo)
    return set().union(*(m for m in morceaux if m & sources))


@lru_cache(maxsize=64)
def noeuds_sources(topo: Topologie) -> set[str]:
    sources = topo.params.get("alimentation", {}).get("sources") or []
    inconnues = set(sources) - set(topo.postes)
    if inconnues:
        raise ValueError(
            f"Source inconnue dans la configuration : {', '.join(sorted(inconnues))}"
        )
    if sources:
        return {
            j
            for s in sources
            if s in topo.postes
            for j in topo.postes[s].jeux_de_barres
        }
    # L'ancre est choisie sur le réseau COMPLET et reste du même côté après une coupure.
    complet = graphe(topo, frozenset())
    principal = max(
        nx.connected_components(complet),
        key=lambda m: (
            len({complet.nodes[n]["poste"] for n in m}),
            tuple(sorted(m)),
        ),
        default=set(),
    )
    poste = min((complet.nodes[n]["poste"] for n in principal), default=None)
    return set(topo.postes[poste].jeux_de_barres) if poste else set()


@lru_cache(maxsize=4096)
def postes_alimentes(topo: Topologie, hors: frozenset) -> frozenset:
    sous_tension = jdb_sous_tension(topo, graphe(topo, hors))
    ok = set()
    for p in topo.postes.values():
        if p.transformateurs:
            if any(
                t.id not in hors
                and t.disjoncteur not in hors
                and t.jeu_de_barres in sous_tension
                for t in p.transformateurs
            ):
                ok.add(p.nom)
        elif any(j in sous_tension for j in p.jeux_de_barres):
            ok.add(p.nom)
    return frozenset(ok)


# ============================================================================ N-1
def candidats_n1(topo: Topologie, hors: frozenset) -> list[str]:
    """Les ouvrages encore en service dont on va simuler la perte."""
    parametres = topo.params.get("analyse_n1", {})
    types = parametres.get("types_ouvrages") or TYPES_N1_DEFAUT
    explicites = set(topo.aliases.values())
    res = []
    for o in topo.ouvrages.values():
        if o.type not in types or o.id in hors:
            continue
        if (
            parametres.get("equipements_explicites_seulement")
            and o.type != "ligne"
            and o.id not in explicites
        ):
            continue
        if o.type == "ligne" and not ligne_active(topo, o.ligne, hors):
            continue  # déjà ouverte par un disjoncteur ou un jeu de barres
        if o.type == "disjoncteur_transfo" and o.id.replace("DJT:", "TR:") in hors:
            continue
        res.append(o.id)
    return sorted(res)


@lru_cache(maxsize=256)
def analyse_n1(topo: Topologie, hors: frozenset) -> dict[str, frozenset]:
    """{ouvrage : postes qui perdraient leur alimentation si cet ouvrage tombait} (seulement les cas qui coupent)."""
    base = postes_alimentes(topo, hors)
    g = graphe(topo, hors)
    sous_tension = jdb_sous_tension(topo, g)
    # Raccourci 1 : retirer une ligne qui n'est pas un « pont » du graphe ne change aucune composante connexe,
    # donc ne coupe aucun poste. Seuls les ponts demandent un recalcul complet.
    ponts = {k for u, v in nx.bridges(g) for k in g[u][v]}
    res = {}
    for o in candidats_n1(topo, hors):
        ouvrage = topo.ouvrages[o]
        if ouvrage.type == "ligne" and o not in ponts:
            continue
        if ouvrage.type == "disjoncteur_transfo":
            # Raccourci 2 : un disjoncteur de transformateur ne concerne que son poste
            p = topo.postes[ouvrage.poste]
            reste = any(
                t.disjoncteur != o
                and t.id not in hors
                and t.disjoncteur not in hors
                and t.jeu_de_barres in sous_tension
                for t in p.transformateurs
            )
            perdus = frozenset({p.nom}) if p.nom in base and not reste else frozenset()
        else:
            perdus = base - postes_alimentes(topo, hors | {o})
        if perdus:
            res[o] = perdus
    return res


def risques_structurels(topo: Topologie) -> dict[str, frozenset]:
    """Le N-1 du réseau COMPLET (aucun ouvrage hors service) : les fragilités qui existent par construction
    (ex. un poste en antenne au bout d'une seule ligne). Elles sont couvertes par EDF par d'autres moyens."""
    return analyse_n1(topo, frozenset())


def risques_nouveaux(topo: Topologie, hors: frozenset) -> dict[str, frozenset]:
    """Les risques N-1 CRÉÉS par la situation : postes qu'une panne de plus couperait, alors que la même panne
    ne les couperait pas sur le réseau complet."""
    structurels = risques_structurels(topo)
    res = {}
    for o, perdus in analyse_n1(topo, hors).items():
        nouveaux = perdus - structurels.get(o, frozenset())
        if nouveaux:
            res[o] = perdus
    return res


def coeur_maille(topo: Topologie) -> frozenset:
    """Les postes qui ne sont coupés par AUCUNE panne simple sur le réseau complet : le cœur maillé du réseau."""
    fragiles = (
        set().union(*risques_structurels(topo).values())
        if risques_structurels(topo)
        else set()
    )
    return frozenset(set(topo.postes) - fragiles)


# ============================================================================ secours (reprise)
def semaine_et_saison(instant: datetime, params: dict) -> tuple[int, str]:
    """Semaine ISO et saison ; une semaine absente reste inconnue."""
    semaine = instant.isocalendar().week
    hiver = params.get("saisons", {}).get("mois_hiver", [11, 12, 1, 2, 3])
    return semaine, ("hiver" if instant.month in hiver else "ete")


def reprise_poste(topo: Topologie, poste: str, semaine: int, saison: str) -> dict:
    """Compare la consommation du poste (semaine de la date) à ce que les secours peuvent reprendre.
    Exemple : 20 MW consommés, 15 MW repris -> déficit 5 MW, secours partiel."""
    p = topo.postes[poste]
    conso = p.conso.get(semaine)
    reprise = (
        p.reprise[saison] if p.reprise and p.reprise.get(saison) is not None else None
    )
    options = [
        {
            "id": o["id"],
            "libelle": o["libelle"],
            "reprise_mw": round(min(conso, o[saison]), 1),
            "deficit_mw": round(max(0.0, conso - o[saison]), 1),
        }
        for o in topo.params.get("configuration", {}).get("secours", {}).get(poste, [])
        if conso is not None
    ]
    options.sort(key=lambda o: (o["deficit_mw"], o["id"]))
    if conso is None:
        return {
            "poste": poste,
            "conso_mw": None,
            "reprise_mw": reprise,
            "deficit_mw": None,
            "statut": "inconnu",
            "texte": "consommation inconnue : secours non déterminé",
            "options": options,
        }
    if reprise is None:
        return {
            "poste": poste,
            "conso_mw": conso,
            "reprise_mw": None,
            "deficit_mw": None,
            "statut": "inconnu",
            "texte": "capacité de reprise inconnue",
            "options": options,
        }
    deficit = max(0.0, conso - reprise)
    statut = "total" if deficit == 0 else ("aucun" if reprise <= 0 else "partiel")
    texte = {
        "total": "secours total",
        "partiel": f"secours partiel, déficit {deficit:.1f} MW",
        "aucun": "aucun secours",
    }[statut]
    return {
        "poste": poste,
        "conso_mw": round(conso, 1),
        "reprise_mw": reprise,
        "deficit_mw": round(deficit, 1),
        "statut": statut,
        "texte": texte,
        "options": options,
    }


# ============================================================================ chemins d'alimentation
def chemins(topo: Topologie, hors: frozenset, poste: str) -> dict:
    """Les chemins d'alimentation indépendants entre un poste et le cœur maillé du réseau (ou les sources).

    « Indépendants » : ils n'empruntent jamais le même ouvrage. 2 chemins = le poste résiste à une panne ;
    1 seul chemin = une panne suffit à le couper. Calcul par flot maximal (chaque ouvrage a une capacité de 1).
    """
    g = graphe(topo, hors)
    sous_tension = jdb_sous_tension(topo, g)
    sources = topo.params.get("alimentation", {}).get("sources") or []
    cibles = set(sources) if sources else set(coeur_maille(topo))
    cibles.discard(poste)
    noeuds_cibles = {
        j for c in cibles for j in topo.postes[c].jeux_de_barres if j in sous_tension
    }
    noeuds_poste = [j for j in topo.postes[poste].jeux_de_barres if j in g]
    if not noeuds_poste or not noeuds_cibles:
        return {"nombre": 0, "chemins": []}

    # Chaque ouvrage de liaison devient un « tuyau » de capacité 1 : entree -> sortie
    d = nx.DiGraph()
    for u, v, k in g.edges(keys=True):
        d.add_edge((k, "in"), (k, "out"), capacity=1)
        for x in (u, v):
            d.add_edge(x, (k, "in"))
            d.add_edge((k, "out"), x)
    for j in noeuds_poste:
        d.add_edge("DEPART", j)
    for j in noeuds_cibles:
        d.add_edge(j, "ARRIVEE")
    if "DEPART" not in d or "ARRIVEE" not in d:
        return {"nombre": 0, "chemins": []}
    nombre, flot = nx.maximum_flow(d, "DEPART", "ARRIVEE")

    # Pour l'affichage : on cherche les chemins un par un parmi les ouvrages utilisés par le flot,
    # en retirant à chaque fois les ouvrages déjà empruntés (chaque chemin est donc bien indépendant).
    utilises = {k for u, v, k in g.edges(keys=True) if flot[(k, "in")][(k, "out")] >= 1}
    liste = []
    for _ in range(int(nombre)):
        h = nx.Graph()
        for u, v, k in g.edges(keys=True):
            if k in utilises:
                h.add_edge(u, k)
                h.add_edge(k, v)
        for j in noeuds_poste:
            h.add_edge("DEPART", j)
        for j in noeuds_cibles:
            h.add_edge(j, "ARRIVEE")
        try:
            noeuds = nx.shortest_path(h, "DEPART", "ARRIVEE")
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            break
        etapes = []
        for n in noeuds[1:-1]:
            if n in g:  # un jeu de barres -> son poste
                if not etapes or etapes[-1].get("poste") != g.nodes[n]["poste"]:
                    etapes.append({"poste": g.nodes[n]["poste"]})
            else:  # un ouvrage de liaison
                utilises.discard(n)
                if n.startswith("L:"):
                    etapes.append({"ouvrage": n, "ligne": n[2:]})
        liste.append(etapes)
    return {"nombre": int(nombre), "chemins": liste}
