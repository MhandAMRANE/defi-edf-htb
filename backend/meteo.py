"""Les risques météo : relie la météo aux risques du réseau calculés par backend/visualisation.py.

Trois risques sont détectés pour une situation donnée (une date, avec ses consignations) :

  1. LIGNE CRITIQUE EXPOSÉE : une ligne dont la perte couperait des postes (risque N-1) subit ce jour-là des rafales
     ou un orage, qui la font tomber bien plus souvent que d'habitude.
  2. CHANTIER SOUS MAUVAIS TEMPS : une ligne consignée pour travaux subit des rafales ou un orage ; le travail
     en hauteur est suspendu, le chantier risque d'être prolongé.
  3. SECOURS AGGRAVÉ : un poste coupé est repris par les secours, mais le grand froid ou la forte chaleur font
     monter sa consommation, donc son déficit de secours.

La météo vient de la meilleure source disponible pour la date demandée :

    date demandée            source                                         exemple
    -----------------------  ---------------------------------------------  ---------------------------------------
    passée                   observation Météo-France (scripts/meteo_corse)  « rafales de 110 km/h le 15/07/2025 »
    d'aujourd'hui à J+15     prévision Open-Meteo (API gratuite, sans clé)   « rafales de 95 km/h prévues mardi »
    au-delà                  climatologie Météo-France 2005-2024             « en mars, 2 jours de rafales > 80 km/h »

Le module ne modifie pas le moteur N-1 : il lit la situation déjà calculée et l'enrichit.
Tous les seuils sont dans config/meteo.json ; les taux de défaut dans config/fragilite_climatique.json.
"""

import json
import math
import time
import urllib.parse
import urllib.request
from calendar import monthrange
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import text

RACINE = Path(__file__).resolve().parent.parent
CONFIG = RACINE / "config" / "meteo.json"
FRAGILITE = RACINE / "config" / "fragilite_climatique.json"
CODES_ORAGE = {95, 96, 99}          # codes météo OMM utilisés par Open-Meteo pour les orages
MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
        "septembre", "octobre", "novembre", "décembre"]
ORDRE = {"rouge": 0, "orange": 1}


def parametres() -> tuple[dict, dict]:
    """Relit les réglages à chaque appel : une modification du JSON s'applique sans redémarrer l'API."""
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    frag = json.loads(FRAGILITE.read_text(encoding="utf-8")) if FRAGILITE.exists() else {}
    return cfg, frag


def km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance à vol d'oiseau en km (formule de haversine)."""
    p = math.radians
    a = (math.sin(p(lat2 - lat1) / 2) ** 2
         + math.cos(p(lat1)) * math.cos(p(lat2)) * math.sin(p(lon2 - lon1) / 2) ** 2)
    return 6371 * 2 * math.asin(math.sqrt(a))


# ============================================================================ 1. trouver la météo
def choisir_source(jour: date, aujourd_hui: date, horizon_jours: int) -> str:
    """Passé -> observation ; d'aujourd'hui à l'horizon -> prévision ; au-delà -> climatologie."""
    if jour < aujourd_hui:
        return "observation"
    if (jour - aujourd_hui).days <= horizon_jours:
        return "prevision"
    return "climatologie"


def plus_proche(lat: float, lon: float, stations: list[dict], colonne: str) -> dict | None:
    """La station la plus proche qui a une valeur pour cette colonne (toutes ne mesurent pas tout)."""
    candidates = [s for s in stations if s.get(colonne) is not None]
    if not candidates:
        return None
    s = min(candidates, key=lambda s: km(lat, lon, s["lat"], s["lon"]))
    return {**s, "distance_km": round(km(lat, lon, s["lat"], s["lon"]))}


def tables_presentes(conn) -> bool:
    return conn.execute(text("SELECT to_regclass('public.meteo_climatologie')")).scalar() is not None


def observations(conn, points: dict[str, tuple], jour: date) -> dict[str, dict]:
    """Météo observée ce jour-là à la station Météo-France la plus proche de chaque point."""
    stations = [dict(r._mapping) for r in conn.execute(text("""
        SELECT s.nom, s.lat, s.lon, q.rafale_kmh, q.tx, q.tn, q.orage, q.neige, q.verglas
        FROM meteo_quotidien q JOIN meteo_stations s USING (num_poste) WHERE q.jour = :j"""), {"j": jour})]
    if not stations:
        return {}
    res = {}
    for cle, (lat, lon) in points.items():
        vent = plus_proche(lat, lon, stations, "rafale_kmh")
        orage = plus_proche(lat, lon, stations, "orage")
        temp = plus_proche(lat, lon, stations, "tn")
        res[cle] = {
            "source": "observation",
            "libelle": f"observé Météo-France, station {vent['nom']} ({vent['distance_km']} km)" if vent
                       else "observé Météo-France",
            "rafale_kmh": vent["rafale_kmh"] if vent else None,
            "orage": orage["orage"] if orage else None,
            "tmin": temp["tn"] if temp else None,
            "tmax": temp["tx"] if temp else None,
        }
    return res


def climatologie(conn, points: dict[str, tuple], mois: int) -> dict[str, dict]:
    """Nombre moyen de jours « à risque » de ce mois, à la station la plus proche (moyenne 2005-2024)."""
    stations = [dict(r._mapping) for r in conn.execute(text("""
        SELECT s.nom, s.lat, s.lon, c.jours_rafale_80, c.jours_rafale_100, c.jours_orage,
               c.jours_chaleur_35, c.jours_verglas
        FROM meteo_climatologie c JOIN meteo_stations s USING (num_poste) WHERE c.mois = :m"""), {"m": mois})]
    res = {}
    for cle, (lat, lon) in points.items():
        vent = plus_proche(lat, lon, stations, "jours_rafale_80")
        orage = plus_proche(lat, lon, stations, "jours_orage")
        temp = plus_proche(lat, lon, stations, "jours_chaleur_35")
        res[cle] = {
            "source": "climatologie",
            "libelle": f"climatologie 2005-2024 de {MOIS[mois - 1]}, station {vent['nom']} ({vent['distance_km']} km)"
                       if vent else f"climatologie de {MOIS[mois - 1]}",
            "jours_du_mois": monthrange(2025, mois)[1],
            "jours_rafale_80": vent["jours_rafale_80"] if vent else None,
            "jours_rafale_100": vent["jours_rafale_100"] if vent else None,
            "jours_orage": orage["jours_orage"] if orage else None,
            "jours_chaleur_35": temp["jours_chaleur_35"] if temp else None,
            "jours_verglas": temp["jours_verglas"] if temp else None,
        }
    return res


_cache: dict[tuple, tuple[float, dict]] = {}


def telecharger(url: str, params: dict, delai: float) -> list[dict]:
    """Appel HTTP à Open-Meteo (isolé pour pouvoir le remplacer dans les tests). Plusieurs points -> une liste."""
    with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(params)}", timeout=delai) as r:
        data = json.load(r)
    return data if isinstance(data, list) else [data]


def previsions(points: dict[str, tuple], jour: date, cfg: dict) -> dict[str, dict]:
    """Prévision Open-Meteo du jour demandé, pour tous les points en UN SEUL appel. Gardée en cache 30 minutes."""
    cles = sorted(points)
    cle_cache = (jour, tuple((round(points[c][0], 3), round(points[c][1], 3)) for c in cles))
    if cle_cache in _cache and time.time() - _cache[cle_cache][0] < cfg["cache_minutes"] * 60:
        return _cache[cle_cache][1]
    reponses = telecharger(cfg["open_meteo_url"], {
        "latitude": ",".join(f"{points[c][0]:.4f}" for c in cles),
        "longitude": ",".join(f"{points[c][1]:.4f}" for c in cles),
        "daily": "wind_gusts_10m_max,temperature_2m_max,temperature_2m_min,weather_code",
        "wind_speed_unit": "kmh",
        "timezone": "Europe/Paris",
        "start_date": jour.isoformat(),
        "end_date": jour.isoformat(),
    }, cfg["delai_max_secondes"])
    res = {}
    for cle, rep in zip(cles, reponses):
        d = rep["daily"]
        res[cle] = {
            "source": "prevision",
            "libelle": "prévision Open-Meteo (modèles Météo-France)",
            "rafale_kmh": d["wind_gusts_10m_max"][0],
            "orage": d["weather_code"][0] in CODES_ORAGE if d["weather_code"][0] is not None else None,
            "tmin": d["temperature_2m_min"][0],
            "tmax": d["temperature_2m_max"][0],
        }
    _cache[cle_cache] = (time.time(), res)
    return res


def meteo_des_points(conn, points: dict[str, tuple], jour: date, cfg: dict,
                     aujourd_hui: date | None = None) -> tuple[str, dict[str, dict], list[str]]:
    """Renvoie (source utilisée, météo par point, avertissements). Une source qui échoue passe à la suivante."""
    sources = cfg["sources"]
    avert = []
    voulue = choisir_source(jour, aujourd_hui or date.today(), sources["horizon_prevision_jours"])
    tables = tables_presentes(conn)
    if voulue == "prevision":
        try:
            return "prevision", previsions(points, jour, sources), avert
        except Exception as e:                                      # pas de réseau, API en panne…
            avert.append(f"Prévision Open-Meteo injoignable ({type(e).__name__}) : climatologie utilisée.")
    if voulue == "observation" and tables:
        obs = observations(conn, points, jour)
        if obs:
            return "observation", obs, avert
        avert.append("Pas d'observation Météo-France ce jour-là : climatologie utilisée.")
    if not tables:
        avert.append("Données Météo-France absentes : lancer « python -m scripts.meteo_corse --telecharger ».")
        return "indisponible", {}, avert
    return "climatologie", climatologie(conn, points, jour.month), avert


# ============================================================================ 2. évaluer les risques
def facteur_defaut(m: dict, frag: dict) -> float | None:
    """Combien de fois plus de risques de défaut ce jour-là qu'un jour moyen (config/fragilite_climatique.json).
    Exemple : rafales de 110 km/h -> taux de fond (0,6/100 km/an ≈ 0,0016/jour) + 0,02 -> environ ×13."""
    taux = frag.get("aerien", {})
    if m["source"] == "climatologie" or not taux:
        return None
    fond = taux["fond_par_an"] / 365
    par_jour = taux.get("par_jour", {})
    r = m.get("rafale_kmh") or 0
    supplement = (par_jour.get("rafale_130", 0) if r >= 130 else par_jour.get("rafale_100_130", 0) if r >= 100
                  else par_jour.get("rafale_80_100", 0) if r >= 80 else 0)
    if m.get("orage"):
        supplement += par_jour.get("orage", 0)
    return round((fond + supplement) / fond, 1)


def proba_mois(m: dict, *colonnes: str) -> float | None:
    """Climatologie : part des jours du mois concernés (ex. 3 jours de rafales sur 31 -> 0,10)."""
    valeurs = [m.get(c) for c in colonnes if m.get(c) is not None]
    return min(1.0, sum(valeurs) / m["jours_du_mois"]) if valeurs else None


def decrire(m: dict) -> str:
    """La météo en une phrase lisible."""
    if m["source"] == "climatologie":
        morceaux = []
        if m.get("jours_rafale_80") is not None:
            morceaux.append(f"{m['jours_rafale_80']:.1f} jour(s) de rafales > 80 km/h")
        if m.get("jours_orage") is not None:
            morceaux.append(f"{m['jours_orage']:.1f} jour(s) d'orage")
        return "en moyenne " + " et ".join(morceaux) + " par mois" if morceaux else "climatologie incomplète"
    morceaux = []
    if m.get("rafale_kmh") is not None:
        morceaux.append(f"rafales de {m['rafale_kmh']:.0f} km/h")
    if m.get("orage"):
        morceaux.append("orage")
    if m.get("tmin") is not None and m.get("tmax") is not None:
        morceaux.append(f"{m['tmin']:.0f} à {m['tmax']:.0f} °C")
    return ", ".join(morceaux) or "météo incomplète"


def risque_ligne_critique(ligne: str, risque_n1: dict, m: dict, cfg: dict, frag: dict) -> dict | None:
    """Risque 1. risque_n1 = un élément de situation["risques"] (postes coupés, MW, déficit)."""
    c = cfg["ligne_critique"]
    if m["source"] == "climatologie":
        p = proba_mois(m, "jours_rafale_80", "jours_orage")
        niveau = ("rouge" if p is not None and p >= c["climatologie_danger"]
                  else "orange" if p is not None and p >= c["climatologie_vigilance"] else None)
    else:
        r = m.get("rafale_kmh") or 0
        niveau = ("rouge" if r >= c["rafale_danger_kmh"] or (m.get("orage") and c["orage_est_danger"])
                  else "orange" if r >= c["rafale_vigilance_kmh"] or m.get("orage") else None)
    if not niveau:
        return None
    postes = ", ".join(p["poste"] for p in risque_n1["postes"])
    facteur = facteur_defaut(m, frag)
    consequence = f"Si elle tombe, {risque_n1['nb_postes']} poste(s) coupé(s) : {postes}"
    if risque_n1.get("conso_mw") is not None:
        consequence += f", {risque_n1['conso_mw']:.1f} MW"
    if risque_n1.get("deficit_mw"):
        consequence += f", dont {risque_n1['deficit_mw']:.1f} MW non repris par les secours"
    return {
        "type": "ligne_critique", "niveau": niveau, "ouvrage": ligne,
        "titre": f"Ligne critique exposée : {ligne}",
        "constat": decrire(m) + (f" : risque de défaut ×{facteur} par rapport à un jour moyen" if facteur else ""),
        "consequence": consequence + ".",
        "action": ("Reporter si possible les travaux qui rendent cette ligne critique, ou pré-positionner les "
                   "moyens de secours et renforcer la surveillance de la ligne."),
        "meteo": m,
    }


def risque_chantier(ligne: str, motif: str | None, m: dict, cfg: dict) -> dict | None:
    """Risque 2. Une ligne consignée (travaux) sous des conditions qui interdisent le travail en hauteur."""
    c = cfg["chantier"]
    if m["source"] == "climatologie":
        p = proba_mois(m, "jours_rafale_80", "jours_orage")
        if p is None or p < c["climatologie_vigilance"]:
            return None
        niveau, constat = "orange", f"{decrire(m)} : jours d'arrêt possibles"
    else:
        r = m.get("rafale_kmh") or 0
        if not (r >= c["rafale_arret_kmh"] or (m.get("orage") and c["orage_arret"])):
            return None
        niveau, constat = "orange", (f"{decrire(m)} : au-delà de {c['rafale_arret_kmh']} km/h ou en cas d'orage, "
                                     "le travail en hauteur est suspendu")
    return {
        "type": "chantier", "niveau": niveau, "ouvrage": ligne,
        "titre": f"Chantier sous mauvais temps : {ligne}" + (f" ({motif})" if motif else ""),
        "constat": constat,
        "consequence": "Le chantier risque d'être interrompu : la consignation, et les risques N-1 qu'elle crée, "
                       "peuvent durer plus longtemps que prévu.",
        "action": "Confirmer la météo la veille et prévoir un jour de réserve dans le planning.",
        "meteo": m,
    }


def risque_secours(secours: dict, m: dict, cfg: dict) -> dict | None:
    """Risque 3. secours = un élément de situation["coupes"] (poste coupé, conso, reprise, déficit)."""
    c = cfg["secours"]
    poste, conso, reprise = secours["poste"], secours.get("conso_mw"), secours.get("reprise_mw")
    if m["source"] == "climatologie":
        chaud, gel = m.get("jours_chaleur_35") or 0, m.get("jours_verglas") or 0
        if max(chaud, gel) < c["climatologie_jours_vigilance"]:
            return None
        cause = "forte chaleur" if chaud >= gel else "gel"
        return {
            "type": "secours", "niveau": "orange", "ouvrage": poste,
            "titre": f"Secours fragilisé par la météo : {poste}",
            "constat": f"en moyenne {max(chaud, gel):.1f} jour(s) de {cause} ce mois-ci",
            "consequence": "Les jours de " + cause + ", la consommation dépasse la pointe habituelle : "
                           "le déficit de secours peut être plus grand que celui affiché.",
            "action": "Vérifier la marge de secours avant de confirmer les travaux sur cette période.",
            "meteo": m,
        }
    if conso is None or reprise is None or m.get("tmin") is None or m.get("tmax") is None:
        return None
    hausse, cause = 0.0, None
    if m["tmin"] < c["froid_seuil_tmin"]:
        hausse, cause = c["froid_hausse_par_degre"] * (c["froid_seuil_tmin"] - m["tmin"]), "grand froid"
    elif m["tmax"] > c["chaleur_seuil_tmax"]:
        hausse, cause = c["chaleur_hausse_par_degre"] * (m["tmax"] - c["chaleur_seuil_tmax"]), "forte chaleur"
    if not cause:
        return None
    conso_meteo = conso * (1 + hausse)
    deficit_avant = max(0.0, conso - reprise)
    deficit_meteo = max(0.0, conso_meteo - reprise)
    niveau = "rouge" if deficit_meteo > 0 and deficit_meteo >= deficit_avant + 0.5 else "orange"
    return {
        "type": "secours", "niveau": niveau, "ouvrage": poste,
        "titre": f"Secours aggravé par le {cause} : {poste}",
        "constat": f"{decrire(m)} : consommation +{hausse * 100:.0f} %",
        "consequence": (f"Consommation estimée {conso_meteo:.1f} MW au lieu de {conso:.1f} MW, pour {reprise:.1f} MW "
                        f"reprenables : déficit {deficit_meteo:.1f} MW au lieu de {deficit_avant:.1f} MW."),
        "action": "Mobiliser des moyens de secours supplémentaires (groupe électrogène, report de charge HTA).",
        "deficit_mw": round(deficit_meteo, 1),
        "meteo": m,
    }


# ============================================================================ 3. assembler
def points_de_la_situation(sit: dict) -> tuple[dict[str, tuple], dict[str, dict], list[dict], list[dict]]:
    """Les lieux où il faut la météo : milieu des lignes critiques et des lignes en chantier, postes coupés."""
    coord = {p["nom"]: (p["lat"], p["lon"]) for p in sit["postes"]}
    par_ouvrage = {l["ouvrage"]: l for l in sit["lignes"]}
    milieu = lambda l: ((coord[l["depart"]][0] + coord[l["arrivee"]][0]) / 2,
                        (coord[l["depart"]][1] + coord[l["arrivee"]][1]) / 2)
    critiques = {r["ouvrage"]: r for r in sit["risques"] if r["type"] == "ligne" and r["ouvrage"] in par_ouvrage}
    chantiers = [i for i in sit["indisponibles"]
                 if i["type"] == "ligne" and i["etat"] in ("consigne", "consigne_fictif") and i["id"] in par_ouvrage]
    points = {f"ligne:{par_ouvrage[o]['nom']}": milieu(par_ouvrage[o]) for o in critiques}
    points |= {f"ligne:{par_ouvrage[c['id']]['nom']}": milieu(par_ouvrage[c["id"]]) for c in chantiers}
    points |= {f"poste:{c['poste']}": coord[c["poste"]] for c in sit["coupes"] if c["poste"] in coord}
    return points, critiques, chantiers, par_ouvrage


def evaluer(sit: dict, meteo: dict[str, dict], cfg: dict, frag: dict, souterraines: set[str] = frozenset()) -> list[dict]:
    """Les risques météo d'une situation, à partir de la météo de chaque point (fonction pure, sans base ni réseau)."""
    _, critiques, chantiers, par_ouvrage = points_de_la_situation(sit)
    risques = []
    for o, r in critiques.items():
        nom = par_ouvrage[o]["nom"]
        m = meteo.get(f"ligne:{nom}")
        if m and nom not in souterraines:            # une ligne souterraine ne craint ni le vent ni la foudre
            risques.append(risque_ligne_critique(nom, r, m, cfg, frag))
    for c in chantiers:
        nom = par_ouvrage[c["id"]]["nom"]
        m = meteo.get(f"ligne:{nom}")
        if m:
            risques.append(risque_chantier(nom, c.get("motif"), m, cfg))
    for s in sit["coupes"]:
        m = meteo.get(f"poste:{s['poste']}")
        if m:
            risques.append(risque_secours(s, m, cfg))
    risques = [r for r in risques if r]
    risques.sort(key=lambda r: (ORDRE[r["niveau"]], r["type"], r["ouvrage"]))
    return risques


def lignes_souterraines(conn) -> set[str]:
    return {r.nom for r in conn.execute(text("SELECT nom FROM lignes WHERE type_pose = 'souterrain'"))}


def risques_meteo(conn, sit: dict, aujourd_hui: date | None = None) -> dict:
    """Point d'entrée de l'API : la situation (déjà calculée) enrichie des risques météo."""
    cfg, frag = parametres()
    instant = sit["instant"] if isinstance(sit["instant"], datetime) else datetime.fromisoformat(str(sit["instant"]))
    points, critiques, chantiers, _ = points_de_la_situation(sit)
    source, meteo, avert = (meteo_des_points(conn, points, instant.date(), cfg, aujourd_hui)
                            if points else ("aucune", {}, []))
    risques = evaluer(sit, meteo, cfg, frag, lignes_souterraines(conn))
    return {
        "instant": instant,
        "source": source,
        "verifies": {"lignes_critiques": len(critiques), "chantiers": len(chantiers), "postes_secourus": len(sit["coupes"])},
        "resume": {n: sum(r["niveau"] == n for r in risques) for n in ("rouge", "orange")},
        "risques": risques,
        "avertissements": avert,
        "hypotheses": [
            "Seuils de rafales, d'arrêt de chantier et de thermosensibilité : hypothèses de config/meteo.json, à valider par EDF.",
            "Taux de défaut selon la météo : hypothèses de config/fragilite_climatique.json, non calées sur l'historique.",
            "La météo d'une ligne est celle de la station la plus proche de son milieu (relief non pris en compte).",
        ],
    }
