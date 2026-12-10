"""Importe la météo RÉELLE de Corse (Météo-France, données climatologiques de base quotidiennes).

Source : https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes (Licence Ouverte 2.0)
Fichiers du département 20 (Corse), à télécharger dans data/externes/meteo/ :
    Q_20_latest-2025-2026_RR-T-Vent.csv.gz        Q_20_latest-2025-2026_autres-parametres.csv.gz
    Q_20_previous-1950-2024_RR-T-Vent.csv.gz      Q_20_previous-1950-2024_autres-parametres.csv.gz
(python -m scripts.meteo_corse --telecharger les récupère.)

Ce qui est chargé en base :
    meteo_stations       les stations utiles (vent mesuré, ou orages observés), position et altitude ;
    meteo_quotidien      2025-2026 jour par jour : rafale max, températures, pluie, orage, neige, grêle, verglas ;
    meteo_climatologie   pour chaque station et chaque mois, le nombre moyen de jours « à risque » sur 2005-2024.

Aucune donnée du projet n'est envoyée : on télécharge les fichiers publics de tout le département.
"""
import argparse
import urllib.request
from pathlib import Path

import pandas as pd
from sqlalchemy import text

from commun.db import get_engine

DOSSIER = Path(__file__).resolve().parent.parent / "data/externes/meteo"
URL = "https://meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/QUOT/"
FICHIERS = {
    "recent_vent": "Q_20_latest-2025-2026_RR-T-Vent.csv.gz",
    "recent_autres": "Q_20_latest-2025-2026_autres-parametres.csv.gz",
    "ancien_vent": "Q_20_previous-1950-2024_RR-T-Vent.csv.gz",
    "ancien_autres": "Q_20_previous-1950-2024_autres-parametres.csv.gz",
}
PERIODE_CLIMAT = (2005, 2024)          # 20 ans : assez pour une moyenne, assez récent pour le climat actuel
ALTITUDE_MAX = 1500                    # les postes et lignes HTB ne montent pas aux stations de haute montagne
SEUILS = {"rafale_80": 80, "rafale_100": 100, "rafale_130": 130}   # km/h, rafale instantanée à 10 m (FXI)

SCHEMA = """
CREATE TABLE IF NOT EXISTS meteo_stations (
    num_poste TEXT PRIMARY KEY, nom TEXT NOT NULL, lat DOUBLE PRECISION, lon DOUBLE PRECISION, alti INTEGER,
    mesure_vent BOOLEAN NOT NULL, observe_orages BOOLEAN NOT NULL);
CREATE TABLE IF NOT EXISTS meteo_quotidien (
    num_poste TEXT REFERENCES meteo_stations, jour DATE, rafale_kmh REAL, tx REAL, tn REAL, pluie_mm REAL,
    orage BOOLEAN, eclair BOOLEAN, neige BOOLEAN, grele BOOLEAN, verglas BOOLEAN, PRIMARY KEY (num_poste, jour));
CREATE TABLE IF NOT EXISTS meteo_climatologie (
    num_poste TEXT REFERENCES meteo_stations, mois INTEGER CHECK (mois BETWEEN 1 AND 12),
    jours_rafale_80 REAL, jours_rafale_100 REAL, jours_rafale_130 REAL, jours_chaleur_35 REAL,
    jours_pluie_50 REAL, jours_orage REAL, jours_neige REAL, jours_verglas REAL, nb_annees INTEGER,
    PRIMARY KEY (num_poste, mois));
"""


def telecharger():
    DOSSIER.mkdir(parents=True, exist_ok=True)
    for nom in FICHIERS.values():
        print("Téléchargement", nom)
        urllib.request.urlretrieve(URL + nom, DOSSIER / nom)


def lire(nom: str, colonnes: list[str]) -> pd.DataFrame:
    d = pd.read_csv(DOSSIER / FICHIERS[nom], sep=";", usecols=colonnes, dtype={"NUM_POSTE": str})
    d["jour"] = pd.to_datetime(d.pop("AAAAMMJJ").astype(str), format="%Y%m%d")
    return d


def preparer():
    base = ["NUM_POSTE", "NOM_USUEL", "LAT", "LON", "ALTI", "AAAAMMJJ"]
    vent = pd.concat([lire(k, base + ["FXI", "TX", "TN", "RR"]) for k in ("ancien_vent", "recent_vent")])
    autres = pd.concat([lire(k, ["NUM_POSTE", "AAAAMMJJ", "ORAG", "ECLAIR", "NEIG", "GRELE", "VERGLAS"])
                        for k in ("ancien_autres", "recent_autres")])
    vent = vent[vent.jour.dt.year >= PERIODE_CLIMAT[0]]
    autres = autres[autres.jour.dt.year >= PERIODE_CLIMAT[0]]
    vent["rafale_kmh"] = vent.pop("FXI") * 3.6                      # m/s -> km/h

    # Stations retenues : altitude raisonnable, et vent mesuré (≥ 300 jours en 2025) ou orages observés.
    v25 = vent[vent.jour.dt.year == 2025].groupby("NUM_POSTE").rafale_kmh.count()
    o25 = autres[autres.jour.dt.year == 2025].groupby("NUM_POSTE").ORAG.count()
    infos = vent.sort_values("jour").groupby("NUM_POSTE")[["NOM_USUEL", "LAT", "LON", "ALTI"]].last()
    infos["mesure_vent"] = infos.index.map(lambda n: v25.get(n, 0) >= 300)
    infos["observe_orages"] = infos.index.map(lambda n: o25.get(n, 0) >= 300)
    infos = infos[(infos.ALTI <= ALTITUDE_MAX) & (infos.mesure_vent | infos.observe_orages)]

    jours = vent.merge(autres, on=["NUM_POSTE", "jour"], how="left")
    jours = jours[jours.NUM_POSTE.isin(infos.index)]

    # Climatologie : nombre moyen de jours par mois sur la période de référence
    c = jours[jours.jour.dt.year.between(*PERIODE_CLIMAT)].copy()
    c["annee"], c["mois"] = c.jour.dt.year, c.jour.dt.month
    for nom, seuil in SEUILS.items():
        c[nom] = (c.rafale_kmh >= seuil).where(c.rafale_kmh.notna())
    c["chaleur_35"] = (c.TX >= 35).where(c.TX.notna())
    c["pluie_50"] = (c.RR >= 50).where(c.RR.notna())
    for col, src in (("orage", "ORAG"), ("neige", "NEIG"), ("verglas", "VERGLAS")):
        c[col] = (c[src] == 1).where(c[src].notna())
    indicateurs = [*SEUILS, "chaleur_35", "pluie_50", "orage", "neige", "verglas"]
    # moyenne des jours par mois, uniquement sur les mois assez complets (≥ 25 jours mesurés)
    par_mois = c.groupby(["NUM_POSTE", "annee", "mois"]).agg(
        **{i: (i, "sum") for i in indicateurs}, **{f"n_{i}": (i, "count") for i in indicateurs})
    lignes = []
    for (poste, mois), g in par_mois.groupby(level=["NUM_POSTE", "mois"]):
        ligne = {"num_poste": poste, "mois": mois}
        for i in indicateurs:
            ok = g[g[f"n_{i}"] >= 25]
            ligne[f"jours_{i}"] = round(float(ok[i].mean()), 2) if len(ok) else None
        ligne["nb_annees"] = int(g.index.get_level_values("annee").nunique())
        lignes.append(ligne)
    climat = pd.DataFrame(lignes)

    recents = jours[jours.jour.dt.year >= 2025].rename(columns={"TX": "tx", "TN": "tn", "RR": "pluie_mm"})
    for col, src in (("orage", "ORAG"), ("eclair", "ECLAIR"), ("neige", "NEIG"), ("grele", "GRELE"), ("verglas", "VERGLAS")):
        recents[col] = recents[src].map({1: True, 0: False})
    recents = recents[["NUM_POSTE", "jour", "rafale_kmh", "tx", "tn", "pluie_mm", "orage", "eclair", "neige", "grele", "verglas"]]
    return infos, recents, climat


def charger(conn, infos, recents, climat):
    for instruction in SCHEMA.split(";"):
        if instruction.strip():
            conn.execute(text(instruction))
    conn.execute(text("TRUNCATE meteo_climatologie, meteo_quotidien, meteo_stations"))
    stations = infos.reset_index().rename(columns={"NUM_POSTE": "num_poste", "NOM_USUEL": "nom", "LAT": "lat", "LON": "lon", "ALTI": "alti"})
    stations.to_sql("meteo_stations", conn, if_exists="append", index=False)
    recents.rename(columns={"NUM_POSTE": "num_poste"}).to_sql("meteo_quotidien", conn, if_exists="append", index=False, chunksize=5000)
    climat.rename(columns={"jours_rafale_80": "jours_rafale_80"}).to_sql("meteo_climatologie", conn, if_exists="append", index=False)
    return {"stations": len(stations), "stations_vent": int(stations.mesure_vent.sum()),
            "stations_orages": int(stations.observe_orages.sum()), "jours_2025_2026": len(recents), "climatologie": len(climat)}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--telecharger", action="store_true", help="récupérer d'abord les fichiers Météo-France")
    args = p.parse_args()
    if args.telecharger:
        telecharger()
    infos, recents, climat = preparer()
    with get_engine().begin() as conn:
        print(charger(conn, infos, recents, climat))
