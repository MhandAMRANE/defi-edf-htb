"""Observations horaires publiques de Corse, chargées depuis l'archive embarquée."""

from datetime import datetime, timezone
from functools import lru_cache
import gzip
import json
import math
from pathlib import Path
from zoneinfo import ZoneInfo

FICHIER = Path(__file__).resolve().parent.parent / 'config/meteo_horaire_corse.json.gz'
DISTANCE_MAX_KM = 100
PARIS = ZoneInfo('Europe/Paris')


@lru_cache(maxsize=1)
def _archive():
    try:
        with gzip.open(FICHIER, 'rt', encoding='utf-8') as flux:
            return json.load(flux)
    except (OSError, ValueError):
        return None


@lru_cache(maxsize=1)
def _voisins(latitudes, longitudes):
    archive = _archive()
    if archive is None:
        return []
    resultat = []
    for lat in latitudes:
        for lon in longitudes:
            distances = []
            for i, station in enumerate(archive['stations']):
                dy = math.radians(station['lat'] - lat)
                dx = math.radians(station['lon'] - lon)
                a = math.sin(dy / 2) ** 2 + math.cos(math.radians(lat)) * math.cos(math.radians(station['lat'])) * math.sin(dx / 2) ** 2
                distance = 6371 * 2 * math.asin(min(1, math.sqrt(a)))
                if distance <= DISTANCE_MAX_KM:
                    distances.append((distance, i))
            resultat.append(sorted(distances))
    return resultat


def _mesure(voisins, mesures, colonne):
    total, poids_total, nombre = 0.0, 0.0, 0
    for distance, station in voisins:
        valeur = mesures.get(station, (None, None, None))[colonne]
        if valeur is None:
            continue
        # Le temps présent est une catégorie. Il suit la station renseignée la plus proche.
        if colonne == 2 or distance < 0.01:
            return valeur
        poids = 1 / max(distance, 0.1) ** 2
        total += valeur * poids
        poids_total += poids
        nombre += 1
        if nombre == 4:
            break
    return round(total / poids_total, 2) if poids_total else None


@lru_cache(maxsize=32)
def lire(jour, latitudes, longitudes, heures):
    archive = _archive()
    if archive is None:
        return None
    voisins = _voisins(latitudes, longitudes)
    temperatures, rafales, codes = [], [], []
    present = False
    for instant in heures:
        cle = datetime.fromtimestamp(instant, timezone.utc).strftime('%Y%m%d%H')
        valeurs = archive['heures'].get(cle, [])
        present = present or bool(valeurs)
        mesures = {s: (t, r, c) for s, t, r, c in valeurs}
        temperatures.append([_mesure(v, mesures, 0) for v in voisins])
        rafales.append([_mesure(v, mesures, 1) for v in voisins])
        codes.append([_mesure(v, mesures, 2) for v in voisins])
    if not present:
        return None
    return {
        'jour': jour.isoformat(), 'disponible': True, 'source': archive['source'],
        'fournisseur': 'meteo_france', 'source_url': archive['url'], 'raison': None,
        'grille': {
            'latitudes': list(latitudes), 'longitudes': list(longitudes),
            'heures': [{'instant': t, 'local': datetime.fromtimestamp(t, PARIS).strftime('%Y-%m-%dT%H:%M')} for t in heures],
            'temperatures': temperatures, 'rafales': rafales, 'codes': codes,
            'code_meteo': 'wmo_4677',
        },
    }
