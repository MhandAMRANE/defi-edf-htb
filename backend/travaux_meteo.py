"""Avis météo comparatif des créneaux, à partir de la grille horaire de la carte."""

import json
from datetime import datetime, timedelta

from sqlalchemy import text

from backend import meteo_horaire, secours

POSES = {"aerien", "souterrain", "aero_souterrain"}
PHENOMENES = ("rafales_fortes", "orage", "neige", "verglas", "chaleur")


def charger_ligne(conn, ligne_id: int) -> dict:
    """Lire les seules données techniques utiles ; aucun appel météo dans cette connexion."""
    base = conn.execute(text("""SELECT l.type_pose,
        CASE WHEN GeometryType(l.trace) IN ('LINESTRING', 'MULTILINESTRING')
             THEN ST_Length(l.trace::geography) / 1000 END AS longueur_trace_km,
        ST_Y(d.position) AS depart_lat, ST_X(d.position) AS depart_lon,
        ST_Y(a.position) AS arrivee_lat, ST_X(a.position) AS arrivee_lon,
        d.position_estimee AS depart_estime, a.position_estimee AS arrivee_estime
        FROM lignes l LEFT JOIN postes d ON d.id = l.poste_depart_id
        LEFT JOIN postes a ON a.id = l.poste_arrivee_id WHERE l.id = :id"""), {"id": ligne_id}).mappings().one_or_none()
    resultat = {"latitude": None, "longitude": None, "pose": None, "caracteristiques": None,
                "raison": "Caractéristiques de ligne indisponibles."}
    if base is None:
        return resultat
    enrichie = None
    if conn.execute(text("SELECT to_regclass('caracteristiques_lignes')")).scalar():
        enrichie = conn.execute(text("""SELECT type_pose, longueur_trace_km, longueur_souterraine_km
            FROM caracteristiques_lignes WHERE ligne_id = :id"""), {"id": ligne_id}).mappings().one_or_none()
    valeurs = enrichie if enrichie is not None else base
    pose = valeurs.get("type_pose")
    resultat["pose"] = pose if pose in POSES else None
    if not all(secours._nombre(base.get(f"{bout}_lat"), -90, 90)
               and secours._nombre(base.get(f"{bout}_lon"), -180, 180) for bout in ("depart", "arrivee")) \
            or base.get("depart_estime") or base.get("arrivee_estime"):
        resultat["raison"] = "Position géographique fiable de la ligne indisponible."
        return resultat
    resultat.update(latitude=(base["depart_lat"] + base["arrivee_lat"]) / 2,
                     longitude=(base["depart_lon"] + base["arrivee_lon"]) / 2)
    total = valeurs.get("longueur_trace_km")
    souterrain = valeurs.get("longueur_souterraine_km") if enrichie is not None else total if pose == "souterrain" else 0 if pose == "aerien" else None
    if pose not in POSES:
        resultat["raison"] = "Type de pose de la ligne inconnu."
    elif not secours._nombre(total, 0) or total <= 0 or not secours._nombre(souterrain, 0, total):
        resultat["raison"] = "Longueur de tracé ou proportions aériennes et souterraines inconnues."
    elif (pose == "aerien" and souterrain != 0) or (pose == "souterrain" and souterrain != total) \
            or (pose == "aero_souterrain" and not 0 < souterrain < total):
        resultat["raison"] = "Le type de pose et les longueurs aériennes et souterraines sont contradictoires."
    else:
        resultat.update(caracteristiques={"longueur_trace_km": total, "longueur_souterraine_km": souterrain}, raison=None)
    return resultat


def _heures(debut: datetime, fin: datetime, cache: dict) -> list[int]:
    """Heures réelles chevauchant [début, fin[ en heure civile, y compris les 23/25 h."""
    resultat, jour = [], debut.date()
    while jour <= fin.date():
        if jour not in cache:
            cache[jour] = [(instant, datetime.fromtimestamp(instant, meteo_horaire.PARIS).replace(tzinfo=None))
                           for instant in meteo_horaire._heures(jour)]
        resultat.extend(instant for instant, local in cache[jour] if local < fin and local + timedelta(hours=1) > debut)
        jour += timedelta(days=1)
    return resultat


def _resume(heures: list[int], profil: dict, observations: dict, raisons: dict) -> dict:
    resultat = {"etat": "indisponible", "sources": [], "heures_evaluees": 0, "heures_totales": len(heures),
                "pose": profil.get("pose"), "temperature_max_c": None, "rafale_max_kmh": None,
                "phenomenes": [], "indice": None, "raison": profil.get("raison"), "heure_critique": None}
    if profil.get("caracteristiques") is None:
        return resultat
    carac = profil["caracteristiques"]
    aerien = carac["longueur_trace_km"] > carac["longueur_souterraine_km"]
    souterrain = carac["longueur_souterraine_km"] > 0
    phenomenes, probabilites, temperatures, rafales, sources = set(), [], [], [], []
    for instant in heures:
        if instant not in observations:
            continue
        p, conditions, source = observations[instant]
        if source and source not in sources:
            sources.append(source)
        if p is not None:
            probabilites.append((p, instant))
        temperature, rafale = conditions["temperature_c"], conditions["rafale_kmh"]
        if secours._nombre(temperature):
            temperatures.append(temperature)
        if secours._nombre(rafale, 0):
            rafales.append(rafale)
        if aerien:
            if secours._nombre(rafale, 80):
                phenomenes.add("rafales_fortes")
            phenomenes.update(phe for phe in ("orage", "neige", "verglas") if conditions[phe] is True)
        if souterrain and secours._nombre(temperature, 35):
            phenomenes.add("chaleur")
    resultat.update(sources=sources, heures_evaluees=len(probabilites),
                     temperature_max_c=round(max(temperatures), 1) if temperatures else None,
                     rafale_max_kmh=round(max(rafales), 1) if rafales else None,
                     phenomenes=[p for p in PHENOMENES if p in phenomenes])
    if heures and len(probabilites) == len(heures):
        pic, instant = max(probabilites, key=lambda p: p[0])
        resultat.update(etat="complete", indice=round(pic * 100, 6), raison=None,
                         heure_critique=datetime.fromtimestamp(instant, meteo_horaire.PARIS).strftime("%Y-%m-%dT%H:%M"))
    else:
        if any(instant in observations for instant in heures):
            resultat["etat"] = "partielle"
        manques = list(dict.fromkeys(raisons.get(datetime.fromtimestamp(t, meteo_horaire.PARIS).date())
                                    for t in heures if t not in observations))
        resultat["raison"] = "; ".join(r for r in manques if r) or "Conditions météorologiques incomplètes pour le type de pose."
    return resultat


def classer(candidats: list[dict], profil: dict | None, nb: int = 5) -> list[dict]:
    """Robustesse d'abord, puis pic météo comparable ; un inconnu n'est jamais un risque nul."""
    if not candidats or nb <= 0:
        return []
    profil = profil or {"pose": None, "caracteristiques": None, "raison": "Caractéristiques de ligne indisponibles."}
    cache = {}
    plages = [(candidat, _heures(candidat["debut"], candidat["fin"], cache)) for candidat in candidats]
    utiles = {h for _, heures in plages for h in heures}
    observations, raisons = {}, {}
    if utiles and profil.get("caracteristiques") is not None:
        jours = sorted({datetime.fromtimestamp(t, meteo_horaire.PARIS).date() for t in utiles})
        try:
            reponses = meteo_horaire.service.lire_jours_au_point(jours, profil["latitude"], profil["longitude"])
        except (OSError, ValueError):
            reponses = {}
        fragilite = json.loads((secours.RACINE / "config/fragilite_climatique.json").read_text(encoding="utf-8"))
        for jour in jours:
            reponse = reponses.get(jour) or {}
            raisons[jour] = reponse.get("raison") or "Aucune donnée météo disponible à cette heure."
            if not reponse.get("disponible") or not reponse.get("grille"):
                continue
            for i, repere in enumerate(reponse["grille"]["heures"]):
                if repere["instant"] not in utiles:
                    continue
                grille = meteo_horaire.grille_a_l_indice(reponse, i)
                if grille is None:
                    continue
                conditions = meteo_horaire.conditions_au_point(grille, profil["latitude"], profil["longitude"])
                p = secours._probabilite_journaliere(profil["caracteristiques"], conditions, fragilite)
                observations[repere["instant"]] = (p, conditions, reponse.get("source"))
    resultat = [{**candidat, "meteo": _resume(heures, profil, observations, raisons)} for candidat, heures in plages]
    return sorted(resultat, key=lambda c: (-c["score_minimum"], c["meteo"]["etat"] != "complete",
                                          c["meteo"]["indice"] if c["meteo"]["indice"] is not None else float("inf"), c["debut"]))[:nb]
