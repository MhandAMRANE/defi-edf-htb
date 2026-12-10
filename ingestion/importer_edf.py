"""Le « traducteur » : charge le fichier Excel fourni par EDF dans notre base.

    python -m ingestion.importer_edf data/reseau_et_contraintes_reference.xlsx

Le fichier EDF a 8 feuilles. Chacune est traduite vers nos tables :

    feuille EDF                  ->  notre table      ce qu'on fait
    ---------------------------      ---------------  ------------------------------------------
    postes                       ->  postes           nom + coordonnées GPS
    lignes                       ->  lignes           les 2 postes sont lus DANS le nom (Poste10-Poste24_A)
    lignes_dispo_histo (2025)    ->  etats_lignes     1 valeur par heure -> des PÉRIODES de consignation
    lignes_dispo_prev  (2027)    ->  etats_lignes     idem, source = prevision
    evenements_prev              ->  (contrôle)       doit correspondre exactement à lignes_dispo_prev
    lignes_puissance_histo       ->  transits         format large -> 3 colonnes (ligne, instant, MW)
    contraintes_texte            ->  contraintes      les textes affichés quand on consigne une ligne
    contrainte_postes_antenne    ->  consommations    matrice à remettre à plat (noms sur la 4e ligne)
                                     + reprises       limites de reprise hiver / été

Tout se fait dans UNE transaction : si une étape échoue, la base reste comme avant.
"""
import io
import json
import re
import sys
from pathlib import Path

import pandas as pd
from sqlalchemy import text

from commun.db import get_engine

RACINE = Path(__file__).resolve().parent.parent
COMPLEMENTS = RACINE / "config" / "postes_complements.json"
SCHEMA_EDF = RACINE / "docker" / "schema_edf.sql"
TENSION_KV = 90  # la notice EDF : « lignes HTB ... notamment à 90 000 volts »


# ============================================================================ lecture
def extremites(nom_ligne: str) -> tuple[str, str]:
    """'Poste11-Poste21_A' -> ('Poste11', 'Poste21'). Le suffixe _A/_B désigne un 2e circuit
    entre les mêmes postes : on le garde dans le nom de la ligne, mais pas pour trouver les postes."""
    sans_circuit = re.sub(r"_[A-Z]$", "", nom_ligne)
    depart, arrivee = sans_circuit.split("-")
    return depart, arrivee


def periodes_indisponibles(feuille: pd.DataFrame) -> list[tuple[str, pd.Timestamp, pd.Timestamp]]:
    """Feuille horaire (1 colonne par ligne, 1 = disponible, 0 = consignée) -> liste de périodes.

    Exemple : 0 de 04:00 à 09:00 inclus -> une période du 04:00 au 10:00
    (la valeur de 09:00 vaut pour toute l'heure 09:00-10:00)."""
    feuille = feuille.set_index("timestamp").sort_index()
    pas = pd.Timedelta(hours=1)
    periodes = []
    for ligne in feuille.columns:
        coupee = feuille[ligne] == 0
        # un nouveau bloc commence chaque fois que la valeur change
        bloc = (coupee != coupee.shift()).cumsum()
        for _, heures in feuille.index[coupee].to_series().groupby(bloc[coupee]):
            periodes.append((ligne, heures.iloc[0], heures.iloc[-1] + pas))
    return periodes


def lire_antenne(brut: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """La feuille contrainte_postes_antenne n'est pas un tableau simple :
        ligne 0 : titre « Pointe Soir Q80 »
        ligne 1 : limites de reprise N-2 en hiver
        ligne 2 : limites de reprise N-2 en été
        ligne 3 : NOMS DES POSTES
        lignes 4 et + : une ligne par semaine (1 à 52), la consommation en MW
    On la remet à plat en deux tableaux propres."""
    postes = brut.iloc[3, 1:].tolist()
    reprises = pd.DataFrame({"poste": postes,
                             "limite_hiver": pd.to_numeric(brut.iloc[1, 1:]).tolist(),
                             "limite_ete": pd.to_numeric(brut.iloc[2, 1:]).tolist()})
    semaines = brut.iloc[4:].dropna(how="all")
    conso = semaines.set_axis(["semaine"] + postes, axis=1).melt(id_vars="semaine", var_name="poste", value_name="mw")
    conso["semaine"] = conso["semaine"].astype(int)
    return conso.dropna(), reprises


# ============================================================================ contrôles
def verifier(f: dict[str, pd.DataFrame], complements: dict) -> list[str]:
    """Contrôle la cohérence du fichier AVANT de toucher à la base. Renvoie les remarques."""
    remarques = []
    connus = set(f["postes"]["name"])
    for ligne in f["lignes"]["name"]:
        for poste in extremites(ligne):
            if poste not in connus:
                if poste in complements and "alias_de" in complements[poste]:
                    remarques.append(f"Poste {poste} (ligne {ligne}) absent de la feuille postes : "
                                     f"traité comme {complements[poste]['alias_de']} (config/postes_complements.json)")
                elif poste in complements:
                    remarques.append(f"Poste {poste} (ligne {ligne}) absent de la feuille postes : "
                                     f"position prise dans config/postes_complements.json")
                else:
                    raise ValueError(f"Poste {poste} (ligne {ligne}) inconnu : ajoutez-le dans {COMPLEMENTS.name}")

    lignes = set(f["lignes"]["name"])
    for feuille in ("lignes_dispo_histo", "lignes_dispo_prev", "lignes_puissance_histo"):
        inconnues = set(f[feuille].columns) - lignes - {"timestamp"}
        if inconnues:
            remarques.append(f"{feuille} : colonnes ignorées (lignes inconnues) : {sorted(inconnues)}")

    # Les chantiers prévus (evenements_prev) doivent correspondre aux 0 de lignes_dispo_prev
    prev = f["lignes_dispo_prev"].set_index("timestamp")
    ecarts = 0
    for ev in f["evenements_prev"].itertuples():
        if not (prev.loc[ev.outage_begin:ev.outage_end, ev.name] == 0).all():
            ecarts += 1
    remarques.append(f"evenements_prev : {len(f['evenements_prev']) - ecarts}/{len(f['evenements_prev'])} "
                     f"chantiers cohérents avec lignes_dispo_prev")
    duree = (f["evenements_prev"].outage_end - f["evenements_prev"].outage_begin).dt.total_seconds() / 3600
    if (f["evenements_prev"].duration_h - duree).eq(1).all():
        remarques.append("evenements_prev : duration_h compte les heures de début ET de fin "
                         "(08:00 -> 17:00 = 10 h) ; on suit cette convention")
    return remarques


# ============================================================================ chargement
def charger(conn, f: dict[str, pd.DataFrame], complements: dict, fichier: str) -> dict:
    conn.execute(text(SCHEMA_EDF.read_text(encoding="utf-8")))
    conn.execute(text("TRUNCATE etats_lignes, imports, transits, contraintes, consommations, reprises, "
                      "lignes, postes RESTART IDENTITY CASCADE"))

    # ---- postes (ceux de la feuille + ceux du fichier de compléments)
    postes = [(p.name, p.Latitude, p.Longitude, False) for p in f["postes"].itertuples()]
    noms_lignes_postes = {x for l in f["lignes"]["name"] for x in extremites(l)}
    postes += [(nom, c["latitude"], c["longitude"], True) for nom, c in complements.items()
               if not nom.startswith("_") and nom in noms_lignes_postes and "alias_de" not in c]
    id_poste = {}
    for nom, lat, lon, estimee in postes:
        id_poste[nom] = conn.execute(text("""
            INSERT INTO postes (code, nom, tension_kv, position, position_estimee)
            VALUES (:n, :n, :kv, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326), :e) RETURNING id"""),
            {"n": nom, "kv": TENSION_KV, "lon": float(lon), "lat": float(lat), "e": estimee}).scalar()

    # ---- alias : un nom de poste qui désigne un poste déjà connu (ex. LORETO -> Poste10)
    for nom, c in complements.items():
        if not nom.startswith("_") and "alias_de" in c:
            id_poste[nom] = id_poste[c["alias_de"]]

    # ---- lignes : un trait droit entre les deux postes (EDF ne donne pas le tracé réel)
    id_ligne = {}
    for nom in f["lignes"]["name"]:
        depart, arrivee = extremites(nom)
        id_ligne[nom] = conn.execute(text("""
            INSERT INTO lignes (code, nom, poste_depart_id, poste_arrivee_id, tension_kv, type_pose, trace)
            SELECT :n, :n, d.id, a.id, :kv, 'aerien', ST_MakeLine(d.position, a.position)
            FROM postes d, postes a WHERE d.id = :d AND a.id = :a RETURNING id"""),
            {"n": nom, "kv": TENSION_KV, "d": id_poste[depart], "a": id_poste[arrivee]}).scalar()

    # ---- états : historique 2025 et prévisionnel 2027, tous deux en périodes
    nb = {}
    for feuille, source, motif in [("lignes_dispo_histo", "historique", "Consignation (historique EDF)"),
                                   ("lignes_dispo_prev", "prevision", "Travaux programmés (prévisionnel EDF)")]:
        periodes = [p for p in periodes_indisponibles(f[feuille]) if p[0] in id_ligne]
        import_id = conn.execute(text("""INSERT INTO imports (fichier, source, nb_lignes, nb_erreurs, rapport)
                                         VALUES (:f, :s, :n, 0, :r) RETURNING id"""),
                                 {"f": fichier, "s": source, "n": len(periodes), "r": f"feuille {feuille}"}).scalar()
        conn.execute(text("""INSERT INTO etats_lignes (ligne_id, etat, debut, fin, source, motif, import_id)
                             VALUES (:l, 'travaux', :d, :f, :s, :m, :i)"""),
                     [{"l": id_ligne[l], "d": d.to_pydatetime(), "f": fin.to_pydatetime(), "s": source, "m": motif, "i": import_id}
                      for l, d, fin in periodes])
        nb[source] = len(periodes)

    # ---- transits : format large -> 3 colonnes, puis COPY (bien plus rapide que des INSERT)
    long = (f["lignes_puissance_histo"].melt(id_vars="timestamp", var_name="ligne", value_name="mw")
            .query("ligne in @id_ligne"))
    long["ligne_id"] = long["ligne"].map(id_ligne)
    tampon = io.StringIO()
    long[["ligne_id", "timestamp", "mw"]].to_csv(tampon, index=False, header=False)
    tampon.seek(0)
    conn.connection.cursor().copy_expert("COPY transits (ligne_id, instant, mw) FROM STDIN WITH CSV", tampon)

    # ---- contraintes texte
    contraintes = f["contraintes_texte"].query("line in @id_ligne")
    conn.execute(text("INSERT INTO contraintes (ligne_id, numero, texte) VALUES (:l, :n, :t)"),
                 [{"l": id_ligne[c.line], "n": int(c["constraint number"]), "t": c.texte}
                  for _, c in contraintes.iterrows()])

    # ---- consommations et capacités de reprise
    conso, reprises = lire_antenne(f["contrainte_postes_antenne"])
    conso, reprises = conso[conso.poste.isin(id_poste)], reprises[reprises.poste.isin(id_poste)]
    conn.execute(text("INSERT INTO consommations (poste_id, semaine, mw) VALUES (:p, :s, :m)"),
                 [{"p": id_poste[c.poste], "s": c.semaine, "m": float(c.mw)} for c in conso.itertuples()])
    conn.execute(text("INSERT INTO reprises (poste_id, limite_hiver, limite_ete) VALUES (:p, :h, :e)"),
                 [{"p": id_poste[r.poste], "h": float(r.limite_hiver), "e": float(r.limite_ete)} for r in reprises.itertuples()])

    return {"postes": len(set(id_poste.values())), "lignes": len(id_ligne), "consignations_2025": nb["historique"],
            "chantiers_2027": nb["prevision"], "transits": len(long), "contraintes": len(contraintes),
            "postes_avec_consommation": reprises.poste.nunique()}


def main(chemin: str):
    print(f"Lecture de {chemin} ...")
    f = pd.read_excel(chemin, sheet_name=None)                           # toutes les feuilles d'un coup
    f["contrainte_postes_antenne"] = pd.read_excel(chemin, "contrainte_postes_antenne", header=None)
    complements = json.loads(COMPLEMENTS.read_text(encoding="utf-8"))

    for r in verifier(f, complements):
        print("  -", r)
    with get_engine().begin() as conn:                                    # une seule transaction
        bilan = charger(conn, f, complements, Path(chemin).name)
    print("Import terminé :")
    for cle, valeur in bilan.items():
        print(f"  {cle:26} {valeur}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(RACINE / "data" / "reseau_et_contraintes_reference.xlsx"))
