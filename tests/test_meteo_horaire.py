from datetime import date, datetime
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
