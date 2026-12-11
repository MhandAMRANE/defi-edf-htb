"""Comparaison météo horaire des dates de travaux, sans requête réseau."""

import json
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from backend import meteo_horaire, secours, travaux_meteo


def ligne(pose="aerien", longueur=20, souterrain=0):
    return {"latitude": 42.0, "longitude": 9.0, "pose": pose, "raison": None,
            "caracteristiques": {"longueur_trace_km": longueur, "longueur_souterraine_km": souterrain}}


def creneau(jour=16, score=100, duree=2):
    debut = datetime(2025, 3, jour, 7)
    return {"debut": debut, "fin": debut + timedelta(hours=duree), "score_minimum": score,
            "niveau": "vert" if score == 100 else "orange", "message": "Résultat réseau conservé"}


def reponse(jour, rafale=100, temperature=36, code=95, source="Archive ICON-EU · DWD"):
    heures = meteo_horaire._heures(jour)
    return {"jour": jour.isoformat(), "disponible": True, "source": source, "raison": None,
            "grille": {"latitudes": [41.0, 43.0], "longitudes": [8.0, 10.0],
                       "heures": [{"instant": t, "local": datetime.fromtimestamp(t, meteo_horaire.PARIS).strftime("%Y-%m-%dT%H:%M")} for t in heures],
                       "temperatures": [[temperature] * 4 for _ in heures], "rafales": [[rafale] * 4 for _ in heures],
                       "codes": [[code] * 4 for _ in heures]}}


def installer_service(monkeypatch, reponses):
    appels = []
    def lire(jours, lat, lon):
        appels.append((set(jours), lat, lon))
        return {jour: reponses[jour] for jour in jours if jour in reponses}
    monkeypatch.setattr(meteo_horaire.service, "lire_jours_au_point", lire, raising=False)
    return appels


@pytest.mark.parametrize("pose,souterrain,phenomenes", [
    ("aerien", 0, ["rafales_fortes", "orage"]),
    ("souterrain", 20, ["chaleur"]),
    ("aero_souterrain", 8, ["rafales_fortes", "orage", "chaleur"]),
])
def test_un_creneau_complet_reutilise_le_modele_des_secours(monkeypatch, pose, souterrain, phenomenes):
    candidat = creneau()
    jour = candidat["debut"].date()
    appels = installer_service(monkeypatch, {jour: reponse(jour)})
    profil = ligne(pose, souterrain=souterrain)
    resultat = travaux_meteo.classer([candidat], profil)[0]
    meteo = resultat["meteo"]
    fragilite = json.loads((secours.RACINE / "config/fragilite_climatique.json").read_text())
    attendu = secours._probabilite_journaliere(profil["caracteristiques"], {
        "temperature_c": 36, "rafale_kmh": 100, "orage": True, "neige": False, "verglas": False}, fragilite)
    assert meteo["etat"] == "complete"
    assert meteo["indice"] == pytest.approx(attendu * 100, abs=1e-6)
    assert meteo["heures_evaluees"] == meteo["heures_totales"] == 2
    assert meteo["pose"] == pose and meteo["sources"] == ["Archive ICON-EU · DWD"]
    assert meteo["temperature_max_c"] == 36 and meteo["rafale_max_kmh"] == 100
    assert meteo["phenomenes"] == phenomenes
    assert meteo["heure_critique"] == "2025-03-16T07:00" and meteo["raison"] is None
    assert len(appels) == 1
    assert {cle: resultat[cle] for cle in candidat} == candidat
    assert "meteo" not in candidat


def test_la_meteo_ne_passe_jamais_devant_la_robustesse_du_reseau(monkeypatch):
    sure, fragile = creneau(16, 100), creneau(17, 75)
    installer_service(monkeypatch, {sure["debut"].date(): reponse(sure["debut"].date(), rafale=150),
                                   fragile["debut"].date(): reponse(fragile["debut"].date(), rafale=10, code=0)})
    assert [r["score_minimum"] for r in travaux_meteo.classer([fragile, sure], ligne())] == [100, 75]


def test_a_robustesse_egale_les_dates_connues_et_moins_exposees_passent_devant(monkeypatch):
    candidats = [creneau(jour) for jour in (16, 17, 18)]
    installer_service(monkeypatch, {candidats[1]["debut"].date(): reponse(candidats[1]["debut"].date(), rafale=110),
                                   candidats[2]["debut"].date(): reponse(candidats[2]["debut"].date(), rafale=20, code=0)})
    resultat = travaux_meteo.classer(candidats, ligne())
    assert [r["debut"].day for r in resultat] == [18, 17, 16]
    assert resultat[-1]["meteo"]["indice"] is None


def test_le_tri_meteo_intervient_avant_la_limite_des_cinq_resultats(monkeypatch):
    candidats = [creneau(jour) for jour in range(16, 22)]
    installer_service(monkeypatch, {c["debut"].date(): reponse(c["debut"].date(), rafale=20 if c["debut"].day == 21 else 110, code=0) for c in candidats})
    resultat = travaux_meteo.classer(candidats, ligne(), nb=5)
    assert len(resultat) == 5 and resultat[0]["debut"].day == 21


def test_une_heure_absente_garde_un_indice_inconnu(monkeypatch):
    candidat = creneau()
    jour = candidat["debut"].date()
    data = reponse(jour)
    for cle in ("heures", "temperatures", "rafales", "codes"):
        data["grille"][cle].pop(8)
    installer_service(monkeypatch, {jour: data})
    meteo = travaux_meteo.classer([candidat], ligne())[0]["meteo"]
    assert meteo["etat"] == "partielle" and meteo["indice"] is None
    assert meteo["heures_evaluees"] == 1 and meteo["heures_totales"] == 2
    assert meteo["raison"] and meteo["heure_critique"] is None


@pytest.mark.parametrize("debut,total", [(datetime(2025, 3, 30), 23), (datetime(2025, 10, 26), 25)])
def test_les_changements_d_heure_comptent_les_vraies_heures(monkeypatch, debut, total):
    candidat = {**creneau(), "debut": debut, "fin": debut + timedelta(days=1)}
    data = reponse(debut.date(), rafale=20, code=0)
    if total == 25:
        data["grille"]["rafales"][3] = [150] * 4
    installer_service(monkeypatch, {debut.date(): data})
    meteo = travaux_meteo.classer([candidat], ligne())[0]["meteo"]
    assert meteo["etat"] == "complete"
    assert meteo["heures_evaluees"] == meteo["heures_totales"] == total
    if total == 25:
        assert meteo["rafale_max_kmh"] == 150 and meteo["heure_critique"] == "2025-10-26T02:00"


def test_les_bornes_du_chantier_sont_semi_ouvertes(monkeypatch):
    candidat = {**creneau(), "debut": datetime(2025, 3, 16, 7, 30), "fin": datetime(2025, 3, 16, 9)}
    jour = candidat["debut"].date()
    data = reponse(jour, code=0, rafale=20)
    data["grille"]["rafales"][9] = [150] * 4
    installer_service(monkeypatch, {jour: data})
    meteo = travaux_meteo.classer([candidat], ligne())[0]["meteo"]
    assert meteo["heures_totales"] == 2 and meteo["rafale_max_kmh"] == 20


def test_sans_candidat_ni_pose_connue_aucune_source_n_est_interrogee(monkeypatch):
    appels = installer_service(monkeypatch, {})
    assert travaux_meteo.classer([], ligne()) == []
    profil = {**ligne(), "pose": None, "caracteristiques": None, "raison": "Type de pose inconnu"}
    meteo = travaux_meteo.classer([creneau()], profil)[0]["meteo"]
    assert meteo["etat"] == "indisponible" and meteo["indice"] is None and not appels


def test_une_journee_sans_meteo_garde_le_resultat_reseau(monkeypatch):
    candidat = creneau()
    jour = candidat["debut"].date()
    installer_service(monkeypatch, {jour: {"jour": jour.isoformat(), "disponible": False, "grille": None, "source": None, "raison": "Date hors horizon"}})
    resultat = travaux_meteo.classer([candidat], ligne())[0]
    assert resultat["score_minimum"] == candidat["score_minimum"]
    assert resultat["meteo"]["etat"] == "indisponible" and resultat["meteo"]["indice"] is None
    assert "horizon" in resultat["meteo"]["raison"]


class BaseLigne:
    def __init__(self, base, enrichie=None):
        self.base, self.enrichie = base, enrichie

    def execute(self, query, params=None):
        sql = str(query)
        if "to_regclass" in sql:
            return SimpleNamespace(scalar=lambda: self.enrichie is not None)
        row = self.enrichie if "FROM caracteristiques_lignes" in sql else self.base
        return SimpleNamespace(mappings=lambda: SimpleNamespace(one_or_none=lambda: row))


def ligne_base(**changements):
    return {"type_pose": "aerien", "longueur_trace_km": 12.0, "depart_lat": 41.9, "depart_lon": 8.9,
            "arrivee_lat": 42.1, "arrivee_lon": 9.1, "depart_estime": False, "arrivee_estime": False, **changements}


def test_les_caracteristiques_mixtes_enrichies_gardent_leurs_proportions():
    enrichie = {"type_pose": "aero_souterrain", "longueur_trace_km": 20.0, "longueur_souterraine_km": 7.0}
    profil = travaux_meteo.charger_ligne(BaseLigne(ligne_base(), enrichie), 1)
    assert profil["pose"] == "aero_souterrain"
    assert profil["caracteristiques"] == {"longueur_trace_km": 20.0, "longueur_souterraine_km": 7.0}
    assert profil["latitude"] == 42 and profil["longitude"] == 9


@pytest.mark.parametrize("pose,souterrain", [("aerien", 0), ("souterrain", 12.0)])
def test_une_pose_declaree_sans_enrichissement_utilise_la_longueur_du_trace(pose, souterrain):
    profil = travaux_meteo.charger_ligne(BaseLigne(ligne_base(type_pose=pose)), 1)
    assert profil["pose"] == pose
    assert profil["caracteristiques"] == {"longueur_trace_km": 12.0, "longueur_souterraine_km": souterrain}


@pytest.mark.parametrize("changements", [{"type_pose": None}, {"type_pose": "aero_souterrain"}, {"longueur_trace_km": None}, {"depart_estime": True}])
def test_une_pose_une_geometrie_ou_une_proportion_inconnue_reste_inconnue(changements):
    profil = travaux_meteo.charger_ligne(BaseLigne(ligne_base(**changements)), 1)
    assert profil["caracteristiques"] is None and profil["raison"]


@pytest.mark.parametrize("pose,souterrain", [("aerien", 8.0), ("souterrain", 8.0), ("aero_souterrain", 0.0)])
def test_une_pose_contradictoire_avec_les_longueurs_reste_inconnue(pose, souterrain):
    enrichie = {"type_pose": pose, "longueur_trace_km": 20.0, "longueur_souterraine_km": souterrain}
    profil = travaux_meteo.charger_ligne(BaseLigne(ligne_base(), enrichie), 1)
    assert profil["caracteristiques"] is None and profil["raison"]


from test_api import client  # noqa: E402


def test_api_conserve_la_liste_et_libere_sql_avant_la_meteo(client, monkeypatch):
    from backend import main
    appels = []
    def lire(jours, lat, lon):
        assert main.engine.pool.checkedout() == 0
        appels.append(set(jours))
        return {}
    monkeypatch.setattr(meteo_horaire.service, "lire_jours_au_point", lire)
    reponse_http = client.get("/travaux/meilleures-dates", params={"ligne_id": 1, "duree_heures": 2,
        "debut": "2027-01-10T00:00", "fin": "2027-01-17T00:00"})
    assert reponse_http.status_code == 200, reponse_http.text
    resultats = reponse_http.json()
    assert isinstance(resultats, list) and resultats and len(resultats) <= 5
    for resultat in resultats:
        assert {"debut", "fin", "score_minimum", "niveau", "message", "meteo"} <= set(resultat)
        assert resultat["meteo"]["heures_totales"] == 2
        assert resultat["meteo"]["indice"] is None
    assert len(appels) == 1


def test_api_sans_creneau_ne_lit_aucune_meteo(client, monkeypatch):
    monkeypatch.setattr(meteo_horaire.service, "lire_jours_au_point", lambda *a: pytest.fail("appel inattendu"))
    reponse_http = client.get("/travaux/meilleures-dates", params={"ligne_id": 1, "duree_heures": 720,
        "debut": "2027-01-10T00:00", "fin": "2027-01-11T00:00"})
    assert reponse_http.status_code == 200 and reponse_http.json() == []
