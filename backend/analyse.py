"""Score de robustesse du réseau, utilisé par le planning des travaux (backend/travaux.py).

Le calcul lui-même est celui de l'écran principal : backend/moteur.py, via backend/situation.py.
Il n'y a qu'un seul moteur, donc le planning et la carte donnent toujours le même diagnostic.

Score (0 à 100) :
    vert   = 100      aucun risque N-1 créé par les indisponibilités
    orange = 50 à 89  des postes sont menacés : une panne de plus les couperait
    rouge  = 0 à 49   des postes sont déjà sans alimentation
Hors de la période couverte par les données, l'état est inconnu : niveau « inconnu », score None.
"""
from datetime import datetime

from sqlalchemy import text

from backend import moteur, situation


def analyser(conn, instant: datetime, lignes_en_plus: frozenset = frozenset()) -> dict:
    """Diagnostic à un instant. lignes_en_plus : identifiants en base de lignes à couper en plus (chantier simulé)."""
    topo = situation.topologie(conn)
    if not situation.couverture(conn, instant)["couvert"]:
        return {"instant": instant, "score": None, "niveau": "inconnu", "postes_isoles": [], "postes_a_risque": [],
                "lignes_critiques": [], "message": "Hors période couverte par les données : risque non évaluable"}
    en_plus = {topo.ligne_par_id(int(i)).ouvrage for i in lignes_en_plus if topo.ligne_par_id(int(i))}
    hors = frozenset(situation.indisponibilites_reelles(conn, instant)) | frozenset(en_plus)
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
        message = f"Risque N-1 : {len(a_risque)} poste(s) coupé(s) par une panne de plus : {', '.join(a_risque)}"
    else:
        niveau, score = "vert", 100
        message = "Pas de risque N-1 créé : chaque poste reste alimenté si un ouvrage de plus tombe"
    return {"instant": instant, "score": score, "niveau": niveau, "message": message,
            "postes_isoles": isoles, "postes_a_risque": a_risque, "lignes_critiques": critiques}


def pire(a: dict | None, b: dict) -> dict:
    """Le moins bon de deux diagnostics (un score inconnu ne l'emporte jamais sur un score connu)."""
    if a is None or a["score"] is None:
        return b
    if b["score"] is None:
        return a
    return b if b["score"] < a["score"] else a


def instants_de_changement(conn, debut: datetime, fin: datetime) -> list[datetime]:
    """Les moments où l'état du réseau change (début ou fin d'une consignation) : on ne calcule qu'à ces instants."""
    instants = {debut} | {r[0] for r in conn.execute(text("""
        SELECT debut FROM etats_lignes WHERE debut > :d AND debut < :f
        UNION SELECT fin FROM etats_lignes WHERE fin > :d AND fin < :f"""), {"d": debut, "f": fin})}
    return sorted(instants)
