"""Complète le réseau importé (classeur EDF) avec des caractéristiques réalistes et l'exposition climatique.

Ce que le classeur EDF ne fournit pas est CRÉÉ à partir des hypothèses de config/caracteristiques_reseau.json :
    - type de pose (aérien, souterrain, aéro-souterrain), tension, longueur de tracé, conducteur,
      impédances et intensités admissibles été/hiver de chaque ligne ;
    - transformateurs 90/20 kV de chaque poste source, dimensionnés sur sa pointe RÉELLE ;
    - réseau HTA 20 kV de secours : départs, et liens de reprise entre postes voisins, dont la capacité
      totale reprend la limite de reprise RÉELLE du classeur.
L'exposition climatique utilise la météo RÉELLE (python -m scripts.meteo_corse, à lancer d'abord) et les
taux de défaut CRÉÉS de config/fragilite_climatique.json.

Les résultats décrivent le réseau réel : ils restent en base et dans data/enrichi/ (hors Git).
Lancer :  python -m scripts.enrichir_reseau
"""
import json
import math
from pathlib import Path

import pandas as pd
from sqlalchemy import text

from commun.db import get_engine

RACINE = Path(__file__).resolve().parent.parent
SORTIE = RACINE / "data/enrichi"

SCHEMA = """
CREATE TABLE IF NOT EXISTS caracteristiques_lignes (
    ligne_id INTEGER PRIMARY KEY REFERENCES lignes ON DELETE CASCADE,
    type_pose TEXT NOT NULL CHECK (type_pose IN ('aerien', 'souterrain', 'aero_souterrain')),
    tension_kv INTEGER NOT NULL, longueur_trace_km REAL NOT NULL, longueur_souterraine_km REAL NOT NULL,
    conducteur TEXT NOT NULL, r_ohm REAL, x_ohm REAL, b_us REAL,
    i_max_hiver_a REAL, i_max_ete_a REAL, s_max_hiver_mva REAL, s_max_ete_mva REAL,
    transit_max_2025_mw REAL, charge_max_ete_pct REAL,
    station_vent TEXT, distance_station_vent_km REAL, station_orages TEXT, distance_station_orages_km REAL,
    zone_urbaine TEXT, origine TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transformateurs_postes (
    poste_id INTEGER REFERENCES postes ON DELETE CASCADE, rang INTEGER, puissance_mva REAL NOT NULL,
    tension_primaire_kv INTEGER, tension_secondaire_kv INTEGER, origine TEXT NOT NULL, PRIMARY KEY (poste_id, rang));
CREATE TABLE IF NOT EXISTS reseau_hta_postes (
    poste_id INTEGER PRIMARY KEY REFERENCES postes ON DELETE CASCADE, tension_kv INTEGER, nb_departs INTEGER,
    pointe_mw REAL, marge_transformation_mw REAL, origine TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS liens_secours_hta (
    poste_secouru_id INTEGER REFERENCES postes ON DELETE CASCADE, poste_secours_id INTEGER REFERENCES postes ON DELETE CASCADE,
    distance_km REAL, capacite_hiver_mw REAL, capacite_ete_mw REAL, telecommande BOOLEAN, delai_min INTEGER,
    nb_departs_mobilises INTEGER, origine TEXT NOT NULL, PRIMARY KEY (poste_secouru_id, poste_secours_id));
CREATE TABLE IF NOT EXISTS fragilite_lignes_mois (
    ligne_id INTEGER REFERENCES lignes ON DELETE CASCADE, mois INTEGER CHECK (mois BETWEEN 1 AND 12),
    defauts_attendus REAL, probabilite_defaut REAL, cause_principale TEXT, PRIMARY KEY (ligne_id, mois));
"""


def km(lat1, lon1, lat2, lon2) -> float:
    """Distance à vol d'oiseau (formule de haversine)."""
    p = math.radians
    a = math.sin(p(lat2 - lat1) / 2) ** 2 + math.cos(p(lat1)) * math.cos(p(lat2)) * math.sin(p(lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(a))


def zone_urbaine(lat, lon, zones) -> str | None:
    proches = [(km(lat, lon, z["lat"], z["lon"]), z["nom"]) for z in zones if km(lat, lon, z["lat"], z["lon"]) <= z["rayon_km"]]
    return min(proches)[1] if proches else None


def plus_proche(lat, lon, stations: pd.DataFrame):
    d = stations.apply(lambda s: km(lat, lon, s.lat, s.lon), axis=1)
    i = d.idxmin()
    return stations.loc[i, "num_poste"], round(float(d[i]), 1)


def lire_reseau(conn):
    q = lambda sql: pd.read_sql(text(sql), conn)
    postes = q("""SELECT p.id, p.nom, ST_Y(p.position) AS lat, ST_X(p.position) AS lon,
                         (SELECT max(mw) FROM consommations c WHERE c.poste_id = p.id) AS pointe_mw,
                         r.limite_hiver, r.limite_ete
                  FROM postes p LEFT JOIN reprises r ON r.poste_id = p.id""").set_index("nom")
    lignes = q("""SELECT l.id, l.nom, d.nom AS depart, a.nom AS arrivee,
                         (SELECT max(mw) FROM transits t WHERE t.ligne_id = l.id) AS transit_max
                  FROM lignes l JOIN postes d ON d.id = l.poste_depart_id JOIN postes a ON a.id = l.poste_arrivee_id""")
    stations = q("SELECT * FROM meteo_stations")
    climat = q("SELECT * FROM meteo_climatologie")
    return postes, lignes, stations, climat


def transformateurs(postes, h):
    t = h["transformateurs"]
    res = []
    for nom, p in postes.iterrows():
        if pd.isna(p.pointe_mw):
            continue                                   # poste d'interconnexion supposé : pas de transformation
        besoin = p.pointe_mw / h["facteur_puissance"] / t["surcharge_temporaire"]   # un seul TR doit passer la pointe
        s = next((g for g in t["gamme_mva"] if g >= besoin), t["gamme_mva"][-1])
        res += [{"poste_id": int(p.id), "rang": k + 1, "puissance_mva": s, "tension_primaire_kv": h["tension_htb_kv"],
                 "tension_secondaire_kv": h["tension_hta_kv"], "origine": "créé (dimensionné sur la pointe réelle)"}
                for k in range(t["nombre"])]
    return pd.DataFrame(res)


def caracteristiques(postes, lignes, stations, h):
    tp, cond = h["type_pose"], h["conducteurs"]
    charges = set(postes.pointe_mw.nlargest(h["choix_conducteur_aerien"]["nb_postes_les_plus_charges"]).index)
    vent = stations[stations.mesure_vent]
    orages = stations[stations.observe_orages]
    res = []
    for l in lignes.itertuples():
        a, b = postes.loc[l.depart], postes.loc[l.arrivee]
        droit = km(a.lat, a.lon, b.lat, b.lon)
        za, zb = zone_urbaine(a.lat, a.lon, tp["zones_urbaines"]), zone_urbaine(b.lat, b.lon, tp["zones_urbaines"])
        if (za and zb) or droit < tp["longueur_max_souterraine_courte_km"]:
            pose, part_sout = "souterrain", 1.0
        elif za or zb:
            pose, part_sout = "aero_souterrain", tp["part_souterraine_mixte"]
        else:
            pose, part_sout = "aerien", 0.0
        trace = droit * (part_sout * tp["sinuosite"]["souterrain"] + (1 - part_sout) * tp["sinuosite"]["aerien"])
        l_sout, l_aer = trace * part_sout, trace * (1 - part_sout)
        aerien = "almelec_366" if (l.nom[-2:] in ("_A", "_B") or {l.depart, l.arrivee} & charges) else "almelec_228"
        parts = [(c, lg) for c, lg in ((aerien, l_aer), ("cable_alu_800", l_sout)) if lg > 0]
        u = h["tension_htb_kv"]
        i_h = min(cond[c]["i_hiver"] for c, _ in parts)
        i_e = min(cond[c]["i_ete"] for c, _ in parts)
        s_e = math.sqrt(3) * u * i_e / 1000
        lat_m, lon_m = (a.lat + b.lat) / 2, (a.lon + b.lon) / 2
        sv, dv = plus_proche(lat_m, lon_m, vent)
        so, do = plus_proche(lat_m, lon_m, orages)
        res.append({
            "ligne_id": l.id, "type_pose": pose, "tension_kv": u,
            "longueur_trace_km": round(trace, 2), "longueur_souterraine_km": round(l_sout, 2),
            "conducteur": " + ".join(cond[c]["libelle"] for c, _ in parts),
            "r_ohm": round(sum(cond[c]["r"] * lg for c, lg in parts), 3),
            "x_ohm": round(sum(cond[c]["x"] * lg for c, lg in parts), 3),
            "b_us": round(sum(cond[c]["b"] * lg for c, lg in parts), 1),
            "i_max_hiver_a": i_h, "i_max_ete_a": i_e,
            "s_max_hiver_mva": round(math.sqrt(3) * u * i_h / 1000, 1), "s_max_ete_mva": round(s_e, 1),
            "transit_max_2025_mw": None if pd.isna(l.transit_max) else round(float(l.transit_max), 1),
            "charge_max_ete_pct": None if pd.isna(l.transit_max) else round(100 * l.transit_max / h["facteur_puissance"] / s_e, 1),
            "station_vent": sv, "distance_station_vent_km": dv, "station_orages": so, "distance_station_orages_km": do,
            "zone_urbaine": za or zb, "origine": "créé (règles de config/caracteristiques_reseau.json)",
        })
    return pd.DataFrame(res)


def reseau_hta(postes, tr, h):
    p_hta = h["hta"]
    s_tr = tr.groupby("poste_id").puissance_mva.agg(["sum", "max"]) if len(tr) else pd.DataFrame()
    avec_tr = postes[postes.id.isin(s_tr.index)]
    hta, liens = [], []
    for nom, p in avec_tr.iterrows():
        marge = (s_tr.loc[p.id, "sum"] - s_tr.loc[p.id, "max"]) * h["transformateurs"]["surcharge_temporaire"] * h["facteur_puissance"] - p.pointe_mw
        hta.append({"poste_id": int(p.id), "tension_kv": h["tension_hta_kv"],
                    "nb_departs": max(p_hta["departs_min"], math.ceil(p.pointe_mw / p_hta["mw_par_depart"])),
                    "pointe_mw": round(float(p.pointe_mw), 1), "marge_transformation_mw": round(float(marge), 1),
                    "origine": "créé (pointe réelle / départ type)"})
        if pd.isna(p.limite_hiver) and pd.isna(p.limite_ete):
            continue
        voisins = sorted((km(p.lat, p.lon, v.lat, v.lon), vn) for vn, v in avec_tr.iterrows() if vn != nom)
        voisins = [(d, vn) for d, vn in voisins if d <= p_hta["distance_max_km"]][: p_hta["voisins_max"]]
        if not voisins:
            continue
        poids = [1 / max(d, 1) for d, _ in voisins]
        for (d, vn), w in zip(voisins, poids):
            part = w / sum(poids)
            cap_h = None if pd.isna(p.limite_hiver) else round(float(p.limite_hiver) * part, 1)
            cap_e = None if pd.isna(p.limite_ete) else round(float(p.limite_ete) * part, 1)
            telecommande = d <= p_hta["distance_telecommande_km"]
            liens.append({"poste_secouru_id": int(p.id), "poste_secours_id": int(avec_tr.loc[vn, "id"]),
                          "distance_km": round(d, 1), "capacite_hiver_mw": cap_h, "capacite_ete_mw": cap_e,
                          "telecommande": telecommande,
                          "delai_min": p_hta["delai_telecommande_min"] if telecommande else p_hta["delai_manuel_min"],
                          "nb_departs_mobilises": max(1, math.ceil(max(cap_h or 0, cap_e or 0) / p_hta["mw_par_depart"])),
                          "origine": "créé (limite de reprise réelle répartie entre voisins)"})
    return pd.DataFrame(hta), pd.DataFrame(liens)


def fragilite(carac, climat, f):
    clim = climat.set_index(["num_poste", "mois"])
    res = []
    for c in carac.itertuples():
        l_aer = c.longueur_trace_km - c.longueur_souterraine_km
        for mois in range(1, 13):
            v = clim.loc[(c.station_vent, mois)] if (c.station_vent, mois) in clim.index else None
            o = clim.loc[(c.station_orages, mois)] if (c.station_orages, mois) in clim.index else None
            jour = lambda s, col: 0.0 if s is None or pd.isna(s[col]) else float(s[col])
            a = f["aerien"]["par_jour"]
            causes = {
                "fond": f["aerien"]["fond_par_an"] / 12 * l_aer / 100 + f["souterrain"]["fond_par_an"] / 12 * c.longueur_souterraine_km / 100,
                "vent": l_aer / 100 * (a["rafale_80_100"] * (jour(v, "jours_rafale_80") - jour(v, "jours_rafale_100"))
                                       + a["rafale_100_130"] * (jour(v, "jours_rafale_100") - jour(v, "jours_rafale_130"))
                                       + a["rafale_130"] * jour(v, "jours_rafale_130")),
                "foudre": l_aer / 100 * a["orage"] * jour(o, "jours_orage"),
                "neige et verglas": l_aer / 100 * (a["neige"] * jour(v, "jours_neige") + a["verglas"] * jour(v, "jours_verglas")),
                "chaleur": c.longueur_souterraine_km / 100 * f["souterrain"]["par_jour"]["chaleur_35"] * jour(v, "jours_chaleur_35"),
            }
            total = sum(causes.values())
            res.append({"ligne_id": c.ligne_id, "mois": mois, "defauts_attendus": round(total, 5),
                        "probabilite_defaut": round(1 - math.exp(-total), 5),
                        "cause_principale": max(causes, key=causes.get)})
    return pd.DataFrame(res)


def main():
    h = json.loads((RACINE / "config/caracteristiques_reseau.json").read_text(encoding="utf-8"))
    f = json.loads((RACINE / "config/fragilite_climatique.json").read_text(encoding="utf-8"))
    with get_engine().begin() as conn:
        if not conn.execute(text("SELECT to_regclass('meteo_stations')")).scalar():
            raise SystemExit("Lancer d'abord : python -m scripts.meteo_corse")
        postes, lignes, stations, climat = lire_reseau(conn)
        tr = transformateurs(postes, h)
        carac = caracteristiques(postes, lignes, stations, h)
        hta, liens = reseau_hta(postes, tr, h)
        frag = fragilite(carac, climat, f)
        for instruction in SCHEMA.split(";"):
            if instruction.strip():
                conn.execute(text(instruction))
        conn.execute(text("TRUNCATE fragilite_lignes_mois, liens_secours_hta, reseau_hta_postes, transformateurs_postes, caracteristiques_lignes"))
        tables = {"caracteristiques_lignes": carac, "transformateurs_postes": tr, "reseau_hta_postes": hta,
                  "liens_secours_hta": liens, "fragilite_lignes_mois": frag}
        for nom, df in tables.items():
            df.to_sql(nom, conn, if_exists="append", index=False)
        # les colonnes déjà prévues dans la table lignes reçoivent aussi le type de pose et la tension
        conn.execute(text("""UPDATE lignes l SET type_pose = CASE c.type_pose WHEN 'souterrain' THEN 'souterrain' ELSE 'aerien' END,
                                                 tension_kv = c.tension_kv
                             FROM caracteristiques_lignes c WHERE c.ligne_id = l.id"""))
    SORTIE.mkdir(parents=True, exist_ok=True)
    for nom, df in tables.items():
        df.to_csv(SORTIE / f"{nom}.csv", index=False, sep=";")
    print({nom: len(df) for nom, df in tables.items()})
    print("Types de pose :", carac.type_pose.value_counts().to_dict(),
          "| km souterrains :", round(carac.longueur_souterraine_km.sum(), 1), "/", round(carac.longueur_trace_km.sum(), 1))
    print("Charge max été (transit max 2025 / capacité) :", carac.charge_max_ete_pct.max(), "%")


if __name__ == "__main__":
    main()
