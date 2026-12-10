"""API du réseau HTB : le "guichet" entre la base de données et la carte React.

Lancer :  uvicorn backend.main:app --reload
Puis ouvrir http://localhost:8000/docs pour tester chaque endpoint.
"""
import io
import json
from datetime import datetime, timedelta

import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse, Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import text

from backend import analyse, rapport, situation, stats, travaux
from backend.modele import CONSIGNABLES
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


# =============================================================== situation du réseau (écran principal)
# Une situation = l'état connu à une date (historique ou prévisionnel)
#               + des consignations fictives (fictifs) + des pertes simulées (pertes).
# fictifs et pertes : identifiants d'ouvrages séparés par des virgules, ex. "L:Poste10-Poste24,JDB:Poste20:1".
def _simulation(conn, fictifs: str | None, pertes: str | None) -> tuple[list[str], list[str]]:
    topo = situation.topologie(conn)
    try:
        return situation.lire_ids(topo, fictifs), situation.lire_ids(topo, pertes)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/situation", tags=["Situation du réseau"])
def situation_reseau(instant: datetime, fictifs: str | None = None, pertes: str | None = None):
    """Tout ce qu'il faut pour afficher le réseau à un instant : état de chaque ligne et de chaque poste,
    ouvrages indisponibles (avec leurs contraintes), risques N-1, capacités de secours, indicateurs et résumé.
    Exemple : /situation?instant=2027-05-10T10:00&fictifs=L:Poste10-Poste24"""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        return situation.situation(conn, instant, f, p)


@app.get("/detail/poste", tags=["Situation du réseau"])
def detail_poste(nom: str, instant: datetime, fictifs: str | None = None, pertes: str | None = None):
    """Le détail d'un poste : schéma interne (jeux de barres, disjoncteurs, transformateurs), chemins
    d'alimentation, consommation de l'année et limites de reprise, ouvrages dont la perte le couperait."""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        try:
            return situation.detail_poste(conn, nom, instant, f, p)
        except KeyError:
            raise HTTPException(404, f"Poste {nom} introuvable")


@app.get("/detail/ligne", tags=["Situation du réseau"])
def detail_ligne(nom: str, instant: datetime, fictifs: str | None = None, pertes: str | None = None):
    """Le détail d'une ligne : état, transit (historique), contraintes, consignations précédente / en cours /
    suivante, et les postes qui seraient coupés si elle tombait."""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        try:
            return situation.detail_ligne(conn, nom, instant, f, p)
        except KeyError:
            raise HTTPException(404, f"Ligne {nom} introuvable")


@app.get("/frise", tags=["Situation du réseau"])
def frise(debut: datetime, fin: datetime, fictifs: str | None = None, pertes: str | None = None):
    """Le niveau de risque (vert / orange / rouge) sur une période, par segments : colore la barre du temps."""
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        return situation.frise(conn, debut, fin, f, p)


@app.get("/ouvrages", tags=["Situation du réseau"])
def ouvrages():
    """Tous les ouvrages consignables (lignes, disjoncteurs de ligne et de transformateur, jeux de barres, couplages)."""
    with engine.connect() as conn:
        topo = situation.topologie(conn)
    return [o.__dict__ for o in topo.ouvrages.values() if o.type in CONSIGNABLES]


@app.get("/parametres", tags=["Situation du réseau"])
def parametres():
    """Les hypothèses de modélisation en vigueur (config/parametres.json)."""
    with engine.connect() as conn:
        return situation.topologie(conn).params


# =============================================================== rapports et exports
@app.get("/rapport", tags=["Export"])
def rapport_situation(instant: datetime, fictifs: str | None = None, pertes: str | None = None, format: str = "html"):
    """Rapport complet d'une situation : carte, état, alertes et leur description.
    format = html (imprimable en PDF depuis le navigateur) ou docx (Word)."""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        situ = situation.situation(conn, instant, f, p)
    nom = f"rapport_reseau_{instant:%Y%m%d_%H%M}"
    if format == "docx":
        return Response(rapport.en_word(situ),
                        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        headers={"Content-Disposition": f'attachment; filename="{nom}.docx"'})
    if format == "html":
        return HTMLResponse(rapport.en_html(situ))
    raise HTTPException(400, "format doit valoir html ou docx")


@app.get("/export/carte", tags=["Export"])
def export_carte(instant: datetime, fictifs: str | None = None, pertes: str | None = None, format: str = "svg"):
    """La carte du réseau dans l'état de la situation, en image vectorielle (svg) ou matricielle (png)."""
    if format not in ("svg", "png"):
        raise HTTPException(400, "format doit valoir svg ou png")
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        situ = situation.situation(conn, instant, f, p)
    return Response(rapport.carte(situ, format), media_type="image/svg+xml" if format == "svg" else "image/png",
                    headers={"Content-Disposition": f'attachment; filename="carte_reseau_{instant:%Y%m%d_%H%M}.{format}"'})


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
        SELECT a.ligne_id, a.nom, a.etat AS etat_t1, b.etat AS etat_t2, a.motif AS motif_t1, b.motif AS motif_t2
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



# =============================================================== recherche et navigation
@app.get("/lignes", tags=["Carte"])
def liste_lignes(q: str | None = None):
    """La liste des lignes (avec recherche par nom). Exemple : /lignes?q=corte"""
    filtre = "WHERE l.nom ILIKE :q OR d.nom ILIKE :q OR a.nom ILIKE :q" if q else ""
    return lire(f"""SELECT l.id, l.code, l.nom, l.tension_kv, d.nom AS poste_depart, a.nom AS poste_arrivee
                    FROM lignes l JOIN postes d ON d.id = l.poste_depart_id JOIN postes a ON a.id = l.poste_arrivee_id
                    {filtre} ORDER BY l.nom""", {"q": f"%{q}%"})


@app.get("/evenements/suivant", tags=["Voyage dans le temps"])
def evenement_suivant(instant: datetime, sens: str = "suivant"):
    """Le prochain (ou le précédent) moment où l'état du réseau change. sens = suivant ou precedent."""
    if sens not in ("suivant", "precedent"):
        raise HTTPException(400, "sens doit valoir suivant ou precedent")
    if sens == "suivant":
        sql = """SELECT min(t) AS instant FROM (SELECT debut AS t FROM etats_lignes WHERE debut > :i
                 UNION SELECT fin FROM etats_lignes WHERE fin > :i) x"""
    else:
        sql = """SELECT max(t) AS instant FROM (SELECT debut AS t FROM etats_lignes WHERE debut < :i
                 UNION SELECT fin FROM etats_lignes WHERE fin < :i) x"""
    return lire(sql, {"i": instant})[0]


@app.get("/chemin", tags=["Solidité du réseau"])
def chemin_de_secours(instant: datetime, depart: str, arrivee: str):
    """Par où l'électricité peut-elle passer entre deux postes à cet instant ?
    Exemple : /chemin?instant=2026-12-19T10:00&depart=Bastia&arrivee=Bonifacio"""
    with engine.connect() as conn:
        return analyse.chemin(conn, instant, depart, arrivee)


# =============================================================== statistiques
@app.get("/periode", tags=["Voyage dans le temps"])
def periode():
    """Les dates couvertes par les données : l'historique (passé) et le prévisionnel (futur).
    Le site s'en sert pour régler le curseur du temps. Exemple EDF : historique 2025, prévisionnel 2027."""
    lignes = lire("""SELECT source, min(debut) AS debut, max(fin) AS fin FROM etats_lignes GROUP BY source""")
    par_source = {l["source"]: {"debut": l["debut"], "fin": l["fin"]} for l in lignes}
    return {**par_source,
            "debut": min((l["debut"] for l in lignes), default=None),
            "fin": max((l["fin"] for l in lignes), default=None)}


def periode_par_defaut(debut, fin):
    """Sans dates précisées : toute la période de l'HISTORIQUE (ex. l'année 2025 pour EDF).
    Sans historique : les 12 derniers mois."""
    if debut and fin:
        return debut, fin
    h = lire("SELECT min(debut) AS d, max(fin) AS f FROM etats_lignes WHERE source = 'historique'")[0]
    fin = fin or h["f"] or datetime.now()
    return debut or h["d"] or fin - timedelta(days=365), fin


@app.get("/lignes/{ligne_id}/disponibilite", tags=["Fiche d'une ligne"])
def disponibilite(ligne_id: int, debut: datetime | None = None, fin: datetime | None = None):
    """Disponibilité de la ligne (% du temps en service), au total et par mois (12 derniers mois par défaut)."""
    debut, fin = periode_par_defaut(debut, fin)
    with engine.connect() as conn:
        return stats.disponibilite_ligne(conn, ligne_id, debut, fin)


@app.get("/statistiques", tags=["Statistiques"])
def statistiques(debut: datetime | None = None, fin: datetime | None = None):
    """Disponibilité de chaque ligne, lignes les plus en panne, pannes par mois et par cause, durée des chantiers."""
    debut, fin = periode_par_defaut(debut, fin)
    with engine.connect() as conn:
        return stats.statistiques(conn, debut, fin)


# =============================================================== travaux
@app.post("/travaux/apercu", tags=["Travaux"])
async def apercu_travaux(fichier: UploadFile = File(...)):
    """Lit et vérifie un fichier de travaux (CSV ou Excel) SANS rien enregistrer.
    Colonnes attendues : ligne, debut, fin (et type/motif, facultatif)."""
    contenu = await fichier.read()
    try:
        with engine.connect() as conn:
            return travaux.apercu(conn, contenu, fichier.filename)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/travaux/importer", tags=["Travaux"])
async def importer_travaux(fichier: UploadFile = File(...), remplacer_planning: bool = False):
    """Enregistre les chantiers valides du fichier. remplacer_planning=true efface d'abord les travaux futurs."""
    contenu = await fichier.read()
    try:
        with engine.begin() as conn:      # tout ou rien
            return travaux.importer(conn, contenu, fichier.filename, remplacer_planning)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/imports", tags=["Travaux"])
def journal_imports():
    """Le journal de tous les fichiers importés."""
    return lire("SELECT * FROM imports ORDER BY importe_le DESC")


@app.get("/travaux/conflits", tags=["Travaux"])
def conflits_travaux(debut: datetime, fin: datetime):
    """Les moments où des chantiers prévus fragilisent le réseau, avec les chantiers en cause."""
    with engine.connect() as conn:
        return travaux.conflits(conn, debut, fin)


class Chantier(BaseModel):
    ligne_id: int
    debut: datetime
    fin: datetime


@app.post("/travaux/simuler", tags=["Travaux"])
def simuler_chantier(c: Chantier):
    """« Et si on faisait ce chantier à ces dates ? » : robustesse du réseau sans et avec le chantier."""
    if c.fin <= c.debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        return travaux.simuler(conn, c.ligne_id, c.debut, c.fin)


@app.get("/travaux/meilleures-dates", tags=["Travaux"])
def meilleures_dates(ligne_id: int, duree_heures: int, debut: datetime, fin: datetime):
    """Les créneaux les plus sûrs pour un chantier sur cette ligne (départ chaque jour à 7 h).
    Exemple : /travaux/meilleures-dates?ligne_id=5&duree_heures=11&debut=2026-12-15T00:00&fin=2027-01-31T00:00"""
    with engine.connect() as conn:
        return travaux.meilleures_dates(conn, ligne_id, duree_heures, debut, fin)


# =============================================================== export et résumé
@app.get("/export/etat", tags=["Export"])
def export_etat(instant: datetime):
    """L'état du réseau à un instant, en fichier CSV (ouvrable dans Excel)."""
    df = pd.DataFrame(lire("SELECT * FROM etat_reseau(:t)", {"t": instant}))
    tampon = io.StringIO()
    df.to_csv(tampon, index=False, sep=";")
    nom = f"etat_reseau_{instant:%Y%m%d_%H%M}.csv"
    return StreamingResponse(iter([tampon.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{nom}"'})


@app.get("/resume", tags=["Export"])
def resume(debut: datetime | None = None, jours: int = 7):
    """Un résumé en français des travaux et des points de vigilance de la période à venir."""
    with engine.connect() as conn:
        return travaux.resume_semaine(conn, debut or datetime.now(), jours)
