"""Le risque météo ne confond jamais une mesure absente avec un temps calme."""

import json
import math
import re
from datetime import date, datetime

import pytest

from backend import meteo_horaire, secours
from tests.test_moteur import reseau
from tests.test_secours import BOUCLE, CONSO, INSTANT, chercher, config, donnees


class Resultat:
    def __init__(self, rows=(), scalar=None):
        self.rows, self.value = rows, scalar

    def scalar(self):
        return self.value

    def mappings(self):
        return self

    def __iter__(self):
        return iter(self.rows)

    def all(self):
        return list(self.rows)


class BaseMeteo:
    """Frontière SQL des caractéristiques techniques, sans PostgreSQL."""
    def __init__(self, **tables):
        self.tables = tables
        self.lectures = []

    def execute(self, query, params=None):
        sql = str(query)
        if "to_regclass" in sql:
            self.lectures.append(params["t"])
            return Resultat(scalar=params["t"] in self.tables)
        table = re.search(r"FROM (\w+)", sql).group(1)
        self.lectures.append(table)
        assert table in self.tables, f"Lecture d'une table absente : {table}"
        return Resultat(self.tables[table])


def ligne(souterrain=0, **changes):
    return {"longueur_trace_km": 100, "longueur_souterraine_km": souterrain, **changes}



def probabilite(souterrain=0, **mesures):
    conditions = {"rafale_kmh": 110.0, "temperature_c": 36.0, "neige": False, "verglas": False, "orage": True, **mesures}
    fragilite = json.loads((secours.RACINE / "config/fragilite_climatique.json").read_text())
    return secours._probabilite_journaliere(ligne(souterrain), conditions, fragilite)


@pytest.mark.parametrize("souterrain", [0, 40, 100])
def test_les_portions_aeriennes_et_souterraines_ponderent_le_risque(souterrain):
    attendu = 1 - math.exp(-((100 - souterrain) / 100 * (0.6 / 365 + 0.02 + 0.03)
                            + souterrain / 100 * (0.3 / 365 + 0.01)))
    assert probabilite(souterrain) == pytest.approx(attendu)


@pytest.mark.parametrize("mesure", ["rafale_kmh", "neige", "verglas", "orage"])
def test_une_mesure_necessaire_absente_ne_vaut_pas_zero(mesure):
    assert probabilite(**{mesure: None}) is None


def test_le_souterrain_n_exige_ni_rafale_ni_observation_des_orages():
    assert probabilite(100, rafale_kmh=None, orage=None, neige=None, verglas=None) == pytest.approx(1 - math.exp(-(0.3 / 365 + 0.01)))


def test_la_temperature_absente_ne_bloque_que_les_portions_souterraines():
    assert probabilite(temperature_c=None) is not None
    assert probabilite(40, temperature_c=None) is None
    assert probabilite(100, temperature_c=None) is None


def test_les_valeurs_nulles_et_froides_connues_restent_valides():
    assert probabilite(40, rafale_kmh=0.0, temperature_c=-5, orage=False) == pytest.approx(1 - math.exp(-(0.6 * 0.6 + 0.4 * 0.3) / 365))


@pytest.mark.parametrize("invalid", [float("nan"), float("inf"), -1])
def test_une_rafale_non_valide_ne_produit_pas_un_risque(invalid):
    assert probabilite(rafale_kmh=invalid) is None


def test_sans_meteo_le_risque_reste_inconnu_et_les_plans_restent_disponibles():
    topo = reseau(BOUCLE, CONSO)
    r = chercher(topo, {"L:P2-P3", "L:P3-P4"})
    assert r["probleme"]["risque_mw"] is None
    assert r["probleme"]["proba_coupure"] is None
    assert r["solutions"]
    assert all(s["risque_mw"] is None and s["proba_coupure"] is None for s in r["solutions"])


def test_une_couverture_partielle_des_lignes_actives_reste_inconnue():
    topo = reseau(["P1-P2", "P2-P3"], {"P2": 5, "P3": 10})
    d = donnees(topo)
    d.proba = {"P1-P2": 0.1}
    r = secours.diagnostic(topo, frozenset(), 2, "hiver", d, config(), False, avec_flux=False)
    assert r["risque_mw"] is None
    assert r["proba_coupure"] is None


@pytest.mark.parametrize("inconnue", [None, float("nan"), "absente", -0.1, 1.1])
def test_une_probabilite_invalide_ne_fait_pas_echouer_le_diagnostic(inconnue):
    topo = reseau(["P1-P2"], {"P2": 10})
    d = donnees(topo)
    d.proba = {"P1-P2": inconnue}
    r = secours.diagnostic(topo, frozenset(), 2, "hiver", d, config(), False, avec_flux=False)
    assert r["risque_mw"] is None
    assert r["proba_coupure"] is None


def test_les_lignes_inactives_sans_meteo_ne_bloquent_pas_un_risque_connu():
    topo = reseau(["P1-P2", "P2-P3"], {"P2": 5, "P3": 10})
    d = donnees(topo)
    d.proba = {"P1-P2": 0.1}
    r = secours.diagnostic(topo, frozenset({"L:P2-P3"}), 2, "hiver", d, config(), False, avec_flux=False)
    assert r["risque_mw"] == pytest.approx(0.5)
    assert r["proba_coupure"] == pytest.approx(0.1)


def test_le_risque_connu_garde_la_formule_existante():
    topo = reseau(["P1-P2", "P2-P3"], {"P2": 5, "P3": 10})
    d = donnees(topo)
    d.proba = {"P1-P2": 0.1, "P2-P3": 0.2}
    r = secours.diagnostic(topo, frozenset(), 2, "hiver", d, config(), False, avec_flux=False)
    assert r["risque_mw"] == pytest.approx(3.5)
    assert r["proba_coupure"] == pytest.approx(0.28)


def test_un_plan_inconnu_ne_passe_pas_devant_un_plan_connu_a_gains_egaux():
    topo = reseau(BOUCLE, CONSO)
    d = donnees(topo)
    d.proba = {nom: 0.01 for nom in topo.lignes if nom != "P3-P4"}
    options = dict(d=d, delais={"L:P2-P3": 1, "L:P3-P4": 1})
    r = chercher(topo, {"L:P2-P3", "L:P3-P4"}, **options)
    simples = [s for s in r["solutions"] if s["nb_actions"] == 1]
    assert simples
    assert simples[0]["id"] == "L:P2-P3"
    assert simples[0]["risque_mw"] is not None
    assert [s["id"] for s in r["solutions"]] == [s["id"] for s in chercher(topo, {"L:P2-P3", "L:P3-P4"}, **options)["solutions"]]



def ligne_enrichie(nom, souterrain=0):
    return {"nom": nom, **ligne(souterrain), "r_ohm": 1.0, "x_ohm": 2.0, "b_us": 3.0,
            "s_max_hiver_mva": 100.0, "s_max_ete_mva": 90.0,
            "type_pose": "souterrain" if souterrain == 100 else "aerien" if souterrain == 0 else "aero_souterrain"}


def installer_service(monkeypatch, conditions=True):
    appels = []
    def charger(jour, archive):
        appels.append((jour, archive))
        heures = meteo_horaire._heures(jour)
        data = []
        for i in range(len(meteo_horaire.POINTS)):
            point = {"hourly_units": {"temperature_2m": "°C"}, "hourly": {
                "time": heures[:], "temperature_2m": [10 + h + i / 100 for h in range(len(heures))]}}
            if conditions:
                point["hourly_units"].update(wind_gusts_10m="km/h", weather_code="wmo code")
                point["hourly"].update(wind_gusts_10m=[60 + 3 * h + i / 100 for h in range(len(heures))], weather_code=[95] * len(heures))
            data.append(point)
        return data
    monkeypatch.setattr(meteo_horaire, "_charger", charger)
    monkeypatch.setattr(meteo_horaire, "service", meteo_horaire.ServiceMeteoHoraire(lambda: date(2026, 12, 11)))
    return appels


def test_charger_les_grandeurs_techniques_ne_lit_aucune_source_meteo(monkeypatch):
    monkeypatch.setattr(meteo_horaire, "_charger", lambda *a: pytest.fail("appel météo inattendu"))
    topo = reseau(["P1-P2"])
    base = BaseMeteo(caracteristiques_lignes=[ligne_enrichie("P1-P2")])
    d = secours.charger_donnees(base, topo, INSTANT)
    assert not d.proba
    assert not any(nom.startswith("meteo_") or nom == "fragilite_lignes_mois" for nom in base.lectures)


def test_les_secours_reutilisent_exactement_le_jour_l_heure_et_le_modele_de_la_carte(monkeypatch):
    appels = installer_service(monkeypatch)
    instant = datetime(2025, 3, 16, 12, 45)
    topo = reseau(["P1-P2", "P2-P3"], {"P2": 5, "P3": 10})
    d = secours.charger_donnees(BaseMeteo(caracteristiques_lignes=[ligne_enrichie("P1-P2"), ligne_enrichie("P2-P3", 40)]), topo, instant)
    carte = meteo_horaire.service.lire(instant.date())
    assert callable(getattr(secours, "actualiser_meteo", None))
    secours.actualiser_meteo(topo, instant, d, "P2")
    grille = meteo_horaire.grille_pour_instant(carte, instant)
    attendu = meteo_horaire.conditions_au_point(grille, topo.postes["P2"].lat, topo.postes["P2"].lon)
    assert d.meteo["source"] == "open_meteo"
    assert d.meteo["modele"] == carte["source"]
    assert d.meteo["jour"] == carte["jour"]
    assert d.meteo["heure"] == "2025-03-16T12:00"
    assert d.meteo["conditions"] == attendu
    assert d.meteo["couverture"] == {"lignes_renseignees": 2, "lignes_total": 2}
    assert len(appels) == 1
    for nom, ligne_topo in topo.lignes.items():
        debut, fin = topo.postes[ligne_topo.depart], topo.postes[ligne_topo.arrivee]
        cond = meteo_horaire.conditions_au_point(grille, (debut.lat + fin.lat) / 2, (debut.lon + fin.lon) / 2)
        assert d.proba[nom] == pytest.approx(probabilite(40 if nom == "P2-P3" else 0,
            temperature_c=cond["temperature_c"], rafale_kmh=cond["rafale_kmh"], orage=cond["orage"], neige=cond["neige"], verglas=cond["verglas"]))


def test_l_absence_de_meteo_sur_la_carte_reste_absente_dans_les_secours(monkeypatch):
    appels = installer_service(monkeypatch)
    topo = reseau(["P1-P2"], {"P2": 10})
    d = secours.charger_donnees(BaseMeteo(caracteristiques_lignes=[ligne_enrichie("P1-P2")]), topo, INSTANT)
    carte = meteo_horaire.service.lire(INSTANT.date())
    assert callable(getattr(secours, "actualiser_meteo", None))
    secours.actualiser_meteo(topo, INSTANT, d, "P2")
    assert d.meteo["source"] == "aucune" and d.meteo["texte"] == carte["raison"]
    assert not d.proba and not appels
    assert secours.diagnostic(topo, frozenset(), 2, "hiver", d, config(), False, avec_flux=False)["risque_mw"] is None


def test_une_carte_sans_rafales_ne_produit_pas_un_risque_aerien_connu(monkeypatch):
    installer_service(monkeypatch, conditions=False)
    instant = datetime(2025, 3, 16, 12)
    topo = reseau(["P1-P2", "P2-P3"])
    d = secours.charger_donnees(BaseMeteo(caracteristiques_lignes=[ligne_enrichie("P1-P2"), ligne_enrichie("P2-P3", 100)]), topo, instant)
    assert callable(getattr(secours, "actualiser_meteo", None))
    secours.actualiser_meteo(topo, instant, d, "P2")
    assert d.meteo["source"] == "open_meteo" and d.meteo["conditions"]["temperature_c"] is not None
    assert d.meteo["conditions"]["rafale_kmh"] is None
    assert set(d.proba) == {"P2-P3"}


def test_une_heure_inexistante_ne_recoit_pas_les_conditions_voisines(monkeypatch):
    installer_service(monkeypatch)
    instant = datetime(2025, 3, 30, 2, 30)
    topo = reseau(["P1-P2"])
    d = secours.charger_donnees(BaseMeteo(caracteristiques_lignes=[ligne_enrichie("P1-P2")]), topo, instant)
    assert callable(getattr(secours, "actualiser_meteo", None))
    secours.actualiser_meteo(topo, instant, d, "P2")
    assert d.meteo["source"] == "aucune" and not d.proba


def test_la_meteo_commune_ne_cree_pas_les_longueurs_manquantes(monkeypatch):
    installer_service(monkeypatch)
    instant = datetime(2025, 3, 16, 12)
    topo = reseau(["P1-P2"], {"P2": 10})
    d = secours.charger_donnees(BaseMeteo(), topo, instant)
    assert callable(getattr(secours, "actualiser_meteo", None))
    secours.actualiser_meteo(topo, instant, d, "P2")
    assert d.meteo["source"] == "open_meteo" and not d.proba
    assert d.meteo["couverture"] == {"lignes_renseignees": 0, "lignes_total": 1}
