from datetime import date, datetime, timedelta, timezone
import json
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit
import pytest
from backend import meteo_horaire as m


def donnees(jour):
    heures = m._heures(jour)
    return [{"hourly_units": {"temperature_2m": "°C"}, "hourly": {"time": heures[:], "temperature_2m": [i + p / 100 for i in range(len(heures))]}} for p in range(len(m.POINTS))]


def test_une_journee_est_chargee_une_seule_fois_pour_la_relecture_et_ab(monkeypatch):
    appels = []
    def charger(jour, archive):
        appels.append((jour, archive))
        return donnees(jour)
    monkeypatch.setattr(m, "_charger", charger)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 3, 16)
    a, b = service.lire(jour), service.lire(jour)
    assert a == b and len(appels) == 1 and appels[0][1] is True
    assert a["grille"]["temperatures"][7][0] == 7
    assert a["grille"]["temperatures"][18][0] == 18
    assert a["grille"]["heures"][7]["local"] == "2025-03-16T07:00"


@pytest.mark.parametrize("jour,n", [(date(2025, 3, 30), 23), (date(2025, 10, 26), 25)])
def test_les_jours_de_changement_dheure_gardent_les_bonnes_donnees(jour, n):
    resultat = m._normaliser(donnees(jour), jour)
    assert len(resultat["heures"]) == n
    assert len({h["instant"] for h in resultat["heures"]}) == n


def test_dates_futures_sans_prevision_ne_declenchent_aucun_appel(monkeypatch):
    monkeypatch.setattr(m, "_charger", lambda *a: pytest.fail("appel inattendu"))
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    assert service.lire(date(2027, 3, 1))["disponible"] is False
    assert service.lire(date(1939, 1, 1))["grille"] is None


def test_le_court_terme_utilise_les_previsions(monkeypatch):
    appels = []
    monkeypatch.setattr(m, "_charger", lambda j, a: appels.append(a) or donnees(j))
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    assert service.lire(date(2026, 12, 14))["source"] == "Prévision Open-Meteo"
    assert appels == [False]


def test_donnees_absentes_ne_sont_pas_converties_en_zero():
    jour = date(2025, 3, 16)
    d = donnees(jour)
    d[0]["hourly"]["temperature_2m"][0] = None
    d[1]["hourly"]["temperature_2m"][0] = True
    assert m._normaliser(d, jour)["temperatures"][0][:2] == [None, None]


def test_heures_melangees_et_grille_incomplete_sont_refusees():
    jour = date(2025, 3, 16)
    d = donnees(jour)
    with pytest.raises(ValueError):
        m._normaliser(d[:-1], jour)
    d[0]["hourly"]["time"][0] += 3600
    with pytest.raises(ValueError):
        m._normaliser(d, jour)


def test_erreur_fournisseur_ne_montre_pas_une_autre_date(monkeypatch):
    def charger(*args):
        raise TimeoutError()
    monkeypatch.setattr(m, "_charger", charger)
    r = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11)).lire(date(2025, 3, 16))
    assert r["disponible"] is False and r["grille"] is None


def test_une_reponse_utc_est_recalee_sur_la_journee_locale_sans_extrapolation():
    jour = date(2025, 3, 30)
    heures = m._heures(jour)
    data = donnees(jour)
    for p in data:
        p["hourly"]["time"] = [heures[0]-3600, *heures, heures[-1]+3600]
        p["hourly"]["temperature_2m"] = [-20, *range(len(heures)), 60]
    grille = m._normaliser(data, jour)
    assert len(grille["heures"]) == 23
    assert grille["temperatures"][0][0] == 0
    assert grille["temperatures"][-1][0] == 22


def test_la_grille_commune_fournit_les_conditions_a_l_heure_et_au_point_choisis(monkeypatch):
    jour = date(2025, 3, 16)
    data = donnees(jour)
    for i, point in enumerate(data):
        point["hourly_units"].update(wind_gusts_10m="km/h", weather_code="wmo code")
        point["hourly"].update(wind_gusts_10m=[30 + i / 10 + h for h in range(24)], weather_code=[0] * 24)
    data[0]["hourly"]["weather_code"][12] = 95
    monkeypatch.setattr(m, "_charger", lambda j, a: data)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    reponse = service.lire(jour)
    grille = m.grille_pour_instant(reponse, datetime(2025, 3, 16, 12, 45))
    assert grille["temperatures"] == reponse["grille"]["temperatures"][12]
    conditions = m.conditions_au_point(grille, 40.625, 6.75)
    assert conditions["temperature_c"] == pytest.approx(12.0375)
    assert conditions["rafale_kmh"] == pytest.approx(42.375)
    assert conditions["orage"] is True
    assert conditions["neige"] is False
    assert conditions["verglas"] is False


def test_des_conditions_absentes_ne_rendent_pas_la_carte_de_temperature_indisponible():
    jour = date(2025, 3, 16)
    reponse = {"jour": jour.isoformat(), "disponible": True, "grille": m._normaliser(donnees(jour), jour)}
    grille = m.grille_pour_instant(reponse, datetime(2025, 3, 16, 12))
    assert m.conditions_au_point(grille, *m.POINTS[0]) == {
        "temperature_c": 12.0, "rafale_kmh": None, "orage": None, "neige": None, "verglas": None,
    }
    assert m.grille_pour_instant(reponse, datetime(2025, 3, 17, 12)) is None


def test_la_grille_ne_remplace_pas_une_heure_inexistante_au_changement_dheure():
    jour = date(2025, 3, 30)
    reponse = {"jour": jour.isoformat(), "disponible": True, "grille": m._normaliser(donnees(jour), jour)}
    assert m.grille_pour_instant(reponse, datetime(2025, 3, 30, 2)) is None


def test_era5_n_assimile_pas_l_absence_de_donnees_orage_a_un_temps_sans_orage():
    jour = date(2021, 1, 7)
    data = donnees(jour)
    data[0]["hourly_units"]["weather_code"] = "wmo code"
    data[0]["hourly"]["weather_code"] = [0] * 24
    reponse = {
        "jour": jour.isoformat(), "disponible": True, "source": "Archive ERA5",
        "grille": m._normaliser(data, jour),
    }
    grille = m.grille_pour_instant(reponse, datetime(2021, 1, 7, 12))
    conditions = m.conditions_au_point(grille, *m.POINTS[0])
    assert conditions["orage"] is None
    assert conditions["neige"] is False


def test_route_horaire_valide_date_et_reponse_sans_base(monkeypatch):
    from backend import main
    from fastapi.testclient import TestClient
    monkeypatch.setattr(m, "_charger", lambda j, a: donnees(j))
    monkeypatch.setattr(m, "service", m.ServiceMeteoHoraire(lambda: date(2026, 12, 11)))
    with TestClient(main.app) as client:
        assert client.get("/meteo/horaire?jour=invalide").status_code == 422
        r = client.get("/meteo/horaire?jour=2025-03-16")
        assert r.status_code == 200 and r.json()["disponible"] is True
        assert client.get("/meteo/horaire?jour=2027-03-16").json()["grille"] is None


def fournisseur_periode(monkeypatch, echouer=False, avancer=None, modifier=None):
    appels = []

    class Reponse:
        def __init__(self, data):
            self.data = data

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self, taille):
            return json.dumps(self.data).encode()[:taille]

    def ouvrir(requete, timeout):
        params = parse_qs(urlsplit(requete.full_url).query)
        appels.append((requete.full_url, params, timeout))
        if avancer:
            avancer(timeout)
        if echouer:
            raise TimeoutError()
        debut = datetime.fromisoformat(params["start_date"][0]).replace(tzinfo=timezone.utc)
        fin = datetime.fromisoformat(params["end_date"][0]).replace(tzinfo=timezone.utc) + timedelta(days=1)
        heures = list(range(int(debut.timestamp()), int(fin.timestamp()), 3600))
        points = zip(map(float, params["latitude"][0].split(",")), map(float, params["longitude"][0].split(",")))
        data = [{"hourly_units": {"temperature_2m": "°C", "wind_gusts_10m": "km/h", "weather_code": "wmo code"},
                 "hourly": {"time": heures, "temperature_2m": [lat / 10 + lon / 10 + h % 86400 / 3600 for h in heures],
                            "wind_gusts_10m": [lat + lon] * len(heures), "weather_code": [95] * len(heures)}}
                for lat, lon in points]
        return Reponse(modifier(data) if modifier else data)

    monkeypatch.setattr(m, "urlopen", ouvrir)
    return appels


def lire_point(service, jours, lat=42.3, lon=9.1):
    assert callable(getattr(service, "lire_jours_au_point", None)), "lecteur multi-jours requis"
    return service.lire_jours_au_point(jours, lat, lon)


def test_le_lecteur_au_point_reutilise_la_grille_complete_de_la_carte(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 3, 16)
    carte = service.lire(jour)
    reponse = lire_point(service, [jour])[jour]
    assert len(appels) == 1
    instant = datetime(2025, 3, 16, 12, 45)
    assert m.conditions_au_point(m.grille_pour_instant(reponse, instant), 42.3, 9.1) == m.conditions_au_point(
        m.grille_pour_instant(carte, instant), 42.3, 9.1)


def test_une_requete_groupe_quatorze_jours_et_ne_transmet_que_les_quatre_voisins(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 3, 20) + timedelta(days=i) for i in range(14)]
    resultat = lire_point(service, jours)
    assert set(resultat) == set(jours) and all(r["disponible"] for r in resultat.values())
    assert len(appels) == 1
    _, params, _ = appels[0]
    assert list(zip(map(float, params["latitude"][0].split(",")), map(float, params["longitude"][0].split(",")))) == [
        (42.25, 9.05), (42.25, 9.25), (42.4, 9.05), (42.4, 9.25)]
    assert params["hourly"] == ["temperature_2m,wind_gusts_10m,weather_code"]
    assert params["models"] == ["icon_eu"] and params["timezone"] == ["UTC"]
    assert params["start_date"] == ["2025-03-19"] and params["end_date"] == ["2025-04-02"]
    assert len(resultat[date(2025, 3, 30)]["grille"]["heures"]) == 23


def test_les_lots_separent_les_modeles_et_le_cache_au_point_est_reutilise(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2022, 12, 10))
    jours = [date(2022, 11, 20) + timedelta(days=i) for i in range(21)]
    resultat = lire_point(service, jours)
    assert len(appels) == 3
    assert resultat[date(2022, 11, 23)]["source"] == "Archive ERA5"
    assert resultat[date(2022, 11, 24)]["source"] == "Archive ICON-EU · DWD"
    assert resultat[date(2022, 12, 5)]["source"] == "Prévision Open-Meteo"
    assert lire_point(service, reversed(jours)) == resultat and len(appels) == 3
    grille = m.grille_pour_instant(resultat[jours[0]], datetime(2022, 11, 20, 12))
    assert m.conditions_au_point(grille, 42.3, 9.1)["orage"] is None


def test_cent_quatre_vingts_jours_ne_declenchent_pas_cent_quatre_vingts_requetes(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 1, 1) + timedelta(days=i) for i in range(180)]
    resultat = lire_point(service, jours)
    assert all(r["disponible"] for r in resultat.values())
    assert len(appels) == 13


def test_echec_fournisseur_arrete_les_lots_et_met_les_absences_en_cache(monkeypatch):
    appels = fournisseur_periode(monkeypatch, echouer=True)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 1, 1) + timedelta(days=i) for i in range(180)]
    resultat = lire_point(service, jours)
    assert len(appels) == 1
    assert all(not r["disponible"] and r["grille"] is None and r["raison"] for r in resultat.values())
    assert lire_point(service, jours) == resultat and len(appels) == 1



def test_quota_fournisseur_est_explicite_et_preserve_les_jours_en_cache(monkeypatch):
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    date_en_cache = date(2025, 1, 8)
    fournisseur_periode(monkeypatch)
    assert lire_point(service, [date_en_cache])[date_en_cache]["disponible"]
    appels = []

    def refuser(requete, timeout):
        appels.append(requete.full_url)
        raise HTTPError(requete.full_url, 429, "Too Many Requests", {}, None)

    monkeypatch.setattr(m, "urlopen", refuser)
    autres_jours = [date_en_cache + timedelta(days=1), date_en_cache + timedelta(days=15)]
    resultat = lire_point(service, [date_en_cache, *autres_jours])
    assert resultat[date_en_cache]["disponible"]
    for jour in autres_jours:
        assert not resultat[jour]["disponible"] and resultat[jour]["grille"] is None
        assert resultat[jour]["raison"] == "La limite de requêtes Open-Meteo est atteinte."
    assert len(appels) == 1



def test_quota_fournisseur_est_explicite_aussi_sur_la_carte(monkeypatch):
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 1, 8)

    def refuser(jour, archive):
        raise HTTPError("https://open-meteo.com/", 429, "Too Many Requests", {}, None)

    monkeypatch.setattr(m, "_charger", refuser)
    assert service.lire(jour)["raison"] == "La limite de requêtes Open-Meteo est atteinte."


def test_un_echec_de_la_grille_complete_ne_bloque_pas_la_lecture_au_point(monkeypatch):
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 1, 8)
    monkeypatch.setattr(m, "_charger", lambda j, a: [])
    assert not service.lire(jour)["disponible"]
    appels = fournisseur_periode(monkeypatch)
    assert lire_point(service, [jour])[jour]["disponible"]
    assert len(appels) == 1


def test_horizon_et_coordonnees_hors_grille_restent_explicitement_inconnus(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(1939, 1, 1), date(2027, 3, 1)]
    assert all(not r["disponible"] for r in lire_point(service, jours).values())
    assert not lire_point(service, [date(2025, 3, 16)], lat=90)[date(2025, 3, 16)]["disponible"]
    assert not appels


def test_le_budget_global_limite_les_timeouts_cumules(monkeypatch):
    horloge = [1000.0]
    monkeypatch.setattr(m.time, "monotonic", lambda: horloge[0])

    def avancer(timeout):
        horloge[0] += min(7, timeout)
        if timeout < 7:
            raise TimeoutError()

    appels = fournisseur_periode(monkeypatch, avancer=avancer)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 1, 1) + timedelta(days=i) for i in range(180)]
    resultat = lire_point(service, jours)
    assert len(appels) == 2 and appels[1][2] <= 6
    assert horloge[0] - 1000 <= 13
    assert resultat[jours[0]]["disponible"] and not resultat[jours[-1]]["disponible"]


def test_le_retour_dheure_preserve_les_deux_instants_et_le_choix_de_la_carte(monkeypatch):
    fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 10, 26)
    reponse = lire_point(service, [jour])[jour]
    assert len(reponse["grille"]["heures"]) == 25
    heure = m.grille_pour_instant(reponse, datetime(2025, 10, 26, 2, 30))
    assert heure["instant"] == reponse["grille"]["heures"][2]["instant"]


def test_un_jour_non_tente_apres_le_budget_peut_etre_charge_immediatement(monkeypatch):
    horloge, avancer_encore = [1000.0], [True]
    monkeypatch.setattr(m.time, "monotonic", lambda: horloge[0])

    def avancer(timeout):
        if avancer_encore[0]:
            horloge[0] += timeout

    appels = fournisseur_periode(monkeypatch, avancer=avancer)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 1, 1) + timedelta(days=i) for i in range(60)]
    assert not lire_point(service, jours)[jours[-1]]["disponible"]
    avancer_encore[0] = False
    assert lire_point(service, [jours[-1]])[jours[-1]]["disponible"]
    assert len(appels) == 3


@pytest.mark.parametrize("champ", ["hourly", "hourly_units"])
def test_une_reponse_fournisseur_malformee_reste_indisponible(monkeypatch, champ):
    def modifier(data):
        data[0][champ] = None
        return data

    fournisseur_periode(monkeypatch, modifier=modifier)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 1, 1)
    assert not lire_point(service, [jour])[jour]["disponible"]
    assert not service.lire(jour)["disponible"]


def test_le_cache_des_sous_grilles_est_borne_et_ne_pollue_pas_le_cache_carte(monkeypatch):
    fournisseur_periode(monkeypatch)
    monkeypatch.setattr(m, "CACHE_POINTS_MAX", 3)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 1, 1) + timedelta(days=i) for i in range(10)]
    lire_point(service, jours)
    assert len(service._cache_points) == 3 and not service._cache


def test_une_reponse_partielle_ne_fabrique_pas_les_heures_du_jour_manquant(monkeypatch):
    jour_absent = date(2025, 1, 2)
    absentes = set(m._heures(jour_absent))

    def modifier(data):
        for point in data:
            gardes = [i for i, t in enumerate(point["hourly"]["time"]) if t not in absentes]
            point["hourly"] = {nom: [serie[i] for i in gardes] for nom, serie in point["hourly"].items()}
        return data

    appels = fournisseur_periode(monkeypatch, modifier=modifier)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    resultat = lire_point(service, [date(2025, 1, 1), jour_absent])
    assert resultat[date(2025, 1, 1)]["disponible"]
    assert not resultat[jour_absent]["disponible"] and resultat[jour_absent]["raison"]
    assert len(appels) == 1


def test_les_coordonnees_d_une_meme_cellule_partagent_le_cache_et_les_autres_sont_distinctes(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 1, 1)
    lire_point(service, [jour], 42.3, 9.1)
    reponse = lire_point(service, [jour], 42.35, 9.2)[jour]
    assert len(appels) == 1
    grille = m.grille_pour_instant(reponse, datetime(2025, 1, 1, 12))
    conditions = m.conditions_au_point(grille, 42.35, 9.2)
    assert conditions["rafale_kmh"] == pytest.approx(42.35 + 9.2)
    lire_point(service, [jour], 43.1, 9.2)
    assert len(appels) == 2


def test_la_limite_de_cent_quatre_vingts_jours_ne_cache_pas_les_suivants(monkeypatch):
    appels = fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jours = [date(2025, 1, 1) + timedelta(days=i) for i in range(181)]
    resultat = lire_point(service, jours)
    assert not resultat[jours[-1]]["disponible"] and "180" in resultat[jours[-1]]["raison"]
    assert lire_point(service, [jours[-1]])[jours[-1]]["disponible"]
    assert len(appels) == 14


def test_lextraction_partagee_par_indice_distingue_les_deux_heures_du_retour_dheure(monkeypatch):
    fournisseur_periode(monkeypatch)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11))
    jour = date(2025, 10, 26)
    reponse = lire_point(service, [jour])[jour]
    assert callable(getattr(m, "grille_a_l_indice", None))
    premiere, seconde = m.grille_a_l_indice(reponse, 2), m.grille_a_l_indice(reponse, 3)
    assert premiere["instant"] != seconde["instant"]
    assert m.grille_pour_instant(reponse, datetime(2025, 10, 26, 2, 30)) == premiere
    assert premiere["temperatures"] != seconde["temperatures"]
    assert m.grille_a_l_indice(reponse, -1) is None
    assert m.grille_a_l_indice(reponse, 25) is None
    assert m.grille_a_l_indice({"disponible": False, "grille": None}, 0) is None
