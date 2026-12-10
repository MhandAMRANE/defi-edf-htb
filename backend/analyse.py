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
from sqlalchemy import text


def construire_graphe(
    conn, instant: datetime, coupees_en_plus: frozenset = frozenset()
) -> tuple[nx.Graph, dict]:
    """Construit le graphe des lignes en service à l'instant donné.
    coupees_en_plus : lignes à considérer comme coupées en plus (pour SIMULER un chantier)."""
    from backend.situation import calculer

    s = calculer(
        conn, instant, [{"type": "ligne", "id": str(i)} for i in coupees_en_plus]
    )
    postes = {p["id"]: p["nom"] for p in s["postes"]}
    g = nx.MultiGraph()
    g.add_nodes_from(postes)
    for l in s["lignes"]:
        if l["connectee"] and l["etat"] in ("en_service", "degrade"):
            g.add_edge(
                l["poste_depart_id"],
                l["poste_arrivee_id"],
                key=l["id"],
                ligne_id=l["id"],
                nom=l["nom"],
            )
    return g, postes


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
    """Les postes fragiles PAR CONSTRUCTION : même avec toutes les lignes en service,
    une seule panne suffit à les couper (ils sont au bout d'une ligne unique, comme une impasse).
    Ce n'est pas une alerte : EDF les couvre par des moyens de secours (capacités de reprise)."""
    postes = {r.id: r.nom for r in conn.execute(text("SELECT id, nom FROM postes"))}
    g = nx.MultiGraph()
    g.add_nodes_from(postes)
    for l in conn.execute(
        text("SELECT id, nom, poste_depart_id AS d, poste_arrivee_id AS a FROM lignes")
    ):
        g.add_edge(l.d, l.a, key=l.id, ligne_id=l.id, nom=l.nom)
    _, critiques = ponts(g, postes)
    return {p for c in critiques for p in c["postes_qui_seraient_coupes"]}


def analyser(conn, instant: datetime, coupees_en_plus: frozenset = frozenset()) -> dict:
    from backend.situation import calculer

    consignations = [{"type": "ligne", "id": str(i)} for i in coupees_en_plus]
    return calculer(conn, instant, consignations)["analyse"]


def instants_de_changement(conn, debut: datetime, fin: datetime) -> list[datetime]:
    """Les moments où l'état du réseau change (début ou fin d'une panne ou d'un chantier)."""
    instants = {debut} | {
        r[0]
        for r in conn.execute(
            text("""
        SELECT debut FROM etats_lignes WHERE debut > :d AND debut < :f
        UNION SELECT fin FROM etats_lignes WHERE fin > :d AND fin < :f"""),
            {"d": debut, "f": fin},
        )
    }
    return sorted(instants)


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
    g, postes = construire_graphe(conn, instant)
    ids = {nom.lower(): i for i, nom in postes.items()}
    a, b = ids.get(depart.lower()), ids.get(arrivee.lower())
    if a is None or b is None:
        return {"trouve": False, "message": "Poste inconnu"}
    if not nx.has_path(g, a, b):
        return {
            "trouve": False,
            "message": f"Aucun chemin : {depart} et {arrivee} ne sont plus reliés",
        }
    noeuds = nx.shortest_path(g, a, b)
    lignes = [next(iter(g[u][v].values()))["nom"] for u, v in zip(noeuds, noeuds[1:])]
    return {
        "trouve": True,
        "postes": [postes[n] for n in noeuds],
        "lignes": lignes,
        "message": f"{len(lignes)} ligne(s) : " + " → ".join(postes[n] for n in noeuds),
    }
