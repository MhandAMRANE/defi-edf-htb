"""Températures horaires réelles d'Open-Meteo pour la date de consultation.

Archives ERA5 et prévisions à court terme ; cache journalier partagé par A/B.
Aucun état du réseau n'est envoyé au fournisseur, seulement une grille publique de Corse.
"""
from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone
import json
import math
from threading import Lock
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

# Maillage resserré sur la Corse et étendu en mer pour un champ continu.
LATITUDES = [40.5, 41.0, 41.2, 41.35, 41.5, 41.65, 41.8, 41.95, 42.1, 42.25, 42.4, 42.55, 42.7, 42.85, 43.0, 43.2, 43.5, 44.0]
LONGITUDES = [6.5, 7.5, 8.2, 8.45, 8.65, 8.85, 9.05, 9.25, 9.45, 9.65, 9.9, 10.5, 11.5, 12.5]
POINTS = [(lat, lon) for lat in LATITUDES for lon in LONGITUDES]

PARIS = ZoneInfo("Europe/Paris")


def _heures(jour):
    debut = int(datetime.combine(jour, datetime.min.time(), PARIS).timestamp())
    fin = int(datetime.combine(jour + timedelta(days=1), datetime.min.time(), PARIS).timestamp())
    return list(range(debut, fin, 3600))


def _charger(jour, archive):
    params = {
        "latitude": ",".join(str(p[0]) for p in POINTS),
        "longitude": ",".join(str(p[1]) for p in POINTS),
        "hourly": "temperature_2m", "temperature_unit": "celsius",
        "start_date": datetime.fromtimestamp(_heures(jour)[0], timezone.utc).date().isoformat(),
        "end_date": datetime.fromtimestamp(_heures(jour)[-1], timezone.utc).date().isoformat(),
        "timezone": "UTC", "timeformat": "unixtime",
    }
    if archive and jour >= date(2022, 11, 24):
        params["models"] = "icon_eu"
        base = "https://historical-forecast-api.open-meteo.com/v1/forecast"
    elif archive:
        params["models"] = "era5"
        base = "https://archive-api.open-meteo.com/v1/archive"
    else:
        params["forecast_days"] = 16
        base = "https://api.open-meteo.com/v1/forecast"
    req = Request(base + "?" + urlencode(params), headers={"Accept": "application/json", "User-Agent": "HTB-Corse-Prototype/1.0"})
    with urlopen(req, timeout=12) as reponse:
        contenu = reponse.read(2_000_001)
    if len(contenu) > 2_000_000:
        raise ValueError("Réponse météo trop volumineuse")
    return json.loads(contenu)


def _normaliser(data, jour):
    if not isinstance(data, list) or len(data) != len(POINTS):
        raise ValueError("Grille météo incomplète")
    heures = _heures(jour)
    temperatures = [[] for _ in heures]
    for point in data:
        horaire = point.get("hourly", {}) if isinstance(point, dict) else {}
        temps = horaire.get("time")
        if not isinstance(temps, list) or not all(type(t) is int for t in temps) or temps != sorted(set(temps)):
            raise ValueError("Heures météo incohérentes")
        indices = {t: i for i, t in enumerate(temps)}
        if not all(t in indices for t in heures) or point.get("hourly_units", {}).get("temperature_2m") != "°C":
            raise ValueError("Heures ou unités météo incohérentes")
        valeurs = horaire.get("temperature_2m")
        if not isinstance(valeurs, list) or len(valeurs) != len(temps):
            raise ValueError("Températures horaires incomplètes")
        for i, t in enumerate(heures):
            v = valeurs[indices[t]]
            connue = not isinstance(v, bool) and isinstance(v, (int, float)) and math.isfinite(v) and -90 <= v <= 65
            temperatures[i].append(v if connue else None)
    return {
        "latitudes": LATITUDES, "longitudes": LONGITUDES,
        "heures": [{"instant": t, "local": datetime.fromtimestamp(t, PARIS).strftime("%Y-%m-%dT%H:%M")} for t in heures],
        "temperatures": temperatures,
    }


class ServiceMeteoHoraire:
    def __init__(self, maintenant=None):
        self.maintenant = maintenant or (lambda: datetime.now(PARIS).date())
        self._cache = OrderedDict()
        self._verrou = Lock()

    def lire(self, jour: date):
        aujourd_hui = self.maintenant()
        if jour < date(1940, 1, 1) or jour > aujourd_hui + timedelta(days=15):
            return {"jour": jour.isoformat(), "disponible": False, "grille": None,
                    "raison": "Aucune donnée météo disponible à cette date. Les prévisions gratuites vont jusqu’à 16 jours ; les archives commencent en 1940.",
                    "source": None}
        archive = jour < aujourd_hui - timedelta(days=5)
        cle = (jour, archive)
        with self._verrou:
            if cle in self._cache:
                expiration, valeur = self._cache[cle]
                if time.monotonic() < expiration:
                    self._cache.move_to_end(cle)
                    return valeur
            try:
                grille = _normaliser(_charger(jour, archive), jour)
                valeur = {"jour": jour.isoformat(), "disponible": True, "grille": grille,
                          "source": ("Archive ICON-EU · DWD" if jour >= date(2022, 11, 24) else "Archive ERA5") if archive else "Prévision Open-Meteo", "raison": None}
                duree = 7 * 86400 if archive else 1800
            except (OSError, ValueError, TypeError, KeyError):
                valeur = {"jour": jour.isoformat(), "disponible": False, "grille": None,
                          "source": None, "raison": "Le service météo est momentanément indisponible. Réessayez dans quelques minutes."}
                duree = 60
            self._cache[cle] = (time.monotonic() + duree, valeur)
            self._cache.move_to_end(cle)
            while len(self._cache) > 32:
                self._cache.popitem(last=False)
            return valeur


service = ServiceMeteoHoraire()
