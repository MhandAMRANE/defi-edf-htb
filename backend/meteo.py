"""Grille des températures actuelles sur la Corse, sans lecture des données du réseau."""
from datetime import datetime, timezone
import json
import math
from threading import Lock
import time
from urllib.parse import urlencode
import urllib.request

LATITUDES = [round(41.3 + i * 1.75 / 11, 5) for i in range(12)]
LONGITUDES = [round(8.4 + i * 1.25 / 7, 5) for i in range(8)]
POINTS = [(lat, lon) for lat in LATITUDES for lon in LONGITUDES]
URL = "https://api.open-meteo.com/v1/forecast?" + urlencode({
    "latitude": ",".join(str(p[0]) for p in POINTS),
    "longitude": ",".join(str(p[1]) for p in POINTS),
    "current": "temperature_2m", "temperature_unit": "celsius",
    "timeformat": "unixtime", "timezone": "UTC", "forecast_days": 1,
})

def _telecharger():
    requete = urllib.request.Request(URL, headers={"Accept": "application/json", "User-Agent": "HTB-Corse-Prototype/1.0"})
    with urllib.request.urlopen(requete, timeout=10) as reponse:
        contenu = reponse.read(1_000_001)
    if len(contenu) > 1_000_000:
        raise ValueError("Réponse météo trop volumineuse")
    return json.loads(contenu)

def _grille(data):
    if not isinstance(data, list) or len(data) != len(POINTS):
        raise ValueError("Grille météo incomplète")
    temperatures, instants = [], set()
    maintenant = time.time()
    for point in data:
        courant = point.get("current") if isinstance(point, dict) else None
        if not isinstance(courant, dict):
            raise ValueError("Point météo absent")
        instant = courant.get("time")
        if isinstance(instant, bool) or not isinstance(instant, int) or not maintenant - 10800 <= instant <= maintenant + 900:
            raise ValueError("Heure météo invalide ou trop ancienne")
        instants.add(instant)
        valeur = courant.get("temperature_2m")
        connue = not isinstance(valeur, bool) and isinstance(valeur, (int, float)) and math.isfinite(valeur) and -90 <= valeur <= 65
        temperatures.append(valeur if connue else None)
    if len(instants) != 1:
        raise ValueError("Heures météo incohérentes")
    if sum(t is not None for t in temperatures) < 4:
        raise ValueError("Températures absentes")
    return {"latitudes": LATITUDES, "longitudes": LONGITUDES, "temperatures": temperatures, "instant": instants.pop()}

class ServiceMeteo:
    def __init__(self):
        self._verrou = Lock()
        self._cache = None
        self._expiration = 0

    def lire(self):
        with self._verrou:
            if self._cache is not None and time.monotonic() < self._expiration:
                return self._cache
            resultat = {"grille": None, "actualise_le": datetime.now(timezone.utc).isoformat()}
            try:
                resultat["grille"] = _grille(_telecharger())
            except (OSError, ValueError, TypeError, KeyError):
                pass
            self._cache = resultat
            self._expiration = time.monotonic() + (1800 if resultat["grille"] else 300)
            return resultat

service = ServiceMeteo()
