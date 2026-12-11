"""Carte des températures : grille réelle normalisée, réponses HTTP externes simulées."""
import io
import json
import time
import urllib.request
import pytest
from fastapi.testclient import TestClient

@pytest.fixture
def meteo_client(monkeypatch):
    from backend import main
    monkeypatch.setattr(main.meteo, "service", main.meteo.ServiceMeteo())
    instant = int(time.time()) // 900 * 900
    donnees = [{"current": {"time": instant, "temperature_2m": i % 8 + i // 8}} for i in range(96)]
    appels = []
    def ouvrir(requete, timeout):
        appels.append(requete.full_url)
        return io.BytesIO(json.dumps(donnees).encode())
    monkeypatch.setattr(urllib.request, "urlopen", ouvrir)
    with TestClient(main.app) as client:
        yield client, donnees, appels

def test_le_service_fournit_une_grille_de_temperature_sans_base(meteo_client):
    client, _, appels = meteo_client
    reponse = client.get("/meteo/actuelle")
    assert reponse.status_code == 200
    assert "grille" in reponse.json()
    grille = reponse.json()["grille"]
    assert len(grille["latitudes"]) == 12
    assert len(grille["longitudes"]) == 8
    assert len(grille["temperatures"]) == 96
    assert grille["temperatures"][0] == 0
    assert len(appels) == 1 and appels[0].startswith("https://api.open-meteo.com/")

def test_une_temperature_absente_ou_invalide_reste_inconnue(meteo_client):
    client, donnees, _ = meteo_client
    donnees[0]["current"]["temperature_2m"] = None
    donnees[1]["current"]["temperature_2m"] = "12"
    donnees[2]["current"]["temperature_2m"] = True
    reponse = client.get("/meteo/actuelle")
    assert reponse.status_code == 200
    assert reponse.json()["grille"]["temperatures"][:3] == [None, None, None]

def test_une_grille_tronquee_nest_pas_affichee_comme_complete(meteo_client):
    client, donnees, _ = meteo_client
    donnees.pop()
    assert client.get("/meteo/actuelle").status_code == 503

def test_des_heures_differentes_ne_sont_pas_melangees_sur_la_carte(meteo_client):
    client, donnees, _ = meteo_client
    donnees[1]["current"]["time"] -= 3600
    assert client.get("/meteo/actuelle").status_code == 503

def test_une_grille_sans_temperature_est_signalee(meteo_client):
    client, donnees, _ = meteo_client
    for point in donnees:
        point["current"]["temperature_2m"] = None
    assert client.get("/meteo/actuelle").status_code == 503

def test_le_cache_partage_limite_les_appels_pour_les_deux_cartes(meteo_client):
    client, _, appels = meteo_client
    assert client.get("/meteo/actuelle").status_code == 200
    assert client.get("/meteo/actuelle").status_code == 200
    assert len(appels) == 1

def test_une_panne_du_fournisseur_ninvente_pas_de_temperature(meteo_client, monkeypatch):
    client, _, _ = meteo_client
    def indisponible(*args, **kwargs):
        raise TimeoutError()
    monkeypatch.setattr(urllib.request, "urlopen", indisponible)
    assert client.get("/meteo/actuelle").status_code == 503
