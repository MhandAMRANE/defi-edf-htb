"""Préparer l’archive locale depuis le fichier horaire public Météo-France de Corse."""

import argparse
import csv
from datetime import datetime, timedelta
import gzip
import hashlib
import json
from pathlib import Path

parseur = argparse.ArgumentParser(description=__doc__)
parseur.add_argument('source', type=Path, help='Fichier H_20_latest-2025-2026.csv.gz public de Météo-France')
parseur.add_argument('--precedent', type=Path, help='Archive horaire précédente contenant la dernière heure UTC de 2024')
parseur.add_argument('--sortie', type=Path, default=Path(__file__).resolve().parent.parent / 'config/meteo_horaire_corse.json.gz')
arguments = parseur.parse_args()
source, destination = arguments.source, arguments.sortie
stations, indices, heures = [], {}, {}

def mesure(r, champ, minimum, maximum, facteur=1):
    if not r[champ] or r['Q' + champ] not in ('1', '9'):
        return None
    valeur = float(r[champ]) * facteur
    return round(valeur, 2) if minimum <= valeur <= maximum else None

def importer(fichier, heure_requise=None):
    with gzip.open(fichier, 'rt', encoding='utf-8-sig') as f:
        for r in csv.DictReader(f, delimiter=';'):
            h = r['AAAAMMJJHH']
            if heure_requise is not None and h != heure_requise:
                continue
            if float(r['ALTI']) > 1500:
                continue
            temperature = mesure(r, 'T', -90, 65)
            rafale = mesure(r, 'FXI', 0, 500, 3.6)
            code = mesure(r, 'WW', 0, 99)
            if temperature is None and rafale is None and code is None:
                continue
            cle = (r['NUM_POSTE'], r['LAT'], r['LON'])
            if cle not in indices:
                indices[cle] = len(stations)
                stations.append({'id': r['NUM_POSTE'], 'nom': r['NOM_USUEL'], 'lat': float(r['LAT']), 'lon': float(r['LON'])})
            heures.setdefault(h, []).append([indices[cle], temperature, rafale, int(code) if code is not None else None])


importer(source)
sources = [{'fichier': source.name, 'sha256': hashlib.sha256(source.read_bytes()).hexdigest()}]
if arguments.precedent:
    premiere_heure = datetime.strptime(min(heures), '%Y%m%d%H')
    heure_requise = (premiere_heure - timedelta(hours=1)).strftime('%Y%m%d%H')
    importer(arguments.precedent, heure_requise)
    if heure_requise not in heures:
        raise ValueError(f'Observation de début de période absente à {heure_requise} UTC')
    sources.append({'fichier': arguments.precedent.name,
                    'sha256': hashlib.sha256(arguments.precedent.read_bytes()).hexdigest(),
                    'heures_retenues': [heure_requise]})

donnees = {
    'source': 'Observations horaires Météo-France',
    'url': 'https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires',
    'fichier': source.name, 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'sources': sources,
    'fuseau': 'UTC', 'code_meteo': 'wmo_4677',
    'debut': min(heures), 'fin': max(heures), 'stations': stations, 'heures': heures,
}
with destination.open('wb') as f:
    with gzip.GzipFile(filename='', mode='wb', fileobj=f, mtime=0) as g:
        g.write(json.dumps(donnees, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode())
print(destination.name, destination.stat().st_size, 'octets', len(stations), 'stations', len(heures), 'heures UTC', min(heures), max(heures))
