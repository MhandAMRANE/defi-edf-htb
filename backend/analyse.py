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


def construire_graphe(conn, instant: datetime) -> tuple[nx.Graph, dict]:
    """Construit le graphe des lignes en service à l'instant donné."""
    postes = {r.id: r.nom for r in conn.execute(text("SELECT id, nom FROM postes"))}
    lignes = conn.execute(text("""
        SELECT l.id, l.nom, l.poste_depart_id AS d, l.poste_arrivee_id AS a, e.etat
        FROM lignes l JOIN etat_reseau(:t) e ON e.ligne_id = l.id"""), {"t": instant}).all()

    g = nx.Graph()
    g.add_nodes_from(postes)                       # tous les postes, même isolés
    for l in lignes:
        if l.etat == "en_service":                 # seules les lignes en service relient les postes
            g.add_edge(l.d, l.a, ligne_id=l.id, nom=l.nom)
    return g, postes


def analyser(conn, instant: datetime) -> dict:
    g, postes = construire_graphe(conn, instant)
    n = g.number_of_nodes()

    # 1. Postes isolés : tout ce qui n'est pas dans le plus grand morceau du réseau
    principal = max(nx.connected_components(g), key=len)
    isoles = sorted(postes[p] for p in g.nodes if p not in principal)

    # 2. Lignes critiques ("ponts") : leur perte couperait le réseau principal en deux
    critiques = []
    for a, b in nx.bridges(g.subgraph(principal)):
        h = g.subgraph(principal).copy()
        h.remove_edge(a, b)
        petit = min(nx.connected_components(h), key=len)      # le morceau qui serait coupé
        critiques.append({
            "ligne_id": g.edges[a, b]["ligne_id"],
            "nom": g.edges[a, b]["nom"],
            "postes_qui_seraient_coupes": sorted(postes[p] for p in petit),
        })

    # 3. Postes "à risque" : ceux qu'une seule panne supplémentaire suffirait à couper
    a_risque = sorted({p for c in critiques for p in c["postes_qui_seraient_coupes"]})

    # Score par zones, pour qu'une situation rouge soit TOUJOURS moins bien notée qu'une orange :
    #   vert   = 100       : chaque poste resterait relié même si une ligne de plus tombait
    #   orange = 50 à 89   : des postes ne tiennent qu'à une ligne (plus il y en a, plus la note baisse)
    #   rouge  = 0 à 49    : des postes sont déjà coupés du réseau
    if isoles:
        niveau = "rouge"
        score = max(0, 49 - round(49 * (len(isoles) - 1) / n))
        message = f"{len(isoles)} poste(s) isolé(s) : {', '.join(isoles)}"
    elif a_risque:
        niveau = "orange"
        score = max(50, 89 - round(39 * len(a_risque) / n))
        message = f"{len(a_risque)} poste(s) à la merci d'une seule panne : {', '.join(a_risque)}"
    else:
        niveau, score = "vert", 100
        message = "Chaque poste reste relié même si une ligne de plus tombe"

    return {"instant": instant, "score": score, "niveau": niveau, "message": message,
            "postes_isoles": isoles, "postes_a_risque": a_risque, "lignes_critiques": critiques}


def robustesse(conn, debut: datetime, fin: datetime) -> dict:
    """Le score sur toute une période, pour tracer une courbe et repérer les moments fragiles.

    Astuce : l'état du réseau ne change qu'au début ou à la fin d'une panne ou d'un chantier.
    On ne calcule donc le score qu'à ces instants-là, au lieu de toutes les heures.
    """
    instants = {debut} | {r[0] for r in conn.execute(text("""
        SELECT debut FROM etats_lignes WHERE debut > :d AND debut < :f
        UNION SELECT fin FROM etats_lignes WHERE fin > :d AND fin < :f"""), {"d": debut, "f": fin})}

    points = []
    for t in sorted(instants):
        a = analyser(conn, t)
        points.append({"instant": t, "score": a["score"], "niveau": a["niveau"], "message": a["message"]})

    alertes = [p for p in points if p["niveau"] != "vert"]
    return {"debut": debut, "fin": fin, "score_minimum": min(p["score"] for p in points),
            "nb_alertes": len(alertes), "alertes": alertes, "courbe": points}
