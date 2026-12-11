"""Vérifie ou charge le jeu synthétique ; remplacement explicite d'une base non vide."""

import argparse
from datetime import datetime, timedelta
import json
import math
from pathlib import Path

from sqlalchemy import text

from commun.db import get_engine
from scripts.init_db import initialiser


FICHIER_DEMO = Path(__file__).resolve().parent.parent / "demo/reseau.json"
HEURE = timedelta(hours=1)


def _instant(valeur):
    t = datetime.fromisoformat(valeur)
    if t.tzinfo is not None or t.minute or t.second or t.microsecond:
        raise ValueError("La démonstration attend des heures civiles entières sans fuseau")
    return t


def _positif(valeur):
    if not isinstance(valeur, (int, float)) or not math.isfinite(valeur) or valeur < 0:
        raise ValueError("Une puissance synthétique doit être finie et positive ou nulle")
    return valeur


def _references_completes(liste, champ, attendus):
    valeurs = [e[champ] for e in liste]
    if len(valeurs) != len(set(valeurs)) or set(valeurs) != attendus:
        raise ValueError(f"Références {champ} incomplètes, inconnues ou dupliquées")


def preparer_demo(chemin=FICHIER_DEMO):
    """Valide le fichier et produit les séries déterministes, sans ouvrir de connexion."""
    d = json.loads(Path(chemin).read_text(encoding="utf-8"))
    postes = {p["nom"] for p in d["postes"]}
    lignes = {l["nom"] for l in d["lignes"]}
    if len(postes) != len(d["postes"]) or len(lignes) != len(d["lignes"]):
        raise ValueError("Identifiant de poste ou de ligne dupliqué")
    for poste in d["postes"]:
        if not -90 <= poste["latitude"] <= 90 or not -180 <= poste["longitude"] <= 180:
            raise ValueError("Coordonnées schématiques invalides")
    for ligne in d["lignes"]:
        if ligne["depart"] not in postes or ligne["arrivee"] not in postes:
            raise ValueError("Ligne sans extrémités connues")
    for cle, champ, references in (
        ("profils_transits", "ligne", lignes),
        ("profils_consommation", "poste", postes),
        ("reprises", "poste", postes),
    ):
        _references_completes(d[cle], champ, references)
    _references_completes(d["couvertures"], "source", {"historique", "prevision"})
    couvertures = [
        {**c, "debut": _instant(c["debut"]), "fin": _instant(c["fin"])}
        for c in d["couvertures"]
    ]
    if any(c["fin"] <= c["debut"] for c in couvertures):
        raise ValueError("Couverture vide ou inversée")
    evenements = [
        {**e, "debut": _instant(e["debut"]), "fin": _instant(e["fin"])}
        for e in d["evenements"]
    ]
    for i, evenement in enumerate(evenements):
        if evenement["ligne"] not in lignes or evenement["etat"] not in {"travaux", "panne", "hors_service"}:
            raise ValueError("Événement lié à une ligne ou à un état inconnu")
        if not any(c["source"] == evenement["source"] and c["debut"] <= evenement["debut"] < evenement["fin"] <= c["fin"] for c in couvertures):
            raise ValueError("Événement hors de sa couverture ou de durée invalide")
        for autre in evenements[:i]:
            if (autre["ligne"], autre["source"]) == (evenement["ligne"], evenement["source"]) and autre["debut"] < evenement["fin"] and evenement["debut"] < autre["fin"]:
                raise ValueError("Événements synthétiques superposés pour une même ligne")
    contraintes = d["contraintes"]
    if len({(c["ligne"], c["numero"]) for c in contraintes}) != len(contraintes):
        raise ValueError("Contrainte synthétique dupliquée")
    prefixe_contrainte = "Contrainte de démonstration"
    ancien_prefixe = "Contrainte fictive"
    if any(c["ligne"] not in lignes or c["numero"] < 1 or not c["texte"].startswith((prefixe_contrainte, ancien_prefixe)) for c in contraintes):
        raise ValueError("Contrainte inconnue ou sans libellé de démonstration")
    contraintes = [{**c, "texte": c["texte"].replace(ancien_prefixe, prefixe_contrainte, 1)}
                   if c["texte"].startswith(ancien_prefixe) else c for c in contraintes]

    consommations = []
    for profil in d["profils_consommation"]:
        base = _positif(profil["base_mw"])
        hiver = _positif(profil["amplitude_hiver_mw"])
        ete = _positif(profil["pointe_ete_mw"])
        if hiver > base:
            raise ValueError("L'amplitude du profil créerait une consommation négative")
        for semaine in range(1, 54):
            phase = math.pi * (semaine - 1) / 52
            mw = base + hiver * math.cos(2 * phase) + ete * math.sin(phase) ** 4
            consommations.append({"poste": profil["poste"], "semaine": semaine, "mw": round(mw, 2)})
    for reprise in d["reprises"]:
        _positif(reprise["limite_hiver"])
        _positif(reprise["limite_ete"])

    historique = next(c for c in couvertures if c["source"] == "historique")
    ancrages = {}
    for ancrage in d.get("ancrages_transits", []):
        instant = _instant(ancrage["instant"])
        if ancrage["ligne"] not in lignes or not historique["debut"] <= instant < historique["fin"]:
            raise ValueError("Ancrage de transit hors du référentiel synthétique")
        cle = (ancrage["ligne"], instant)
        if cle in ancrages:
            raise ValueError("Ancrage de transit dupliqué")
        ancrages[cle] = _positif(ancrage["mw"])
    transits = []
    for profil in d["profils_transits"]:
        base = _positif(profil["base_mw"])
        indispos = [e for e in evenements if e["source"] == "historique" and e["ligne"] == profil["ligne"]]
        t = historique["debut"]
        while t < historique["fin"]:
            annuel = 1 + .16 * math.cos(2 * math.pi * (t.timetuple().tm_yday - 15) / 365)
            journalier = 1 + .12 * math.cos(2 * math.pi * (t.hour - 19) / 24)
            semaine = .92 if t.weekday() >= 5 else 1
            mw = ancrages.get((profil["ligne"], t), round(base * annuel * journalier * semaine, 2))
            if any(e["debut"] <= t < e["fin"] for e in indispos):
                mw = 0
            transits.append({"ligne": profil["ligne"], "instant": t, "mw": mw})
            t += HEURE
    return {**d, "couvertures": couvertures, "evenements": evenements, "contraintes": contraintes,
            "transits": transits, "consommations": consommations}


def bilan_demo(jeu):
    return {cle: len(jeu[cle]) for cle in ("postes", "lignes", "couvertures", "evenements", "contraintes", "transits", "consommations", "reprises")}


def charger_demo(conn, remplacer=False):
    jeu = preparer_demo()
    initialiser(conn)
    if conn.execute(text("SELECT count(*) FROM postes")).scalar() and not remplacer:
        raise ValueError("Base non vide : --remplacer requis pour charger la démonstration")
    if remplacer:
        conn.execute(text("TRUNCATE annotations,evenements_previsionnels,couvertures,etats_lignes,imports,transits,contraintes,consommations,reprises,lignes,postes RESTART IDENTITY CASCADE"))
    ids = {}
    for poste in jeu["postes"]:
        ids[poste["nom"]] = conn.execute(
            text("INSERT INTO postes(code,nom,tension_kv,position) VALUES (:nom,:nom,90,ST_SetSRID(ST_MakePoint(:longitude,:latitude),4326)) RETURNING id"),
            poste,
        ).scalar()
    ids_lignes = {}
    for ligne in jeu["lignes"]:
        ids_lignes[ligne["nom"]] = conn.execute(
            text("""INSERT INTO lignes(code,nom,poste_depart_id,poste_arrivee_id,tension_kv,type_pose,trace)
             SELECT :nom,:nom,d.id,a.id,90,'aerien',ST_MakeLine(d.position,a.position)
             FROM postes d,postes a WHERE d.id=:d AND a.id=:a RETURNING id"""),
            {**ligne, "d": ids[ligne["depart"]], "a": ids[ligne["arrivee"]]},
        ).scalar()
    imports = {}
    for source in ("historique", "prevision"):
        imports[source] = conn.execute(
            text("""INSERT INTO imports(fichier,source,nb_lignes,nb_erreurs,rapport)
             VALUES ('demo/reseau.json',:source,:nombre,0,:rapport) RETURNING id"""),
            {"source": source, "nombre": sum(e["source"] == source for e in jeu["evenements"]), "rapport": "Jeu synthétique reproductible. Voir docs/DONNEES_DEMO.md pour les formules et l'attribution."},
        ).scalar()
    conn.execute(text("INSERT INTO couvertures(source,debut,fin,hypothese) VALUES (:source,:debut,:fin,:hypothese)"), jeu["couvertures"])
    conn.execute(
        text("INSERT INTO etats_lignes(ligne_id,etat,debut,fin,source,motif,import_id) VALUES (:ligne_id,:etat,:debut,:fin,:source,:motif,:import_id)"),
        [{**e, "ligne_id": ids_lignes[e["ligne"]], "import_id": imports[e["source"]]} for e in jeu["evenements"]],
    )
    conn.execute(
        text("INSERT INTO evenements_previsionnels(ligne_id,debut,fin,duree_heures) VALUES (:ligne_id,:debut,:fin,:duree)"),
        [{"ligne_id": ids_lignes[e["ligne"]], "debut": e["debut"], "fin": e["fin"], "duree": (e["fin"] - e["debut"]).total_seconds() / 3600} for e in jeu["evenements"] if e["source"] == "prevision"],
    )
    conn.execute(
        text("INSERT INTO contraintes(ligne_id,numero,texte) VALUES (:ligne_id,:numero,:texte)"),
        [{**c, "ligne_id": ids_lignes[c["ligne"]]} for c in jeu["contraintes"]],
    )
    conn.execute(
        text("INSERT INTO transits(ligne_id,instant,mw) VALUES (:ligne_id,:instant,:mw)"),
        [{**t, "ligne_id": ids_lignes[t["ligne"]]} for t in jeu["transits"]],
    )
    conn.execute(
        text("INSERT INTO consommations(poste_id,semaine,mw) VALUES (:poste_id,:semaine,:mw)"),
        [{**c, "poste_id": ids[c["poste"]]} for c in jeu["consommations"]],
    )
    conn.execute(
        text("INSERT INTO reprises(poste_id,limite_hiver,limite_ete) VALUES (:poste_id,:limite_hiver,:limite_ete)"),
        [{**r, "poste_id": ids[r["poste"]]} for r in jeu["reprises"]],
    )
    return bilan_demo(jeu)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--remplacer", action="store_true")
    mode.add_argument("--verifier-seulement", action="store_true", help="Contrôler et compter les données sans connexion à PostgreSQL")
    args = p.parse_args()
    if args.verifier_seulement:
        print(json.dumps(bilan_demo(preparer_demo()), ensure_ascii=False))
    else:
        with get_engine().begin() as conn:
            print(json.dumps(charger_demo(conn, args.remplacer), ensure_ascii=False))
        print("Jeu synthétique prêt. Lancer l’API avec HTB_CONFIG=config/demo.json.")
