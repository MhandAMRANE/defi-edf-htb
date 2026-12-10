"""API du réseau HTB : le « guichet » entre la base de données et le site.

Lancer :  uvicorn backend.main:app --reload
Puis ouvrir http://localhost:8000/docs pour tester chaque adresse.

Un seul moteur de calcul (backend/moteur.py) sert toutes les adresses : écran principal, planning et rapports
donnent donc toujours le même diagnostic.
"""

import io
import json
import os
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated

import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response, StreamingResponse
from pydantic import AfterValidator, BaseModel, Field, model_validator
from sqlalchemy import text

from backend import annotations, rapport, situation, stats, travaux
from backend.modele import CONSIGNABLES
from commun.db import get_engine


def heure_locale(t: datetime):
    if t.tzinfo is not None:
        raise ValueError("Utiliser une heure locale Europe/Paris sans décalage UTC")
    return t


Instant = Annotated[datetime, AfterValidator(heure_locale)]

app = FastAPI(
    title="API réseau HTB Corse",
    description="État du réseau très haute tension à une date donnée, passé et futur, risques N-1 et secours.",
)

# Autorise le site React (qui tourne sur un autre port en développement) à appeler l'API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)

engine = get_engine()
DIST = Path(__file__).resolve().parent.parent / "frontend/dist"   # le site construit (npm run build)


def lire(sql: str, params: dict | None = None) -> list[dict]:
    """Exécute une requête SQL et renvoie une liste de dictionnaires (= du JSON)."""
    with engine.connect() as conn:
        return [dict(r._mapping) for r in conn.execute(text(sql), params or {})]


# =============================================================== application
@app.get("/", include_in_schema=False)
def accueil():
    """La racine renvoie vers le site s'il est construit, sinon vers la documentation."""
    return RedirectResponse("/app/" if (DIST / "index.html").exists() else "/docs")


@app.get("/sante", tags=["Application"])
def sante():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"statut": "ok"}


@app.get("/periode", tags=["Application"])
def periode():
    """Les dates couvertes par les données : l'historique (passé) et le prévisionnel (futur)."""
    lignes = lire("SELECT source, min(debut) AS debut, max(fin) AS fin FROM couvertures GROUP BY source")
    return {
        **{l["source"]: {"debut": l["debut"], "fin": l["fin"]} for l in lignes},
        "debut": min((l["debut"] for l in lignes), default=None),
        "fin": max((l["fin"] for l in lignes), default=None),
    }


@app.get("/parametres", tags=["Application"])
def parametres():
    """Les hypothèses de modélisation en vigueur (config/parametres.json ou HTB_CONFIG)."""
    with engine.connect() as conn:
        return situation.topologie(conn).params


# =============================================================== situation du réseau (écran principal)
# Une situation = l'état connu à une date (historique ou prévisionnel)
#               + des consignations fictives (fictifs) + des pertes simulées (pertes).
# fictifs et pertes : identifiants d'ouvrages séparés par des virgules, ex. "L:Poste10-Poste24,JDB:Poste20:1".
def _simulation(conn, fictifs: str | None, pertes: str | None) -> tuple[list[str], list[str]]:
    try:
        topo = situation.topologie(conn)
        return situation.lire_ids(topo, fictifs), situation.lire_ids(topo, pertes)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/situation", tags=["Situation du réseau"])
def situation_reseau(instant: Instant, fictifs: str | None = None, pertes: str | None = None):
    """Tout ce qu'il faut pour afficher le réseau à un instant : état de chaque ligne et de chaque poste,
    ouvrages indisponibles (avec leurs contraintes), annotations, risques N-1, secours, indicateurs et résumé.
    Exemple : /situation?instant=2027-05-10T10:00&fictifs=L:Poste10-Poste24"""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        return situation.situation(conn, instant, f, p)


@app.get("/detail/poste", tags=["Situation du réseau"])
def detail_poste(nom: str, instant: Instant, fictifs: str | None = None, pertes: str | None = None):
    """Le détail d'un poste : schéma interne (jeux de barres, disjoncteurs, transformateurs), chemins
    d'alimentation, consommation de l'année et limites de reprise, menaces, annotations."""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        try:
            return situation.detail_poste(conn, nom, instant, f, p)
        except KeyError:
            raise HTTPException(404, f"Poste {nom} introuvable")


@app.get("/detail/ligne", tags=["Situation du réseau"])
def detail_ligne(nom: str, instant: Instant, fictifs: str | None = None, pertes: str | None = None):
    """Le détail d'une ligne : état, transit (historique), contraintes, annotations, consignations précédente /
    en cours / suivante, et les postes qui seraient coupés si elle tombait."""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        try:
            return situation.detail_ligne(conn, nom, instant, f, p)
        except KeyError:
            raise HTTPException(404, f"Ligne {nom} introuvable")


@app.get("/frise", tags=["Situation du réseau"])
def frise(debut: Instant, fin: Instant, fictifs: str | None = None, pertes: str | None = None):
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


@app.get("/lignes/{ligne_id}/disponibilite", tags=["Situation du réseau"])
def disponibilite(ligne_id: int, debut: Instant | None = None, fin: Instant | None = None):
    """Disponibilité de la ligne (% du temps en service), au total et par mois. Par défaut : l'année historique."""
    if not (debut and fin):
        h = lire("SELECT min(debut) AS d, max(fin) AS f FROM couvertures WHERE source = 'historique'")[0]
        fin = fin or h["f"] or datetime.now()
        debut = debut or h["d"] or fin - timedelta(days=365)
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        return stats.disponibilite_ligne(conn, ligne_id, debut, fin)


# =============================================================== annotations des utilisateurs
class NouvelleAnnotation(BaseModel):
    ouvrage: str = Field(pattern=r"^(L|P):.+", max_length=120, description='"L:<ligne>" ou "P:<poste>"')
    texte: str = Field(min_length=1, max_length=1000)
    auteur: str = Field(min_length=1, max_length=100)
    degrade: bool = False
    debut: Instant | None = None
    fin: Instant | None = None

    @model_validator(mode="after")
    def coherente(self):
        if self.debut and self.fin and self.fin <= self.debut:
            raise ValueError("La fin doit être après le début")
        if self.degrade and not self.ouvrage.startswith("L:"):
            raise ValueError("Seule une ligne peut être déclarée dégradée")
        return self


@app.get("/annotations", tags=["Annotations"])
def lister_annotations(ouvrage: str | None = None, instant: Instant | None = None):
    """Les annotations (d'un ouvrage si précisé). Avec un instant, chacune indique si elle s'applique (« active »)."""
    with engine.connect() as conn:
        return annotations.lister(conn, ouvrage, instant)


@app.post("/annotations", tags=["Annotations"], status_code=201)
def creer_annotation(a: NouvelleAnnotation):
    """Ajoute une note sur une ligne ou un poste ; « degrade » marque une ligne comme dégradée."""
    with engine.begin() as conn:
        topo = situation.topologie(conn)
        nom = a.ouvrage[2:]
        connu = nom in topo.lignes if a.ouvrage.startswith("L:") else nom in topo.postes
        if not connu:
            raise HTTPException(404, f"Ouvrage inconnu : {a.ouvrage}")
        return annotations.creer(conn, a.ouvrage, a.texte, a.auteur, a.degrade, a.debut, a.fin)


@app.delete("/annotations/{annotation_id}", tags=["Annotations"], status_code=204)
def supprimer_annotation(annotation_id: int):
    with engine.begin() as conn:
        if not annotations.supprimer(conn, annotation_id):
            raise HTTPException(404, "Annotation introuvable")


# =============================================================== planning des travaux
TAILLE_MAX = 20 * 1024 * 1024


async def _contenu(fichier: UploadFile) -> bytes:
    contenu = await fichier.read(TAILLE_MAX + 1)
    if len(contenu) > TAILLE_MAX:
        raise HTTPException(413, "Fichier limité à 20 Mo")
    return contenu


@app.post("/travaux/apercu", tags=["Planning des travaux"])
async def apercu_travaux(fichier: UploadFile = File(...)):
    """Lit et vérifie un fichier de travaux (CSV ou Excel) SANS rien enregistrer.
    Colonnes attendues : ligne, debut, fin (et type/motif, facultatif)."""
    contenu = await _contenu(fichier)
    try:
        with engine.connect() as conn:
            return travaux.apercu(conn, contenu, fichier.filename)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/travaux/importer", tags=["Planning des travaux"])
async def importer_travaux(fichier: UploadFile = File(...), remplacer_planning: bool = False):
    """Enregistre les chantiers valides du fichier. remplacer_planning=true efface d'abord les travaux futurs."""
    contenu = await _contenu(fichier)
    try:
        with engine.begin() as conn:  # tout ou rien
            resultat = travaux.importer(conn, contenu, fichier.filename, remplacer_planning)
        situation.invalider()
        return resultat
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/imports", tags=["Planning des travaux"])
def journal_imports():
    """Le journal de tous les fichiers importés."""
    return lire("SELECT * FROM imports ORDER BY importe_le DESC")


@app.get("/travaux/conflits", tags=["Planning des travaux"])
def conflits_travaux(debut: Instant, fin: Instant):
    """Les moments où des chantiers prévus fragilisent le réseau, avec les chantiers en cause."""
    with engine.connect() as conn:
        return travaux.conflits(conn, debut, fin)


class Chantier(BaseModel):
    ligne_id: int
    debut: Instant
    fin: Instant


@app.post("/travaux/simuler", tags=["Planning des travaux"])
def simuler_chantier(c: Chantier):
    """« Et si on faisait ce chantier à ces dates ? » : robustesse du réseau sans et avec le chantier."""
    if c.fin <= c.debut:
        raise HTTPException(400, "La fin doit être après le début")
    if not lire("SELECT id FROM lignes WHERE id=:id", {"id": c.ligne_id}):
        raise HTTPException(404, "Ligne introuvable")
    with engine.connect() as conn:
        return travaux.simuler(conn, c.ligne_id, c.debut, c.fin)


@app.get("/travaux/meilleures-dates", tags=["Planning des travaux"])
def meilleures_dates(ligne_id: int, duree_heures: Annotated[int, Field(ge=1, le=720)], debut: Instant, fin: Instant):
    """Les créneaux les plus sûrs pour un chantier sur cette ligne (départ chaque jour à 7 h)."""
    if fin <= debut or (fin - debut).days > 180:
        raise HTTPException(400, "Fenêtre attendue : 1 à 180 jours")
    if not lire("SELECT id FROM lignes WHERE id=:id", {"id": ligne_id}):
        raise HTTPException(404, "Ligne introuvable")
    with engine.connect() as conn:
        return travaux.meilleures_dates(conn, ligne_id, duree_heures, debut, fin)


# =============================================================== rapports et exports
@app.get("/rapport", tags=["Export"])
def rapport_situation(instant: Instant, fictifs: str | None = None, pertes: str | None = None, format: str = "html"):
    """Rapport complet d'une situation : carte, état, alertes et leur description, contraintes, annotations.
    format = html (imprimable en PDF depuis le navigateur) ou docx (Word)."""
    if format not in ("html", "docx"):
        raise HTTPException(400, "format doit valoir html ou docx")
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        situ = situation.situation(conn, instant, f, p)
    if format == "html":
        return HTMLResponse(rapport.en_html(situ))
    return Response(rapport.en_word(situ),
                    media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    headers={"Content-Disposition": f'attachment; filename="rapport_reseau_{instant:%Y%m%d_%H%M}.docx"'})


@app.get("/export/carte", tags=["Export"])
def export_carte(instant: Instant, fictifs: str | None = None, pertes: str | None = None, format: str = "svg"):
    """La carte du réseau dans l'état de la situation, en image vectorielle (svg) ou matricielle (png)."""
    if format not in ("svg", "png"):
        raise HTTPException(400, "format doit valoir svg ou png")
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        situ = situation.situation(conn, instant, f, p)
    return Response(rapport.carte(situ, format), media_type="image/svg+xml" if format == "svg" else "image/png",
                    headers={"Content-Disposition": f'attachment; filename="carte_reseau_{instant:%Y%m%d_%H%M}.{format}"'})


@app.get("/export/etat", tags=["Export"])
def export_etat(instant: Instant, fictifs: str | None = None, pertes: str | None = None):
    """L'état de chaque ligne dans la situation, en CSV (ouvrable dans Excel)."""
    with engine.connect() as conn:
        f, p = _simulation(conn, fictifs, pertes)
        situ = situation.situation(conn, instant, f, p)
    df = pd.DataFrame([{
        "ligne": l["nom"], "depart": l["depart"], "arrivee": l["arrivee"], "etat": l["etat"],
        "transit_mw": l["transit_mw"], "critique_n1": l["critique"], "postes_menaces": " ".join(l["postes_menaces"]),
        "annotations": " | ".join(a["texte"] for a in l["annotations"]),
    } for l in situ["lignes"]])
    tampon = io.StringIO()
    df.to_csv(tampon, index=False, sep=";")
    return StreamingResponse(iter([tampon.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="etat_reseau_{instant:%Y%m%d_%H%M}.csv"'})


@app.get("/reseau", tags=["Export"])
def reseau():
    """Les postes et les lignes au format GeoJSON (ouvrable dans un SIG, ex. QGIS)."""
    postes = lire("SELECT id, nom, tension_kv, ST_AsGeoJSON(position) AS geom FROM postes ORDER BY id")
    lignes = lire("SELECT id, nom, tension_kv, ST_AsGeoJSON(trace) AS geom FROM lignes ORDER BY id")
    entites = lambda rows, objet: [{"type": "Feature", "geometry": json.loads(r.pop("geom")),
                                    "properties": {**r, "objet": objet}} for r in rows]
    return {"type": "FeatureCollection", "features": entites(postes, "poste") + entites(lignes, "ligne")}


# =============================================================== le site construit
# En production (Docker, serveur Linux), l'API sert aussi le site : une seule adresse suffit.
@app.get("/app/{chemin:path}", include_in_schema=False)
def interface(chemin: str):
    cible = (DIST / chemin).resolve()
    if not cible.is_relative_to(DIST.resolve()):
        raise HTTPException(404, "Ressource introuvable")
    if cible.is_file():
        return FileResponse(cible)
    if "." not in chemin and (DIST / "index.html").exists():
        return FileResponse(DIST / "index.html")
    raise HTTPException(404, "Interface non construite ou ressource introuvable")
