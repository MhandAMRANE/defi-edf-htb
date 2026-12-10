"""Charge le jeu fictif ; refuse une base non vide sans --remplacer."""

import argparse
import json
from pathlib import Path
from sqlalchemy import text
from commun.db import get_engine
from scripts.init_db import initialiser


def charger_demo(conn, remplacer=False):
    initialiser(conn)
    if conn.execute(text("SELECT count(*) FROM postes")).scalar():
        if not remplacer:
            raise ValueError(
                "Base non vide : --remplacer requis pour charger la démonstration"
            )
        conn.execute(
            text(
                "TRUNCATE annotations,evenements_previsionnels,couvertures,etats_lignes,imports,transits,contraintes,consommations,reprises,lignes,postes RESTART IDENTITY CASCADE"
            )
        )
    d = json.loads(
        (Path(__file__).resolve().parent.parent / "demo/reseau.json").read_text()
    )
    ids = {}
    for p in d["postes"]:
        ids[p["nom"]] = conn.execute(
            text(
                "INSERT INTO postes(code,nom,tension_kv,position) VALUES (:nom,:nom,90,ST_SetSRID(ST_MakePoint(:longitude,:latitude),4326)) RETURNING id"
            ),
            p,
        ).scalar()
    for l in d["lignes"]:
        lid = conn.execute(
            text("""INSERT INTO lignes(code,nom,poste_depart_id,poste_arrivee_id,tension_kv,type_pose,trace)
         SELECT :nom,:nom,d.id,a.id,90,'aerien',ST_MakeLine(d.position,a.position) FROM postes d,postes a
         WHERE d.id=:d AND a.id=:a RETURNING id"""),
            {**l, "d": ids[l["depart"]], "a": ids[l["arrivee"]]},
        ).scalar()
        conn.execute(
            text("INSERT INTO contraintes(ligne_id,numero,texte) VALUES (:l,1,:t)"),
            {
                "l": lid,
                "t": f"Contrainte fictive de {l['nom']} : vérifier le chemin alternatif et les secours.",
            },
        )
    conn.execute(
        text(
            "INSERT INTO couvertures(source,debut,fin) VALUES ('historique','2025-01-01','2026-01-01'),('prevision','2027-01-01','2028-01-01')"
        )
    )
    conn.execute(
        text("""INSERT INTO etats_lignes(ligne_id,etat,debut,fin,source,motif) VALUES
      (1,'travaux','2027-01-04 08:00','2027-01-04 18:00','prevision','Travaux fictifs circuit A'),
      (6,'panne','2025-01-04 08:00','2025-01-04 12:00','historique','Incident fictif')""")
    )
    conn.execute(
        text(
            "INSERT INTO evenements_previsionnels(ligne_id,debut,fin,duree_heures) VALUES (1,'2027-01-04 08:00','2027-01-04 18:00',10)"
        )
    )
    conn.execute(
        text("""INSERT INTO transits SELECT l.id,t,12+l.id FROM lignes l,
        generate_series(timestamp '2025-01-01',timestamp '2025-01-07 23:00',interval '1 hour') t""")
    )
    conn.execute(
        text(
            "INSERT INTO consommations SELECT p.id,s,20 FROM postes p,generate_series(1,53) s"
        )
    )
    conn.execute(text("INSERT INTO reprises SELECT id,15,10 FROM postes"))
    conn.execute(
        text("""INSERT INTO annotations(ouvrage,texte,degrade,debut,fin,auteur) VALUES
      ('L:Poste03-Poste04','Annotation fictive : capacité réduite, à surveiller',TRUE,'2027-01-01','2027-02-01','Démonstration')""")
    )
    return {"postes": len(ids), "lignes": len(d["lignes"])}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--remplacer", action="store_true")
    args = p.parse_args()
    with get_engine().begin() as conn:
        print(charger_demo(conn, args.remplacer))
    print("Jeu fictif prêt. Lancer l’API avec HTB_CONFIG=config/demo.json.")
