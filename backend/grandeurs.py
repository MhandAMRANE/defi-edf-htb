"""Les grandeurs électriques du réseau à un instant, pour les modes d'affichage de la carte.

Pour chaque ligne : transit (MW, sens), puissance apparente (MVA), courant (A), charge (% de sa capacité de la
saison), type de pose et longueur. Pour chaque poste : tension (kV), consommation et production (MW), moyens de
production rattachés, transformateurs, jeux de barres et couplage.

Les flux sont CALCULÉS (écoulement de charge AC de backend/electrique.py) à partir de la consommation de la
semaine et de la production répartie sur les sites publics : ce ne sont pas des mesures.
"""
import math

from backend import electrique, moteur
from backend.modele import Topologie


def calculer(topo: Topologie, instant, hors: frozenset, d, cfg: dict) -> dict:
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)
    flux = electrique.ecoulement(topo, hors, semaine, saison, d.carac, cfg)
    # Un réseau entièrement hors tension n'a ni consommation alimentée ni production.
    conso, production = flux.get("conso", {}), flux.get("production", {})
    noms = electrique.noms_production(topo, cfg)
    u_nom = cfg.get("electrique", {}).get("tension_nominale_kv", 90)

    lignes = {}
    for nom, l in topo.lignes.items():
        c = d.carac.get(nom) or electrique.carac_defaut(topo, nom)
        f = flux["lignes"].get(nom)
        u = (flux["postes"].get(l.depart) or {}).get("u_kv") or u_nom
        s_max = c.s_max(saison)
        lignes[nom] = {
            "en_service": f is not None,
            "p_mw": f["p_mw"] if f else None,               # signe : du départ vers l'arrivée
            "s_mva": f["s_mva"] if f else None,
            "charge_pct": f["charge_pct"] if f else None,
            "courant_a": round(f["s_mva"] * 1000 / (math.sqrt(3) * u)) if f else None,
            "courant_max_a": round(s_max * 1000 / (math.sqrt(3) * u_nom)),
            "s_max_mva": s_max, "type_pose": c.type_pose, "longueur_km": round(c.longueur_km, 1),
        }

    postes = {}
    for nom, p in topo.postes.items():
        v = flux["postes"].get(nom) or {}
        postes[nom] = {
            "u_kv": v.get("u_kv"), "u_pu": v.get("u_pu"),
            "conso_mw": conso.get(nom, p.conso.get(semaine)),  # demande connue, même si non alimentée
            "production_mw": production.get(nom, 0.0),
            "producteur": bool(noms.get(nom)) or nom in production,
            "noms_production": noms.get(nom, []),
            "transformateurs": len(p.transformateurs),
            "puissance_transfo_mva": sum(t.puissance_mva for t in p.transformateurs),
            "jeux_de_barres": len(p.jeux_de_barres),
            "couplage": len(p.jeux_de_barres) > 1,
        }

    tensions = [x["u_kv"] for x in postes.values() if x["u_kv"]]
    charges = [x["charge_pct"] for x in lignes.values() if x["charge_pct"] is not None]
    return {
        "saison": saison, "semaine": semaine, "converge": flux["converge"],
        "lignes": lignes, "postes": postes,
        "resume": {
            "production_mw": round(sum(production.values()), 1),
            "conso_mw": round(sum(conso.values()), 1),  # charge effectivement alimentée
            "pertes_mw": flux["pertes_mw"],
            "tension_min_kv": min(tensions, default=None), "tension_max_kv": max(tensions, default=None),
            "charge_max_pct": max(charges, default=None),
        },
        "avertissements": flux["avertissements"],
        "source": "Flux calculés (écoulement de charge AC), pas des mesures : consommation de la semaine, "
                  "production répartie sur les sites publics de l'île. La consommation par poste indique la demande "
                  "hebdomadaire ; le bilan ne compte que la charge alimentée.",
    }
