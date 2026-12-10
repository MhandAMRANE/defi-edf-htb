"""Synthèse de la solidité du réseau à un instant, utilisée par le planning des travaux (backend/travaux.py).

Le calcul lui-même est fait par le moteur (backend/moteur.py), qui travaille sur un MULTIGRAPHE :
les deux circuits d'une ligne double (_A et _B) comptent pour deux liaisons distinctes. Ainsi, consigner
un seul des deux circuits crée bien un risque N-1 pour les postes situés derrière.

Score de robustesse (0 à 100), conservé pour le planning :
    vert   = 100      : aucune vulnérabilité N-1 créée par les indisponibilités
    orange = 50 à 89  : des postes ne tiennent plus qu'à un seul ouvrage
    rouge  = 0 à 49   : des postes sont déjà sans alimentation
"""
from datetime import datetime

import networkx as nx
from sqlalchemy import text

from backend import moteur, situation


def hors_service(conn, instant: datetime, coupees_en_plus: frozenset = frozenset()) -> frozenset:
    """Ouvrages hors service à l'instant (consignations connues) + lignes coupées en plus (ids de la base)."""
    topo = situation.topologie(conn)
    en_plus = {topo.ligne_par_id(i).ouvrage for i in coupees_en_plus if topo.ligne_par_id(i)}
    return frozenset(situation.indisponibilites_reelles(conn, instant)) | frozenset(en_plus)


def analyser(conn, instant: datetime, coupees_en_plus: frozenset = frozenset()) -> dict:
    topo = situation.topologie(conn)
    hors = hors_service(conn, instant, coupees_en_plus)
    alimentes = moteur.postes_alimentes(topo, hors)
    nouveaux = moteur.risques_nouveaux(topo, hors)
    n = len(topo.postes)

    isoles = sorted(set(topo.postes) - alimentes)
    a_risque = sorted((set().union(*nouveaux.values()) if nouveaux else set()) & alimentes)
    critiques = [{"ouvrage": o, "nom": situation.libelle_court(topo, o), "postes_qui_seraient_coupes": sorted(p)}
                 for o, p in nouveaux.items()]
    if isoles:
        niveau, score = "rouge", max(0, 49 - round(49 * (len(isoles) - 1) / n))
        message = f"{len(isoles)} poste(s) sans alimentation : {', '.join(isoles)}"
    elif a_risque:
        niveau, score = "orange", max(50, 89 - round(39 * len(a_risque) / n))
        message = f"Risque N-1 : {len(a_risque)} poste(s) à la merci d'une seule panne de plus : {', '.join(a_risque)}"
    else:
        niveau, score = "vert", 100
        message = "Pas de risque N-1 créé : chaque poste reste alimenté si un ouvrage de plus tombe"
    return {"instant": instant, "score": score, "niveau": niveau, "message": message,
            "postes_isoles": isoles, "postes_a_risque": a_risque, "lignes_critiques": critiques}


def instants_de_changement(conn, debut: datetime, fin: datetime) -> list[datetime]:
    """Les moments où l'état du réseau change (début ou fin d'une consignation)."""
    instants = {debut} | {r[0] for r in conn.execute(text("""
        SELECT debut FROM etats_lignes WHERE debut > :d AND debut < :f
        UNION SELECT fin FROM etats_lignes WHERE fin > :d AND fin < :f"""), {"d": debut, "f": fin})}
    return sorted(instants)


def robustesse(conn, debut: datetime, fin: datetime) -> dict:
    """Le score sur toute une période (calculé seulement quand l'état change) et les moments fragiles."""
    points = []
    for t in instants_de_changement(conn, debut, fin):
        a = analyser(conn, t)
        points.append({"instant": t, "score": a["score"], "niveau": a["niveau"], "message": a["message"]})
    alertes = [p for p in points if p["niveau"] != "vert"]
    return {"debut": debut, "fin": fin, "score_minimum": min(p["score"] for p in points),
            "nb_alertes": len(alertes), "alertes": alertes, "courbe": points}


def chemin(conn, instant: datetime, depart: str, arrivee: str) -> dict:
    """Le chemin le plus court (en nombre de lignes) entre deux postes à cet instant."""
    topo = situation.topologie(conn)
    noms = {n.lower(): n for n in topo.postes}
    a, b = noms.get(depart.lower()), noms.get(arrivee.lower())
    if not a or not b:
        return {"trouve": False, "message": "Poste inconnu"}
    g = moteur.graphe(topo, hors_service(conn, instant))
    simple = nx.Graph()
    for u, v, k in g.edges(keys=True):
        simple.add_edge(g.nodes[u]["poste"], g.nodes[v]["poste"], ligne=k[2:] if k.startswith("L:") else k)
    if a not in simple or b not in simple or not nx.has_path(simple, a, b):
        return {"trouve": False, "message": f"Aucun chemin : {a} et {b} ne sont plus reliés"}
    etapes = nx.shortest_path(simple, a, b)
    lignes = [simple.edges[u, v]["ligne"] for u, v in zip(etapes, etapes[1:])]
    return {"trouve": True, "postes": etapes, "lignes": lignes, "message": f"{len(lignes)} ligne(s) : " + " → ".join(etapes)}
