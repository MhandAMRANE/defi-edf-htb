"""Analyse de la solidité du réseau, à partir de la théorie des graphes (bibliothèque networkx).

Idée : on représente le réseau comme un GRAPHE
  - chaque poste est un point (un "nœud") ;
  - chaque ligne EN SERVICE à l'instant choisi est un lien entre deux points.
Les lignes en travaux ou en panne sont simplement retirées du graphe.

On peut alors répondre à trois questions :
  1. Postes isolés : quels postes ne sont plus reliés au reste du réseau ?
  2. Lignes critiques : quelles lignes, si elles tombaient MAINTENANT, couperaient le réseau en deux ?
     (en théorie des graphes, on les appelle des "ponts")
  3. Score de robustesse : une note de 0 à 100 qui résume l'état du réseau.
"""

from datetime import datetime

import networkx as nx
from backend import moteur, situation, visualisation


def ponts(g: nx.Graph, postes: dict) -> tuple[set, list]:
    """Renvoie (le morceau principal du réseau, la liste de ses lignes critiques).
    Une ligne critique (un "pont") est une ligne dont la perte couperait le réseau en deux."""
    principal = max(nx.connected_components(g), key=len, default=set())
    critiques = []
    for a, b in nx.bridges(g.subgraph(principal)):
        h = g.subgraph(principal).copy()
        h.remove_edge(a, b)
        petit = min(nx.connected_components(h), key=len)  # le morceau qui serait coupé
        critiques.append(
            {
                "ligne_id": next(iter(g[a][b].values()))["ligne_id"]
                if g.is_multigraph()
                else g[a][b]["ligne_id"],
                "nom": next(iter(g[a][b].values()))["nom"]
                if g.is_multigraph()
                else g[a][b]["nom"],
                "postes_qui_seraient_coupes": sorted(postes[p] for p in petit),
            }
        )
    return principal, critiques


def postes_en_antenne(conn) -> set[str]:
    structures = moteur.risques_structurels(visualisation.topologie(conn))
    return set().union(*structures.values())


def contexte(conn, instant, coupees_en_plus=frozenset()):
    topo = visualisation.topologie(conn)
    couvert = visualisation.couverture(conn, instant)["couvert"]
    lignes = {l.ouvrage for l in topo.lignes.values() if l.id_db in coupees_en_plus}
    hors = (
        visualisation.ouvrages_hors(visualisation.etats_observes(conn, topo, instant))
        | lignes
    )
    return topo, couvert, hors


def analyser(conn, instant: datetime, coupees_en_plus: frozenset = frozenset()) -> dict:
    topo, couvert, hors = contexte(conn, instant, coupees_en_plus)
    return situation.analyse_compat(topo, hors, couvert)


def instants_de_changement(conn, debut: datetime, fin: datetime) -> list[datetime]:
    return visualisation.instants_de_changement(
        conn, visualisation.topologie(conn), debut, fin
    )


def robustesse(conn, debut: datetime, fin: datetime) -> dict:
    """Le score sur toute une période, pour tracer une courbe et repérer les moments fragiles.

    Astuce : l'état du réseau ne change qu'au début ou à la fin d'une panne ou d'un chantier.
    On ne calcule donc le score qu'à ces instants-là, au lieu de toutes les heures.
    """
    points = []
    for t in instants_de_changement(conn, debut, fin):
        a = analyser(conn, t)
        points.append(
            {
                "instant": t,
                "score": a["score"],
                "niveau": a["niveau"],
                "message": a["message"],
            }
        )

    alertes = [p for p in points if p["niveau"] != "vert"]
    return {
        "debut": debut,
        "fin": fin,
        "score_minimum": min(p["score"] for p in points),
        "nb_alertes": len(alertes),
        "alertes": alertes,
        "courbe": points,
    }


def chemin(conn, instant: datetime, depart: str, arrivee: str) -> dict:
    """Chemin de secours : par quelles lignes l'électricité peut aller d'un poste à un autre à cet instant."""
    topo, couvert, hors = contexte(conn, instant)
    noms = {p.nom.casefold(): p for p in topo.postes.values()}
    a, b = noms.get(depart.casefold()), noms.get(arrivee.casefold())
    if a is None or b is None:
        return {"trouve": False, "message": "Poste inconnu"}
    if not couvert:
        return {"trouve": False, "message": "Connectivité indéterminée hors couverture"}
    g = moteur.graphe(topo, hors)
    sources = set(a.jeux_de_barres) & set(g)
    parcours = nx.multi_source_dijkstra_path(g, sources) if sources else {}
    chemin = min(
        (parcours[j] for j in b.jeux_de_barres if j in parcours), key=len, default=[]
    )
    if not chemin:
        return {"trouve": False, "message": f"Aucun chemin entre {a.nom} et {b.nom}"}
    postes = list(dict.fromkeys(g.nodes[j]["poste"] for j in chemin))
    ouvrages = [min(g[u][v]) for u, v in zip(chemin, chemin[1:])]
    lignes = [
        topo.ouvrages[i].ligne for i in ouvrages if topo.ouvrages[i].type == "ligne"
    ]
    return {
        "trouve": True,
        "postes": postes,
        "lignes": lignes,
        "message": f"{len(lignes)} ligne(s) : " + " → ".join(postes),
    }
