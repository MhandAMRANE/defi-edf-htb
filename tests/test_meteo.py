"""Tests des risques météo (backend/meteo.py) : situations et météos inventées, sans base ni Internet.

Lancer :  python -m pytest -q tests/test_meteo.py
"""

from datetime import date

import pytest

from backend import meteo

CFG, FRAG = meteo.parametres()


def situation(critiques=(), chantiers=(), coupes=()):
    """Une petite situation au format de /visualisation : trois postes A, B, C et deux lignes A-B, B-C."""
    postes = [{"nom": n, "lat": 42.0 + i / 10, "lon": 9.0} for i, n in enumerate("ABC")]
    lignes = [{"ouvrage": f"L:{n}", "nom": n, "depart": n[0], "arrivee": n[2]} for n in ("A-B", "B-C")]
    return {
        "instant": "2027-03-01T10:00:00",
        "postes": postes,
        "lignes": lignes,
        "risques": [{"ouvrage": f"L:{n}", "type": "ligne", "nb_postes": 1,
                     "postes": [{"poste": "C"}], "conso_mw": 9.4, "deficit_mw": 2.0} for n in critiques],
        "indisponibles": [{"id": f"L:{n}", "type": "ligne", "etat": "consigne", "motif": "Peinture"} for n in chantiers],
        "coupes": [{"poste": p, "conso_mw": 8.2, "reprise_mw": 7.5, "deficit_mw": 0.7} for p in coupes],
    }


def observe(rafale=None, orage=False, tmin=8.0, tmax=15.0):
    return {"source": "observation", "libelle": "test", "rafale_kmh": rafale, "orage": orage, "tmin": tmin, "tmax": tmax}


def climat(rafales=0.0, orages=0.0, chaleur=0.0, verglas=0.0):
    return {"source": "climatologie", "libelle": "test", "jours_du_mois": 31, "jours_rafale_80": rafales,
            "jours_rafale_100": 0.0, "jours_orage": orages, "jours_chaleur_35": chaleur, "jours_verglas": verglas}


# ---------------------------------------------------------------- choix de la source selon la date
@pytest.mark.parametrize("jour, attendu", [
    (date(2025, 7, 15), "observation"),      # passé
    (date(2026, 12, 10), "prevision"),       # aujourd'hui
    (date(2026, 12, 25), "prevision"),       # J+15
    (date(2026, 12, 26), "climatologie"),    # au-delà de l'horizon
    (date(2027, 3, 1), "climatologie"),
])
def test_source_selon_la_date(jour, attendu):
    assert meteo.choisir_source(jour, date(2026, 12, 10), 15) == attendu


# ---------------------------------------------------------------- risque 1 : ligne critique exposée
def test_rafales_fortes_sur_ligne_critique_rouge():
    r = meteo.risque_ligne_critique("A-B", situation(critiques=["A-B"])["risques"][0], observe(rafale=110), CFG, FRAG)
    assert r["niveau"] == "rouge"
    assert "×13" in r["constat"]                     # (0,6/365 + 0,02) / (0,6/365) ≈ 13
    assert "9.4 MW" in r["consequence"] and "2.0 MW non repris" in r["consequence"]


def test_rafales_moderees_orange_et_calme_sans_risque():
    risque_n1 = situation(critiques=["A-B"])["risques"][0]
    assert meteo.risque_ligne_critique("A-B", risque_n1, observe(rafale=85), CFG, FRAG)["niveau"] == "orange"
    assert meteo.risque_ligne_critique("A-B", risque_n1, observe(rafale=40), CFG, FRAG) is None


def test_orage_est_un_danger():
    risque_n1 = situation(critiques=["A-B"])["risques"][0]
    assert meteo.risque_ligne_critique("A-B", risque_n1, observe(rafale=30, orage=True), CFG, FRAG)["niveau"] == "rouge"


def test_climatologie_mois_venteux():
    risque_n1 = situation(critiques=["A-B"])["risques"][0]
    assert meteo.risque_ligne_critique("A-B", risque_n1, climat(rafales=6, orages=2), CFG, FRAG)["niveau"] == "rouge"
    assert meteo.risque_ligne_critique("A-B", risque_n1, climat(rafales=3.5), CFG, FRAG)["niveau"] == "orange"
    assert meteo.risque_ligne_critique("A-B", risque_n1, climat(rafales=1), CFG, FRAG) is None


# ---------------------------------------------------------------- risque 2 : chantier sous mauvais temps
def test_chantier_arrete_par_le_vent_ou_l_orage():
    assert meteo.risque_chantier("A-B", "Peinture", observe(rafale=65), CFG)["niveau"] == "orange"
    assert meteo.risque_chantier("A-B", None, observe(rafale=20, orage=True), CFG) is not None
    assert meteo.risque_chantier("A-B", None, observe(rafale=40), CFG) is None


# ---------------------------------------------------------------- risque 3 : secours aggravé
def test_grand_froid_creuse_le_deficit():
    s = situation(coupes=["C"])["coupes"][0]               # 8,2 MW consommés, 7,5 MW repris
    r = meteo.risque_secours(s, observe(tmin=-3, tmax=4), CFG)
    # -3 °C : 3 degrés sous 0 x 3 % = +9 % -> 8,94 MW -> déficit 1,4 MW au lieu de 0,7 MW
    assert r["deficit_mw"] == pytest.approx(1.4, abs=0.05)
    assert r["niveau"] == "rouge"


def test_temperature_normale_sans_risque():
    s = situation(coupes=["C"])["coupes"][0]
    assert meteo.risque_secours(s, observe(tmin=5, tmax=20), CFG) is None


def test_canicule_en_climatologie():
    s = situation(coupes=["C"])["coupes"][0]
    assert meteo.risque_secours(s, climat(chaleur=4), CFG)["niveau"] == "orange"


# ---------------------------------------------------------------- assemblage
def test_evaluer_trie_et_ignore_les_lignes_souterraines():
    sit = situation(critiques=["A-B", "B-C"], chantiers=["B-C"], coupes=["C"])
    m = {"ligne:A-B": observe(rafale=110), "ligne:B-C": observe(rafale=85), "poste:C": observe(tmin=-3, tmax=4)}
    risques = meteo.evaluer(sit, m, CFG, FRAG)
    assert [r["niveau"] for r in risques] == sorted([r["niveau"] for r in risques], key=meteo.ORDRE.get)
    assert {r["type"] for r in risques} == {"ligne_critique", "chantier", "secours"}
    sans = meteo.evaluer(sit, m, CFG, FRAG, souterraines={"A-B"})
    assert not any(r["ouvrage"] == "A-B" and r["type"] == "ligne_critique" for r in sans)


def test_prevision_un_seul_appel_et_cache(monkeypatch):
    appels = []

    def faux_telechargement(url, params, delai):
        appels.append(params)
        assert params["latitude"].count(",") == 1          # deux points, un seul appel
        jour = {"wind_gusts_10m_max": [95.0], "temperature_2m_min": [2.0], "temperature_2m_max": [11.0], "weather_code": [95]}
        return [{"daily": jour}, {"daily": jour}]

    monkeypatch.setattr(meteo, "telecharger", faux_telechargement)
    meteo._cache.clear()
    points = {"ligne:A-B": (42.0, 9.0), "poste:C": (42.2, 9.0)}
    res = meteo.previsions(points, date(2026, 12, 12), CFG["sources"])
    assert res["ligne:A-B"]["rafale_kmh"] == 95.0 and res["ligne:A-B"]["orage"] is True
    meteo.previsions(points, date(2026, 12, 12), CFG["sources"])
    assert len(appels) == 1                                 # le 2e appel vient du cache
