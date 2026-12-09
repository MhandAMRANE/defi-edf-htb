"""Crée un réseau HTB SCHÉMATIQUE de démonstration, avec des pannes et des travaux fictifs.

Pourquoi ? Le tracé réel des lignes HTB n'est plus publié en open data (sécurité).
En attendant les données d'EDF, on construit un réseau plausible pour développer et tester :
  - les postes sont placés sur des villes corses (positions approximatives) ;
  - les lignes sont des traits droits entre deux postes (comme un plan de métro) ;
  - les états (pannes passées, travaux prévus) sont inventés.
Les noms, liaisons et dates sont FICTIFS : ils seront remplacés par ceux d'EDF.

    python -m ingestion.creer_reseau_demo
"""
import random
from datetime import datetime, timedelta

from sqlalchemy import text

from commun.db import get_engine

# ----------------------------------------------------------------------------- postes
# nom, latitude, longitude, tension (kV)
POSTES = [
    ("Bastia", 42.70, 9.45, 150), ("Moriani", 42.37, 9.53, 90), ("Aléria", 42.10, 9.51, 90),
    ("Ghisonaccia", 42.01, 9.41, 90), ("Porto-Vecchio", 41.59, 9.28, 90), ("Bonifacio", 41.39, 9.16, 90),
    ("Sartène", 41.62, 8.97, 90), ("Propriano", 41.68, 8.90, 90), ("Ajaccio", 41.93, 8.74, 150),
    ("Sagone", 42.11, 8.70, 90), ("Calvi", 42.57, 8.76, 90), ("L'Île-Rousse", 42.64, 8.94, 90),
    ("Ponte-Leccia", 42.46, 9.20, 150), ("Corte", 42.31, 9.15, 150),
]

# ----------------------------------------------------------------------------- lignes
# poste de départ, poste d'arrivée, tension (kV)
# Une boucle autour de l'île + un axe central Bastia - Corte - Ajaccio.
LIGNES = [
    ("Bastia", "Moriani", 90), ("Moriani", "Aléria", 90), ("Aléria", "Ghisonaccia", 90),
    ("Ghisonaccia", "Porto-Vecchio", 90), ("Porto-Vecchio", "Bonifacio", 90), ("Bonifacio", "Sartène", 90),
    ("Sartène", "Propriano", 90), ("Propriano", "Ajaccio", 90), ("Ajaccio", "Sagone", 90),
    ("Sagone", "Calvi", 90), ("Calvi", "L'Île-Rousse", 90), ("L'Île-Rousse", "Ponte-Leccia", 90),
    ("Bastia", "Ponte-Leccia", 150), ("Ponte-Leccia", "Corte", 150), ("Corte", "Ajaccio", 150),
    ("Corte", "Aléria", 90), ("Porto-Vecchio", "Sartène", 90),
]

MOTIFS_PANNE = ["Foudre", "Vent fort", "Végétation", "Défaut matériel", "Incendie à proximité"]
MOTIFS_TRAVAUX = ["Remplacement d'isolateurs", "Peinture des pylônes", "Élagage",
                  "Remplacement de câble", "Maintenance du poste", "Contrôle par drone"]


def creer_reseau(conn):
    """Insère les postes et les lignes, et renvoie {nom de poste: id}."""
    ids = {}
    for nom, lat, lon, kv in POSTES:
        ids[nom] = conn.execute(text("""
            INSERT INTO postes (code, nom, tension_kv, position)
            VALUES (:code, :nom, :kv, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326))
            RETURNING id"""),
            {"code": "P-" + nom[:3].upper(), "nom": nom, "kv": kv, "lon": lon, "lat": lat}).scalar()

    for depart, arrivee, kv in LIGNES:
        # le tracé = un trait droit entre la position des deux postes
        conn.execute(text("""
            INSERT INTO lignes (code, nom, poste_depart_id, poste_arrivee_id, tension_kv, type_pose, trace)
            SELECT :code, :nom, d.id, a.id, :kv, 'aerien', ST_MakeLine(d.position, a.position)
            FROM postes d, postes a WHERE d.id = :d AND a.id = :a"""),
            {"code": f"L-{depart[:3].upper()}-{arrivee[:3].upper()}", "nom": f"{depart} – {arrivee}",
             "kv": kv, "d": ids[depart], "a": ids[arrivee]})
    return ids


def libre(occupe, ligne_id, debut, fin):
    """Vrai si la ligne n'a aucune autre période qui chevauche [debut, fin]."""
    return all(fin <= d or debut >= f for d, f in occupe.get(ligne_id, []))


def creer_etats(conn, maintenant):
    """Invente des pannes et travaux passés (historique) et des travaux futurs (prévision)."""
    rng = random.Random(42)  # même graine = mêmes données pour toute l'équipe
    lignes = conn.execute(text("SELECT id, nom FROM lignes ORDER BY id")).all()
    ids = [l.id for l in lignes]
    par_nom = {l.nom: l.id for l in lignes}
    occupe, periodes = {}, []

    def ajouter(ligne_id, etat, debut, fin, source, motif):
        if libre(occupe, ligne_id, debut, fin):
            occupe.setdefault(ligne_id, []).append((debut, fin))
            periodes.append((ligne_id, etat, debut, fin, source, motif))

    # --- le passé : 12 mois de pannes (courtes) et de travaux (plusieurs jours)
    for _ in range(45):
        debut = maintenant - timedelta(days=rng.uniform(1, 365))
        ajouter(rng.choice(ids), "panne", debut, debut + timedelta(hours=rng.uniform(0.5, 10)),
                "historique", rng.choice(MOTIFS_PANNE))
    for _ in range(25):
        jour = (maintenant - timedelta(days=rng.randint(2, 365))).replace(hour=7, minute=0, second=0, microsecond=0)
        ajouter(rng.choice(ids), "travaux", jour, jour + timedelta(days=rng.randint(0, 3), hours=11),
                "historique", rng.choice(MOTIFS_TRAVAUX))

    # --- le futur : 4 mois de travaux prévus
    for _ in range(20):
        jour = (maintenant + timedelta(days=rng.randint(1, 120))).replace(hour=7, minute=0, second=0, microsecond=0)
        ajouter(rng.choice(ids), "travaux", jour, jour + timedelta(days=rng.randint(0, 4), hours=11),
                "prevision", rng.choice(MOTIFS_TRAVAUX))

    # --- un scénario de démonstration : dans 10 jours, deux chantiers en même temps
    #     autour de Bonifacio -> le poste se retrouve isolé (à détecter par l'analyse du réseau)
    jour = (maintenant + timedelta(days=10)).replace(hour=7, minute=0, second=0, microsecond=0)
    for nom in ("Porto-Vecchio – Bonifacio", "Bonifacio – Sartène"):
        ajouter(par_nom[nom], "travaux", jour, jour + timedelta(hours=11), "prevision", "Scénario de démonstration")

    # --- on enregistre un "import" par source, puis les périodes
    for source in ("historique", "prevision"):
        lot = [p for p in periodes if p[4] == source]
        import_id = conn.execute(text("""
            INSERT INTO imports (fichier, source, nb_lignes, nb_erreurs, rapport)
            VALUES ('données de démonstration', :s, :n, 0, 'Données fictives') RETURNING id"""),
            {"s": source, "n": len(lot)}).scalar()
        for ligne_id, etat, debut, fin, src, motif in lot:
            conn.execute(text("""
                INSERT INTO etats_lignes (ligne_id, etat, debut, fin, source, motif, import_id)
                VALUES (:l, :e, :d, :f, :s, :m, :i)"""),
                {"l": ligne_id, "e": etat, "d": debut, "f": fin, "s": src, "m": motif, "i": import_id})
    return len(periodes)


if __name__ == "__main__":
    maintenant = datetime.now().replace(minute=0, second=0, microsecond=0)
    with get_engine().begin() as conn:  # begin() : tout réussit, ou rien n'est enregistré
        # on vide les tables pour pouvoir relancer le script autant de fois qu'on veut
        conn.execute(text("TRUNCATE etats_lignes, imports, lignes, postes RESTART IDENTITY CASCADE"))
        ids = creer_reseau(conn)
        n = creer_etats(conn, maintenant)
    print(f"{len(ids)} postes, {len(LIGNES)} lignes, {n} périodes de pannes et de travaux créés.")
