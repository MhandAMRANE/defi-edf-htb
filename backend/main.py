"""API du réseau HTB : le "guichet" entre la base de données et la carte React.

Lancer :  uvicorn backend.main:app --reload
Puis ouvrir http://localhost:8000/docs pour tester chaque endpoint.
"""
import json
from datetime import datetime

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from sqlalchemy import text

from backend import analyse
from commun.db import get_engine

app = FastAPI(title="API réseau HTB Corse",
              description="État du réseau très haute tension à une date donnée, passé et futur.")

# Autorise le site React (qui tourne sur un autre port) à appeler l'API.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

engine = get_engine()


def lire(sql: str, params: dict | None = None) -> list[dict]:
    """Exécute une requête SQL et renvoie une liste de dictionnaires (= du JSON)."""
    with engine.connect() as conn:
        return [dict(r._mapping) for r in conn.execute(text(sql), params or {})]


@app.get("/", include_in_schema=False)
def accueil():
    """L'adresse racine renvoie vers la documentation."""
    return RedirectResponse("/docs")


@app.get("/reseau", tags=["Carte"])
def reseau():
    """Les postes et les lignes, avec leur position, au format GeoJSON (lu directement par Leaflet)."""
    postes = lire("""SELECT id, code, nom, tension_kv, ST_AsGeoJSON(position) AS geom FROM postes ORDER BY id""")
    lignes = lire("""SELECT id, code, nom, tension_kv, type_pose, poste_depart_id, poste_arrivee_id,
                            ST_AsGeoJSON(trace) AS geom FROM lignes ORDER BY id""")
    en_geojson = lambda rows, type_: [
        {"type": "Feature", "geometry": json.loads(r.pop("geom")), "properties": {**r, "objet": type_}}
        for r in rows]
    return {"type": "FeatureCollection", "features": en_geojson(postes, "poste") + en_geojson(lignes, "ligne")}


@app.get("/etat", tags=["Voyage dans le temps"])
def etat(instant: datetime):
    """L'état de chaque ligne à un instant donné (passé ou futur).
    Exemple : /etat?instant=2026-12-19T10:00"""
    lignes = lire("SELECT * FROM etat_reseau(:t)", {"t": instant})
    coupees = [l for l in lignes if l["etat"] != "en_service"]
    return {
        "instant": instant,
        "periode": "passé" if instant <= datetime.now() else "futur",
        "nb_lignes": len(lignes),
        "nb_lignes_coupees": len(coupees),
        "lignes": lignes,
    }


@app.get("/comparaison", tags=["Voyage dans le temps"])
def comparaison(t1: datetime, t2: datetime):
    """Les lignes dont l'état change entre deux instants.
    Exemple : /comparaison?t1=2026-12-09T10:00&t2=2026-12-19T10:00"""
    sql = """
        SELECT a.ligne_id, a.nom, a.etat AS etat_t1, b.etat AS etat_t2, b.motif AS motif_t2
        FROM etat_reseau(:t1) a
        JOIN etat_reseau(:t2) b USING (ligne_id)
        WHERE a.etat <> b.etat
        ORDER BY a.ligne_id"""
    changements = lire(sql, {"t1": t1, "t2": t2})
    return {"t1": t1, "t2": t2, "nb_changements": len(changements), "changements": changements}


@app.get("/lignes/{ligne_id}/historique", tags=["Fiche d'une ligne"])
def historique_ligne(ligne_id: int):
    """Toutes les pannes et tous les travaux d'une ligne, du plus récent au plus ancien."""
    ligne = lire("SELECT id, nom, tension_kv FROM lignes WHERE id = :id", {"id": ligne_id})
    if not ligne:
        raise HTTPException(404, f"Ligne {ligne_id} introuvable")
    periodes = lire("""SELECT etat, debut, fin, source, motif FROM etats_lignes
                       WHERE ligne_id = :id ORDER BY debut DESC""", {"id": ligne_id})
    return {**ligne[0], "nb_evenements": len(periodes), "evenements": periodes}


@app.get("/evenements", tags=["Voyage dans le temps"])
def evenements(debut: datetime, fin: datetime):
    """Toutes les pannes et travaux qui touchent une période (pour la frise et la lecture animée).
    Exemple : /evenements?debut=2026-12-01T00:00&fin=2027-01-31T00:00"""
    return lire("""SELECT e.id, e.ligne_id, l.nom, e.etat, e.debut, e.fin, e.source, e.motif
                   FROM etats_lignes e JOIN lignes l ON l.id = e.ligne_id
                   WHERE e.debut < :fin AND (e.fin IS NULL OR e.fin > :debut)
                   ORDER BY e.debut""", {"debut": debut, "fin": fin})


@app.get("/analyse", tags=["Solidité du réseau"])
def analyse_instant(instant: datetime):
    """Postes isolés, lignes critiques et score de robustesse (0 à 100) à un instant donné.
    Exemple : /analyse?instant=2026-12-19T10:00"""
    with engine.connect() as conn:
        return analyse.analyser(conn, instant)


@app.get("/robustesse", tags=["Solidité du réseau"])
def robustesse_periode(debut: datetime, fin: datetime):
    """Le score de robustesse sur une période (courbe) et la liste des moments fragiles (alertes).
    Exemple : /robustesse?debut=2026-12-09T00:00&fin=2027-01-31T00:00"""
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        return analyse.robustesse(conn, debut, fin)
