"""Grille horaire Open-Meteo partagée par la carte des températures et les secours.

Archives ERA5 et prévisions à court terme ; cache journalier partagé par A/B.
Aucun état du réseau n'est envoyé au fournisseur, seulement une grille publique de Corse.
"""
from bisect import bisect_right
from collections import OrderedDict
from collections.abc import Iterable
from datetime import date, datetime, timedelta, timezone
import json
import math
from threading import Lock
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

# Maillage resserré sur la Corse et étendu en mer pour un champ continu.
LATITUDES = [40.5, 41.0, 41.2, 41.35, 41.5, 41.65, 41.8, 41.95, 42.1, 42.25, 42.4, 42.55, 42.7, 42.85, 43.0, 43.2, 43.5, 44.0]
LONGITUDES = [6.5, 7.5, 8.2, 8.45, 8.65, 8.85, 9.05, 9.25, 9.45, 9.65, 9.9, 10.5, 11.5, 12.5]
POINTS = [(lat, lon) for lat in LATITUDES for lon in LONGITUDES]

PARIS = ZoneInfo("Europe/Paris")
ORAGES = {95, 96, 97, 99}
NEIGE = {71, 73, 75, 77, 85, 86}
PLUIE_VERGLACANTE = {56, 57, 66, 67}
CODES_METEO = {0, 1, 2, 3, 45, 48, 51, 53, 55, 61, 63, 65, 80, 81, 82} | ORAGES | NEIGE | PLUIE_VERGLACANTE
CACHE_POINTS_MAX = 512
BUDGET_RECHERCHE_S = 13
RAISON_ECHEC = "Le service météo est momentanément indisponible. Réessayez dans quelques minutes."
RAISON_QUOTA = "La limite de requêtes Open-Meteo est atteinte."
RAISON_HORIZON = "Aucune donnée météo disponible à cette date. Les prévisions gratuites vont jusqu’à 16 jours ; les archives commencent en 1940."


def _quota_atteint(erreur):
    return isinstance(erreur, HTTPError) and erreur.code == 429


def _hors_horizon(jour, aujourd_hui):
    return jour < date(1940, 1, 1) or jour > aujourd_hui + timedelta(days=15)


def _source(jour, archive):
    return ("Archive ICON-EU · DWD" if jour >= date(2022, 11, 24) else "Archive ERA5") if archive else "Prévision Open-Meteo"


def _heures(jour):
    debut = int(datetime.combine(jour, datetime.min.time(), PARIS).timestamp())
    fin = int(datetime.combine(jour + timedelta(days=1), datetime.min.time(), PARIS).timestamp())
    return list(range(debut, fin, 3600))


def _charger(jour, archive):
    return _charger_periode(jour, jour, archive, POINTS)


def _charger_periode(debut, fin, archive, points, timeout=12):
    params = {
        "latitude": ",".join(str(p[0]) for p in points),
        "longitude": ",".join(str(p[1]) for p in points),
        "hourly": "temperature_2m,wind_gusts_10m,weather_code",
        "temperature_unit": "celsius", "wind_speed_unit": "kmh",
        "start_date": datetime.fromtimestamp(_heures(debut)[0], timezone.utc).date().isoformat(),
        "end_date": datetime.fromtimestamp(_heures(fin)[-1], timezone.utc).date().isoformat(),
        "timezone": "UTC", "timeformat": "unixtime",
    }
    if archive and debut >= date(2022, 11, 24):
        params["models"] = "icon_eu"
        base = "https://historical-forecast-api.open-meteo.com/v1/forecast"
    elif archive:
        params["models"] = "era5"
        base = "https://archive-api.open-meteo.com/v1/archive"
    else:
        params["forecast_days"] = 16
        base = "https://api.open-meteo.com/v1/forecast"
    req = Request(base + "?" + urlencode(params), headers={"Accept": "application/json", "User-Agent": "HTB-Corse-Prototype/1.0"})
    with urlopen(req, timeout=timeout) as reponse:
        contenu = reponse.read(2_000_001)
    if len(contenu) > 2_000_000:
        raise ValueError("Réponse météo trop volumineuse")
    return json.loads(contenu)


def _nombre(valeur, minimum, maximum):
    return type(valeur) in (int, float) and math.isfinite(valeur) and minimum <= valeur <= maximum


def _serie_optionnelle(horaire, unites, nom, unite_attendue, taille):
    valeurs = horaire.get(nom)
    unite = unites.get(nom)
    if isinstance(valeurs, list) and len(valeurs) == taille and isinstance(unite, str) and unite.casefold() == unite_attendue:
        return valeurs
    return [None] * taille


def _normaliser(data, jour, latitudes=None, longitudes=None):
    latitudes = LATITUDES if latitudes is None else latitudes
    longitudes = LONGITUDES if longitudes is None else longitudes
    if not isinstance(data, list) or len(data) != len(latitudes) * len(longitudes):
        raise ValueError("Grille météo incomplète")
    heures = _heures(jour)
    temperatures = [[] for _ in heures]
    rafales = [[] for _ in heures]
    codes = [[] for _ in heures]
    for point in data:
        horaire = point.get("hourly", {}) if isinstance(point, dict) else {}
        if not isinstance(horaire, dict):
            raise ValueError("Séries météo incohérentes")
        temps = horaire.get("time")
        if not isinstance(temps, list) or not all(type(t) is int for t in temps) or temps != sorted(set(temps)):
            raise ValueError("Heures météo incohérentes")
        indices = {t: i for i, t in enumerate(temps)}
        unites = point.get("hourly_units", {})
        if not isinstance(unites, dict) or not all(t in indices for t in heures) or unites.get("temperature_2m") != "°C":
            raise ValueError("Heures ou unités météo incohérentes")
        valeurs = horaire.get("temperature_2m")
        if not isinstance(valeurs, list) or len(valeurs) != len(temps):
            raise ValueError("Températures horaires incomplètes")
        rafales_point = _serie_optionnelle(horaire, unites, "wind_gusts_10m", "km/h", len(temps))
        codes_point = _serie_optionnelle(horaire, unites, "weather_code", "wmo code", len(temps))
        for i, t in enumerate(heures):
            indice = indices[t]
            temperature, rafale, code = valeurs[indice], rafales_point[indice], codes_point[indice]
            temperatures[i].append(temperature if _nombre(temperature, -90, 65) else None)
            rafales[i].append(rafale if _nombre(rafale, 0, 500) else None)
            codes[i].append(int(code) if _nombre(code, 0, 99) and code in CODES_METEO else None)
    return {
        "latitudes": latitudes, "longitudes": longitudes,
        "heures": [{"instant": t, "local": datetime.fromtimestamp(t, PARIS).strftime("%Y-%m-%dT%H:%M")} for t in heures],
        "temperatures": temperatures, "rafales": rafales, "codes": codes,
    }


def grille_pour_instant(reponse, instant: datetime):
    """Comme la carte, sélectionner la première occurrence de l'heure civile du scénario."""
    grille = reponse.get("grille")
    if not reponse.get("disponible") or not grille or reponse.get("jour") != instant.date().isoformat():
        return None
    heure = instant.isoformat(timespec="hours")
    for i, repere in enumerate(grille["heures"]):
        if repere["local"][:13] != heure:
            continue
        return grille_a_l_indice(reponse, i)
    return None


def grille_a_l_indice(reponse, indice):
    """Extraire une heure physique, y compris la seconde occurrence de 02 h en automne."""
    grille = reponse.get("grille")
    if not reponse.get("disponible") or not grille or type(indice) is not int or not 0 <= indice < len(grille["heures"]):
        return None
    temperatures = grille["temperatures"][indice]
    if not any(t is not None for t in temperatures):
        return None
    taille = len(temperatures)
    return {
        "latitudes": grille["latitudes"], "longitudes": grille["longitudes"],
        "instant": grille["heures"][indice]["instant"], "temperatures": temperatures,
        "rafales": grille["rafales"][indice] if "rafales" in grille else [None] * taille,
        "codes": grille["codes"][indice] if "codes" in grille else [None] * taille,
        "orages_disponibles": reponse.get("source") != "Archive ERA5",
        "code_meteo": grille.get("code_meteo", "open_meteo"),
    }


def conditions_au_point(grille, latitude, longitude):
    """Interpolation de la carte pour les valeurs numériques et cellule proche pour le code WMO."""
    y, x = grille["latitudes"], grille["longitudes"]
    if not _nombre(latitude, y[0], y[-1]) or not _nombre(longitude, x[0], x[-1]):
        return dict.fromkeys(("temperature_c", "rafale_kmh", "orage", "neige", "verglas"))
    i = min(bisect_right(y, latitude) - 1, len(y) - 2)
    j = min(bisect_right(x, longitude) - 1, len(x) - 2)
    dy = (latitude - y[i]) / (y[i + 1] - y[i])
    dx = (longitude - x[j]) / (x[j + 1] - x[j])
    taille = len(x)
    coins = (
        (i * taille + j, (1 - dy) * (1 - dx)),
        (i * taille + j + 1, (1 - dy) * dx),
        ((i + 1) * taille + j, dy * (1 - dx)),
        ((i + 1) * taille + j + 1, dy * dx),
    )

    def interpoler(valeurs):
        resultat = 0.0
        for index, poids in coins:
            if poids < 1e-10:
                continue
            valeur = valeurs[index]
            if valeur is None:
                return None
            resultat += valeur * poids
        return resultat

    code = grille["codes"][(i + (dy > 0.5)) * taille + j + (dx > 0.5)]
    orages, neige, verglas = ORAGES, NEIGE, PLUIE_VERGLACANTE
    if grille.get("code_meteo") == "wmo_4677":
        orages = {17, 29, *range(91, 100)}
        neige = {22, 23, 26, 36, 37, 38, 39, *range(70, 80), 83, 84, 85, 86, 93, 94}
        verglas = {24, 56, 57, 66, 67}
    return {
        "temperature_c": interpoler(grille["temperatures"]),
        "rafale_kmh": interpoler(grille["rafales"]),
        "orage": code in orages if code is not None and grille.get("orages_disponibles", True) else None,
        "neige": code in neige if code is not None else None,
        "verglas": code in verglas if code is not None else None,
    }


class ServiceMeteoHoraire:
    def __init__(self, maintenant=None, lecteur_local=None):
        self.lecteur_local = lecteur_local
        self.maintenant = maintenant or (lambda: datetime.now(PARIS).date())
        self._cache = OrderedDict()
        self._verrou = Lock()
        self._cache_points = OrderedDict()
        self._verrou_points = Lock()

    def lire_jours_au_point(self, jours: Iterable[date], latitude: float, longitude: float) -> dict[date, dict]:
        """Lire jusqu'à 180 jours sur les quatre points publics qui entourent le lieu.

        Les jours déjà chargés par la carte ont priorité. Les autres sont demandés
        par périodes d'au plus 14 jours, sans transmettre les coordonnées du lieu.
        Le budget réseau est commun à toute la recherche, et une panne arrête les lots.
        """
        dates = sorted(set(jours))
        limite = time.monotonic() + BUDGET_RECHERCHE_S
        aujourd_hui = self.maintenant()

        def inconnu(jour, raison):
            return {"jour": jour.isoformat(), "disponible": False, "grille": None,
                    "raison": raison, "source": None}

        raison_delai = "Le délai de recherche météo est atteint. Certains jours restent indisponibles."
        resultat = {j: inconnu(j, raison_delai) for j in dates}
        if not dates:
            return resultat
        if not (_nombre(latitude, LATITUDES[0], LATITUDES[-1]) and _nombre(longitude, LONGITUDES[0], LONGITUDES[-1])):
            return {j: inconnu(j, "Le lieu est hors de la grille météo disponible.") for j in dates}
        i = min(bisect_right(LATITUDES, latitude) - 1, len(LATITUDES) - 2)
        k = min(bisect_right(LONGITUDES, longitude) - 1, len(LONGITUDES) - 2)
        latitudes, longitudes = LATITUDES[i:i + 2], LONGITUDES[k:k + 2]
        points = [(lat, lon) for lat in latitudes for lon in longitudes]
        eligibles = []
        for jour in dates:
            if _hors_horizon(jour, aujourd_hui):
                resultat[jour] = inconnu(jour, RAISON_HORIZON)
            elif len(eligibles) < 180:
                eligibles.append(jour)
            else:
                resultat[jour] = inconnu(jour, "La recherche météo est limitée à 180 jours.")

        if self.lecteur_local:
            for jour in eligibles:
                locale = self.lecteur_local(jour)
                if locale is not None:
                    resultat[jour] = locale

        def archive(jour):
            return jour < aujourd_hui - timedelta(days=5)

        def mode(jour):
            return (archive(jour), jour >= date(2022, 11, 24) if archive(jour) else None)

        def cle(jour):
            return (jour, archive(jour), i, k)

        # Le verrou carte n'est tenu que le temps de relire son cache, jamais pour les lots.
        if not self._verrou.acquire(timeout=max(0, limite - time.monotonic())):
            return resultat
        try:
            manquants = []
            for jour in eligibles:
                if resultat[jour]["disponible"]:
                    continue
                entree = self._cache.get((jour, archive(jour)))
                if entree and time.monotonic() < entree[0] and entree[1]["disponible"]:
                    resultat[jour] = entree[1]
                    self._cache.move_to_end((jour, archive(jour)))
                else:
                    manquants.append(jour)
        finally:
            self._verrou.release()
        if not manquants or not self._verrou_points.acquire(timeout=max(0, limite - time.monotonic())):
            return resultat
        try:
            demandes = []
            for jour in manquants:
                entree = self._cache_points.get(cle(jour))
                if entree and time.monotonic() < entree[0]:
                    resultat[jour] = entree[1]
                    self._cache_points.move_to_end(cle(jour))
                else:
                    demandes.append(jour)

            def memoriser(jour, valeur):
                duree = (7 * 86400 if archive(jour) else 1800) if valeur["disponible"] else 60
                self._cache_points[cle(jour)] = (time.monotonic() + duree, valeur)
                self._cache_points.move_to_end(cle(jour))
                while len(self._cache_points) > CACHE_POINTS_MAX:
                    self._cache_points.popitem(last=False)
                resultat[jour] = valeur

            lots = []
            for jour in demandes:
                if not lots or mode(jour) != mode(lots[-1][0]) or (jour - lots[-1][0]).days >= 14:
                    lots.append([])
                lots[-1].append(jour)
            interruption = None
            for lot in lots:
                restant = limite - time.monotonic()
                if interruption or restant <= 0:
                    for jour in lot:
                        if interruption and interruption != raison_delai:
                            memoriser(jour, inconnu(jour, interruption))
                        # Un jour non tenté faute de budget n'est pas une panne fournisseur.
                    continue
                try:
                    data = _charger_periode(lot[0], lot[-1], archive(lot[0]), points, timeout=min(12, restant))
                except (OSError, ValueError, TypeError, KeyError) as erreur:
                    if _quota_atteint(erreur):
                        interruption = RAISON_QUOTA
                    else:
                        interruption = raison_delai if time.monotonic() >= limite else RAISON_ECHEC
                    for jour in lot:
                        memoriser(jour, inconnu(jour, interruption))
                    continue
                connus = 0
                for jour in lot:
                    try:
                        grille = _normaliser(data, jour, latitudes, longitudes)
                        source = _source(jour, archive(jour))
                        valeur = {"jour": jour.isoformat(), "disponible": True, "grille": grille, "source": source, "raison": None}
                        connus += 1
                    except (ValueError, TypeError, KeyError):
                        valeur = inconnu(jour, RAISON_ECHEC)
                    memoriser(jour, valeur)
                if not connus:
                    interruption = RAISON_ECHEC
            return resultat
        finally:
            self._verrou_points.release()

    def lire(self, jour: date):
        aujourd_hui = self.maintenant()
        if _hors_horizon(jour, aujourd_hui):
            return {"jour": jour.isoformat(), "disponible": False, "grille": None,
                    "raison": RAISON_HORIZON,
                    "source": None}
        archive = jour < aujourd_hui - timedelta(days=5)
        cle = (jour, archive)
        with self._verrou:
            if cle in self._cache:
                expiration, valeur = self._cache[cle]
                if time.monotonic() < expiration:
                    self._cache.move_to_end(cle)
                    return valeur
            if self.lecteur_local:
                locale = self.lecteur_local(jour)
                if locale is not None:
                    return locale
            try:
                grille = _normaliser(_charger(jour, archive), jour)
                valeur = {"jour": jour.isoformat(), "disponible": True, "grille": grille,
                          "source": _source(jour, archive), "raison": None}
                duree = 7 * 86400 if archive else 1800
            except (OSError, ValueError, TypeError, KeyError) as erreur:
                raison = RAISON_QUOTA if _quota_atteint(erreur) else RAISON_ECHEC
                valeur = {"jour": jour.isoformat(), "disponible": False, "grille": None,
                          "source": None, "raison": raison}
                duree = 60
            self._cache[cle] = (time.monotonic() + duree, valeur)
            self._cache.move_to_end(cle)
            while len(self._cache) > 32:
                self._cache.popitem(last=False)
            return valeur


def _lire_locale(jour):
    from backend import meteo_locale
    return meteo_locale.lire(jour, tuple(LATITUDES), tuple(LONGITUDES), tuple(_heures(jour)))


service = ServiceMeteoHoraire(lecteur_local=_lire_locale)
