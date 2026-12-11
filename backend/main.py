"""API du réseau HTB : le "guichet" entre la base de données et la carte React.

Lancer :  uvicorn backend.main:app --reload
Puis ouvrir http://localhost:8000/docs pour tester chaque endpoint.
"""

import io
import os
from pathlib import Path
from urllib.parse import quote
from typing import Annotated, Literal
import json
from datetime import date, datetime, timedelta

import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import (
    RedirectResponse,
    StreamingResponse,
    Response,
    FileResponse,
    HTMLResponse,
)
from pydantic import BaseModel, Field, TypeAdapter, model_validator, AfterValidator
from sqlalchemy import text

from backend import meteo_horaire, meteo, analyse, annotations, causal, constats, grandeurs, secours, stats, travaux, travaux_meteo, situation, visualisation, rapport, rapport_contexte
from backend.modele import CONSIGNABLES
from backend.presentation_requete import DemandePresentation
from commun.configuration import configuration
from commun.db import get_engine


def heure_locale(t: datetime):
    if t.tzinfo is not None:
        raise ValueError("Utiliser une heure locale Europe/Paris sans décalage UTC")
    return t


Instant = Annotated[datetime, AfterValidator(heure_locale)]

app = FastAPI(
    title="API réseau HTB Corse",
    description="État du réseau très haute tension à une date donnée, passé et futur.",
)

# Autorise le site React (qui tourne sur un autre port) à appeler l'API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

engine = get_engine()


def lire(sql: str, params: dict | None = None) -> list[dict]:
    """Exécute une requête SQL et renvoie une liste de dictionnaires (= du JSON)."""
    with engine.connect() as conn:
        return [dict(r._mapping) for r in conn.execute(text(sql), params or {})]


@app.get("/", include_in_schema=False)
def accueil():
    """L'adresse racine renvoie vers la documentation."""
    return RedirectResponse(
        "/app/"
        if (
            Path(__file__).resolve().parent.parent / "frontend/dist/index.html"
        ).exists()
        else "/docs"
    )


@app.get("/meteo/actuelle", tags=["Météo"])
def meteo_actuelle():
    """Grille de températures actuelles sur la Corse ; aucune date de réseau ni lecture de base."""
    resultat = meteo.service.lire()
    if resultat["grille"] is None:
        raise HTTPException(503, "Températures météo indisponibles. Réessayez dans quelques minutes.")
    return resultat


@app.get("/meteo/horaire", tags=["Météo"])
def meteo_journaliere(jour: date):
    """Grille horaire Open-Meteo pour une journée Europe/Paris, partagée par les cartes et la relecture."""
    return meteo_horaire.service.lire(jour)


@app.get("/reseau", tags=["Carte"])
def reseau():
    """Les postes et les lignes, avec leur position, au format GeoJSON (lu directement par Leaflet)."""
    postes = lire(
        """SELECT id, code, nom, tension_kv, ST_AsGeoJSON(position) AS geom FROM postes ORDER BY id"""
    )
    lignes = lire("""SELECT id, code, nom, tension_kv, type_pose, poste_depart_id, poste_arrivee_id,
                            ST_AsGeoJSON(trace) AS geom FROM lignes ORDER BY id""")
    en_geojson = lambda rows, type_: [
        {
            "type": "Feature",
            "geometry": json.loads(r.pop("geom")),
            "properties": {**r, "objet": type_},
        }
        for r in rows
    ]
    return {
        "type": "FeatureCollection",
        "features": en_geojson(postes, "poste") + en_geojson(lignes, "ligne"),
    }


@app.get("/etat", tags=["Voyage dans le temps"])
def etat(instant: Instant):
    """L'état de chaque ligne à un instant donné (passé ou futur).
    Exemple : /etat?instant=2026-12-19T10:00"""
    with engine.connect() as conn:
        s = situation.calculer(conn, instant)
    lignes = s["lignes"]
    for l in lignes:
        l["ligne_id"] = l["id"]
    coupees = [
        l for l in lignes if l["etat"] not in ("en_service", "degrade", "inconnu")
    ]
    return {
        "instant": instant,
        "periode": "passé" if instant <= datetime.now() else "futur",
        "couvert": s["couvert"],
        "avertissements": s["avertissements"],
        "nb_lignes": len(lignes),
        "nb_lignes_coupees": len(coupees),
        "lignes": lignes,
    }


@app.get("/comparaison", tags=["Voyage dans le temps"])
def comparaison(t1: Instant, t2: Instant):
    """Les lignes dont l'état change entre deux instants.
    Exemple : /comparaison?t1=2026-12-09T10:00&t2=2026-12-19T10:00"""
    a = calcul_scenario(Scenario(instant=t1))
    b = calcul_scenario(Scenario(instant=t2))
    changements = []
    for x, y in zip(a["lignes"], b["lignes"]):
        if (x["etat"], x.get("annotation"), x.get("motif")) != (
            y["etat"],
            y.get("annotation"),
            y.get("motif"),
        ):
            changements.append(
                {
                    "ligne_id": x["id"],
                    "nom": x["nom"],
                    "etat_t1": x["etat"],
                    "etat_t2": y["etat"],
                    "motif_t1": x.get("motif") or x.get("annotation"),
                    "motif_t2": y.get("motif") or y.get("annotation"),
                }
            )
    equipements = [
        {"id": x["id"], "nom": x["nom"], "etat_t1": x["etat"], "etat_t2": y["etat"]}
        for x, y in zip(a["equipements"], b["equipements"])
        if x["etat"] != y["etat"]
    ]
    return {
        "t1": t1,
        "t2": t2,
        "nb_changements": len(changements),
        "changements": changements,
        "equipements": equipements,
        "avertissements": list(
            dict.fromkeys(a["avertissements"] + b["avertissements"])
        ),
    }


@app.get("/lignes/{ligne_id}/historique", tags=["Fiche d'une ligne"])
def historique_ligne(ligne_id: int):
    """Toutes les pannes et tous les travaux d'une ligne, du plus récent au plus ancien."""
    ligne = lire(
        "SELECT id, nom, tension_kv FROM lignes WHERE id = :id", {"id": ligne_id}
    )
    if not ligne:
        raise HTTPException(404, f"Ligne {ligne_id} introuvable")
    periodes = lire(
        """SELECT etat, debut, fin, source, motif FROM etats_lignes
                       WHERE ligne_id = :id ORDER BY debut DESC""",
        {"id": ligne_id},
    )
    return {**ligne[0], "nb_evenements": len(periodes), "evenements": periodes}


@app.get("/evenements", tags=["Voyage dans le temps"])
def evenements(debut: Instant, fin: Instant):
    """Toutes les pannes et travaux qui touchent une période (pour la frise et la lecture animée).
    Exemple : /evenements?debut=2026-12-01T00:00&fin=2027-01-31T00:00"""
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    return lire(
        """SELECT e.id, e.ligne_id, l.nom, e.etat, e.debut, e.fin, e.source, e.motif
                   FROM etats_lignes e JOIN lignes l ON l.id = e.ligne_id
                   WHERE e.debut < :fin AND (e.fin IS NULL OR e.fin > :debut)
                   ORDER BY e.debut""",
        {"debut": debut, "fin": fin},
    )


@app.get("/analyse", tags=["Solidité du réseau"])
def analyse_instant(instant: Instant):
    """Postes isolés, lignes critiques et score de robustesse (0 à 100) à un instant donné.
    Exemple : /analyse?instant=2026-12-19T10:00"""
    with engine.connect() as conn:
        return analyse.analyser(conn, instant)


@app.get("/robustesse", tags=["Solidité du réseau"])
def robustesse_periode(debut: Instant, fin: Instant):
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
    return lire(
        f"""SELECT l.id, l.code, l.nom, l.tension_kv, d.nom AS poste_depart, a.nom AS poste_arrivee
                    FROM lignes l JOIN postes d ON d.id = l.poste_depart_id JOIN postes a ON a.id = l.poste_arrivee_id
                    {filtre} ORDER BY l.nom""",
        {"q": f"%{q}%"},
    )


@app.get("/evenements/suivant", tags=["Voyage dans le temps"])
def evenement_suivant(instant: Instant, sens: str = "suivant"):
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
def chemin_de_secours(instant: Instant, depart: str, arrivee: str):
    """Par où l'électricité peut-elle passer entre deux postes à cet instant ?
    Exemple : /chemin?instant=2026-12-19T10:00&depart=Bastia&arrivee=Bonifacio"""
    with engine.connect() as conn:
        return analyse.chemin(conn, instant, depart, arrivee)


# =============================================================== statistiques
@app.get("/periode", tags=["Voyage dans le temps"])
def periode():
    """Les dates couvertes par les données : l'historique (passé) et le prévisionnel (futur).
    Le site s'en sert pour régler le curseur du temps. Exemple EDF : historique 2025, prévisionnel 2027."""
    lignes = lire(
        """SELECT source, min(debut) AS debut, max(fin) AS fin FROM couvertures GROUP BY source"""
    )
    par_source = {l["source"]: {"debut": l["debut"], "fin": l["fin"]} for l in lignes}
    instant_conseille = lire(
        """SELECT min(greatest(e.debut, c.debut)) AS instant
           FROM etats_lignes e JOIN couvertures c ON c.source = e.source
           WHERE e.source = 'prevision'
             AND e.etat IN ('travaux', 'panne', 'hors_service')
             AND e.debut < c.fin AND (e.fin IS NULL OR e.fin > c.debut)"""
    )[0]["instant"]
    return {
        **par_source,
        "instant_conseille": instant_conseille,
        "jeu_fictif": bool(configuration().get("jeu_fictif")),
        "debut": min((l["debut"] for l in lignes), default=None),
        "fin": max((l["fin"] for l in lignes), default=None),
    }


def periode_par_defaut(debut, fin):
    """Sans dates précisées : toute la période de l'HISTORIQUE (ex. l'année 2025 pour EDF).
    Sans historique : les 12 derniers mois."""
    if debut and fin:
        return debut, fin
    h = lire(
        "SELECT min(debut) AS d, max(fin) AS f FROM couvertures WHERE source = 'historique'"
    )[0]
    fin = fin or h["f"] or datetime.now()
    return debut or h["d"] or fin - timedelta(days=365), fin


@app.get("/lignes/{ligne_id}/disponibilite", tags=["Fiche d'une ligne"])
def disponibilite(
    ligne_id: int, debut: Instant | None = None, fin: Instant | None = None
):
    """Disponibilité de la ligne (% du temps en service), au total et par mois (12 derniers mois par défaut)."""
    debut, fin = periode_par_defaut(debut, fin)
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        return stats.disponibilite_ligne(conn, ligne_id, debut, fin)


@app.get("/statistiques", tags=["Statistiques"])
def statistiques(debut: Instant | None = None, fin: Instant | None = None):
    """Disponibilité de chaque ligne, lignes les plus en panne, pannes par mois et par cause, durée des chantiers."""
    debut, fin = periode_par_defaut(debut, fin)
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        return stats.statistiques(conn, debut, fin)


# =============================================================== travaux
@app.post("/travaux/apercu", tags=["Travaux"])
async def apercu_travaux(fichier: UploadFile = File(...)):
    """Lit et vérifie un fichier de travaux (CSV ou Excel) SANS rien enregistrer.
    Colonnes attendues : ligne, debut, fin (et type/motif, facultatif)."""
    contenu = await fichier.read(20 * 1024 * 1024 + 1)
    if len(contenu) > 20 * 1024 * 1024:
        raise HTTPException(413, "Fichier limité à 20 Mo")
    try:
        with engine.connect() as conn:
            return travaux.apercu(conn, contenu, fichier.filename)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/travaux/importer", tags=["Travaux"])
async def importer_travaux(
    fichier: UploadFile = File(...), remplacer_planning: bool = False
):
    """Enregistre les chantiers valides du fichier. remplacer_planning=true efface d'abord les travaux futurs."""
    contenu = await fichier.read(20 * 1024 * 1024 + 1)
    if len(contenu) > 20 * 1024 * 1024:
        raise HTTPException(413, "Fichier limité à 20 Mo")
    try:
        with engine.begin() as conn:  # tout ou rien
            resultat = travaux.importer(
                conn, contenu, fichier.filename, remplacer_planning
            )
        visualisation.invalider()
        return resultat
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/imports", tags=["Travaux"])
def journal_imports():
    """Le journal de tous les fichiers importés."""
    return lire("SELECT * FROM imports ORDER BY importe_le DESC")


@app.get("/travaux/controle", tags=["Travaux"])
def controle_travaux(debut: Instant, fin: Instant):
    """Vigilances de la période et plages dont les données ne permettent pas l'analyse."""
    if fin <= debut or (fin - debut).total_seconds() > 31 * 86400:
        raise HTTPException(400, "Choisir une période de plus de zéro et de 31 jours maximum")
    with engine.connect() as conn:
        return travaux.controle(conn, debut, fin)


@app.get("/travaux/conflits", tags=["Travaux"])
def conflits_travaux(debut: Instant, fin: Instant):
    """Les moments où des chantiers prévus fragilisent le réseau, avec les chantiers en cause."""
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        return travaux.conflits(conn, debut, fin)


class Chantier(BaseModel):
    ligne_id: int
    debut: Instant
    fin: Instant


@app.post("/travaux/simuler", tags=["Travaux"])
def simuler_chantier(c: Chantier):
    """« Et si on faisait ce chantier à ces dates ? » : robustesse du réseau sans et avec le chantier."""
    if c.fin <= c.debut:
        raise HTTPException(400, "La fin doit être après le début")
    if not lire("SELECT id FROM lignes WHERE id=:id", {"id": c.ligne_id}):
        raise HTTPException(404, "Ligne introuvable")
    with engine.connect() as conn:
        return travaux.simuler(conn, c.ligne_id, c.debut, c.fin)


@app.get("/travaux/meilleures-dates", tags=["Travaux"])
def meilleures_dates(
    ligne_id: int,
    duree_heures: Annotated[int, Field(ge=1, le=720)],
    debut: Instant,
    fin: Instant,
):
    """Créneaux classés par robustesse du réseau, puis météo comparable (départ chaque jour à 7 h).
    L'indice est le pic du modèle journalier de fragilité, en pourcentage, évalué aux conditions horaires ;
    c'est un avis comparatif, pas la probabilité de panne pendant le chantier.
    Exemple : /travaux/meilleures-dates?ligne_id=5&duree_heures=11&debut=2026-12-15T00:00&fin=2027-01-31T00:00"""
    if fin <= debut or (fin - debut).days > 180:
        raise HTTPException(400, "Fenêtre attendue : 1 à 180 jours")
    if not lire("SELECT id FROM lignes WHERE id=:id", {"id": ligne_id}):
        raise HTTPException(404, "Ligne introuvable")
    with engine.connect() as conn:
        candidats = travaux.meilleures_dates(conn, ligne_id, duree_heures, debut, fin, nb=None)
        profil = travaux_meteo.charger_ligne(conn, ligne_id) if candidats else None
    return travaux_meteo.classer(candidats, profil)


# =============================================================== export et résumé
@app.get("/export/etat", tags=["Export"])
def export_etat(instant: Instant):
    """L'état du réseau à un instant, en fichier CSV (ouvrable dans Excel)."""
    df = pd.DataFrame(lire("SELECT * FROM etat_reseau(:t)", {"t": instant}))
    tampon = io.StringIO()
    df.to_csv(tampon, index=False, sep=";")
    nom = f"etat_reseau_{instant:%Y%m%d_%H%M}.csv"
    return StreamingResponse(
        iter([tampon.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{nom}"'},
    )


@app.get("/resume", tags=["Export"])
def resume(debut: Instant | None = None, jours: Annotated[int, Query(ge=1, le=180)] = 7):
    """Un résumé en français des travaux et des points de vigilance de la période à venir."""
    with engine.connect() as conn:
        return travaux.resume_semaine(conn, debut or datetime.now(), jours)


class Consignation(BaseModel):
    type: Literal["ligne", "equipement"]
    id: str = Field(min_length=1, max_length=100)
    debut: Instant | None = None
    fin: Instant | None = None
    motif: str = Field(default="Consignation simulée", max_length=1000)

    @model_validator(mode="after")
    def intervalle(self):
        if bool(self.debut) != bool(self.fin):
            raise ValueError("Indiquer début et fin ensemble")
        if self.debut and self.fin <= self.debut:
            raise ValueError("La fin doit être après le début")
        self.motif = visualisation.normaliser_motif(self.motif)
        return self


class Scenario(BaseModel):
    instant: Instant
    consignations: list[Consignation] = Field(default_factory=list, max_length=200)


def calcul_scenario(s: Scenario):
    try:
        with engine.connect() as conn:
            return situation.calculer(
                conn,
                s.instant,
                [c.model_dump(mode="json", exclude_none=True) for c in s.consignations],
            )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.get("/situation", tags=["Simulation"])
def situation_datee(instant: Instant):
    return calcul_scenario(Scenario(instant=instant))


@app.post("/simulation", tags=["Simulation"])
def simulation(s: Scenario):
    """Simulation éphémère, sans écriture en base, avec les mêmes calculs que les rapports."""
    return calcul_scenario(s)


@app.post("/export/rapport", tags=["Export"])
def export_rapport(s: Scenario, format: Literal["html", "svg"] = "html"):
    with engine.connect() as conn:
        try:
            _, c = situation.parametres_scenario(
                conn,
                [x.model_dump(mode="json", exclude_none=True) for x in s.consignations],
            )
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        visuel, details = donnees_rapport(conn, s.instant, [], [], c, format == "html")
    contenu = (
        rapport.carte(visuel) if format == "svg" else rapport.en_html(visuel, details)
    )
    nom = f"reseau_{s.instant:%Y%m%d_%H%M}.{format}"
    return Response(
        contenu,
        media_type="image/svg+xml" if format == "svg" else "text/html",
        headers={"Content-Disposition": f'attachment; filename="{nom}"'},
    )


@app.get("/postes/{poste_id}/schema", tags=["Carte"])
def sous_schema(poste_id: int, instant: Instant):
    with engine.connect() as conn:
        topo = visualisation.topologie(conn)
        poste = next((p for p in topo.postes.values() if p.id_db == poste_id), None)
        if poste is None:
            raise HTTPException(404, "Poste introuvable")
        detail = visualisation.detail_poste(conn, poste.nom, instant, [], [])
    return Response(rapport.schema_poste(detail), media_type="image/svg+xml")


@app.get("/sante", tags=["Application"])
def sante():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"statut": "ok"}


# =============================================================== situation du réseau (écran principal)
# Une situation = l'état connu à une date (historique ou prévisionnel)
#               + des consignations simulées (fictifs) + des pertes simulées (pertes).
# fictifs et pertes : identifiants d'ouvrages séparés par des virgules, ex. "L:Poste10-Poste24,JDB:Poste20:1".
class ConsignationDatee(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    debut: Instant
    fin: Instant
    motif: str = Field(default="Consignation simulée", max_length=1000)

    @model_validator(mode="after")
    def intervalle(self):
        if self.fin <= self.debut:
            raise ValueError("La fin doit être après le début")
        self.motif = visualisation.normaliser_motif(self.motif)
        return self


ListeConsignations = TypeAdapter(
    Annotated[list[ConsignationDatee], Field(max_length=100)]
)
OuvragesQuery = Annotated[str | None, Query(max_length=6000)]
ConsignationsQuery = Annotated[str | None, Query(max_length=12000)]


def _simulation(conn, fictifs, pertes, consignations, restitues=None):
    """restitues : ouvrages en travaux remis en service par l'utilisateur (plan de secours appliqué)."""
    try:
        topo = visualisation.topologie(conn)
        f = visualisation.lire_ids(topo, fictifs)
        p = visualisation.lire_ids(topo, pertes)
        visualisation.RESTITUES.set(frozenset(visualisation.lire_ids(topo, restitues)))
        dates = ListeConsignations.validate_json(consignations) if consignations else []
        c = tuple(
            visualisation.Consignation(
                visualisation.resoudre_id(topo, x.id), x.debut, x.fin, x.motif
            )
            for x in dates
        )
        return f, p, c
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


def donnees_rapport(conn, instant, fictifs, pertes, consignations, avec_details=True):
    topo = visualisation.topologie(conn)
    couverture = visualisation.couverture(conn, instant)
    etats = visualisation.etats_observes(conn, topo, instant)
    situ = visualisation.construire_situation(
        topo,
        instant,
        fictifs,
        pertes,
        couverture,
        etats,
        visualisation.transits(conn, instant),
        visualisation.contraintes(conn),
        consignations,
        annots := visualisation.annotations_actives(conn, topo, instant),
    )
    details = (
        [
            visualisation.detail_poste_etat(
                topo, nom, instant, fictifs, pertes, couverture, etats, consignations, annots
            )
            for nom in rapport.postes_concernes(situ)
        ]
        if avec_details
        else []
    )
    return situ, details


@app.get("/visualisation", tags=["Situation du réseau"])
def situation_reseau(
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
):
    """Tout ce qu'il faut pour afficher le réseau à un instant : état de chaque ligne et de chaque poste,
    ouvrages indisponibles (avec leurs contraintes), effets d’une perte supplémentaire, capacités de secours, indicateurs et résumé.
    Exemple : /visualisation?instant=2027-05-10T10:00&fictifs=L:Poste10-Poste24"""
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        return visualisation.situation(conn, instant, f, p, c)


@app.get("/detail/poste", tags=["Situation du réseau"])
def detail_poste(
    nom: str,
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
):
    """Le détail d'un poste : schéma interne (jeux de barres, disjoncteurs, transformateurs), chemins
    d'alimentation, consommation de l'année et limites de reprise, ouvrages dont la perte le couperait."""
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        try:
            return visualisation.detail_poste(conn, nom, instant, f, p, c)
        except KeyError:
            raise HTTPException(404, f"Poste {nom} introuvable")


@app.get("/detail/ligne", tags=["Situation du réseau"])
def detail_ligne(
    nom: str,
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
):
    """Le détail d'une ligne : état, transit (historique), contraintes, consignations précédente / en cours /
    suivante, et les postes qui seraient coupés si elle tombait."""
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        try:
            return visualisation.detail_ligne(conn, nom, instant, f, p, c)
        except KeyError:
            raise HTTPException(404, f"Ligne {nom} introuvable")


@app.get("/frise", tags=["Situation du réseau"])
def frise(
    debut: Instant,
    fin: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
):
    """Le niveau de risque (vert / orange / rouge) sur une période, par segments : colore la barre du temps."""
    if fin <= debut:
        raise HTTPException(400, "La fin doit être après le début")
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        return visualisation.frise(conn, debut, fin, f, p, c)


@app.get("/ouvrages", tags=["Situation du réseau"])
def ouvrages():
    """Tous les ouvrages consignables (lignes, disjoncteurs de ligne et de transformateur, jeux de barres, couplages)."""
    with engine.connect() as conn:
        topo = visualisation.topologie(conn)
    return [o.__dict__ for o in topo.ouvrages.values() if o.type in CONSIGNABLES]


@app.get("/parametres", tags=["Situation du réseau"])
def parametres():
    """Les hypothèses de modélisation en vigueur (config/parametres.json)."""
    with engine.connect() as conn:
        return visualisation.topologie(conn).params


# =============================================================== rapports et exports
@app.post("/presentation", tags=["Export"])
def presentation_situation(demande: DemandePresentation):
    """Une composition de diapositives commune à l’aperçu et au PowerPoint."""
    try:
        sections, options = demande.preparer()
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    from backend import presentation

    snapshots = []
    cotes = ("a", "b") if demande.modele == "comparaison" else (demande.cote,)
    with engine.connect() as conn:
        for cote in cotes:
            scenario = getattr(demande, cote)
            # Toute la lecture d’un côté doit finir avant d’activer les restitutions
            # de l’autre côté. Ne jamais laisser ce ContextVar à l’état de B.
            jeton = visualisation.RESTITUES.set(frozenset())
            try:
                dates = json.dumps([c.model_dump(mode="json") for c in scenario.consignations]) if scenario.consignations else None
                f, p, c = _simulation(conn, ",".join(scenario.fictifs), ",".join(scenario.pertes), dates, ",".join(scenario.restitues))
                situ, details = donnees_rapport(conn, scenario.instant, f, p, c, avec_details=bool(set(sections) & rapport.SECTIONS_AVEC_DETAILS))
                contexte = rapport_contexte.charger_contexte(conn, situ, options, sections, fictifs=f, pertes=p, consignations=c)
                snapshots.append({"cote": cote.upper(), "situation": situ, "details": details, "contexte": contexte, "scenario": scenario.model_dump(mode="json")})
            except KeyError as exc:
                raise HTTPException(404, str(exc.args[0])) from exc
            except ValueError as exc:
                raise HTTPException(400, str(exc)) from exc
            finally:
                visualisation.RESTITUES.reset(jeton)
    return presentation.composer(demande.modele, snapshots, sections, selection=options["selection"])


@app.get("/rapport", tags=["Export"])
def rapport_situation(
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
    format: str = "html",
    sections: Annotated[str | None, Query(max_length=400)] = None,
    sel: Annotated[str | None, Query(max_length=220)] = None,
    focus: Annotated[str | None, Query(max_length=100)] = None,
    planning_debut: Instant | None = None,
    planning_fin: Instant | None = None,
    planning_etat: Annotated[str, Query(max_length=30)] = "tous",
    planning_recherche: Annotated[str, Query(max_length=500)] = "",
    planning_ids: Annotated[str | None, Query(max_length=11000)] = None,
):
    """Rapport composé d'une situation, en HTML imprimable ou en Word.

    sections est une liste de rubriques séparées par une virgule. Son absence
    conserve le rapport complet ; une chaîne vide conserve uniquement le contexte.
    """
    if format not in ("html", "docx"):
        raise HTTPException(400, "format doit valoir html ou docx")
    try:
        selection = rapport.normaliser_sections(
            [cle.strip() for cle in sections.split(",") if cle.strip()]
            if sections is not None
            else None
        )
        options = rapport_contexte.preparer_options(
            sel, focus, selection, planning_debut=planning_debut, planning_fin=planning_fin,
            planning_etat=planning_etat, planning_recherche=planning_recherche, planning_ids=planning_ids,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        situ, details = donnees_rapport(
            conn, instant, f, p, c,
            avec_details=bool(set(selection) & rapport.SECTIONS_AVEC_DETAILS),
        )
        contexte = None
        if sel or focus or set(selection) & rapport_contexte.SECTIONS.keys():
            try:
                contexte = rapport_contexte.charger_contexte(
                    conn, situ, options, selection, fictifs=f, pertes=p, consignations=c,
                )
            except KeyError as exc:
                raise HTTPException(404, str(exc.args[0])) from exc
            except ValueError as exc:
                raise HTTPException(400, str(exc)) from exc
    nom = f"rapport_reseau_{instant:%Y%m%d_%H%M}"
    if format == "docx":
        return Response(
            rapport.en_word(situ, details, sections=selection, contexte=contexte),
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{nom}.docx"'},
        )
    if format == "html":
        return HTMLResponse(rapport.en_html(situ, details, sections=selection, contexte=contexte))


@app.get("/export/carte", tags=["Export"])
def export_carte(
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
    format: str = "svg",
):
    """La carte du réseau dans l'état de la situation, en image vectorielle (svg) ou matricielle (png)."""
    if format not in ("svg", "png"):
        raise HTTPException(400, "format doit valoir svg ou png")
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        situ = visualisation.situation(conn, instant, f, p, c)
    return Response(
        rapport.carte(situ, format),
        media_type="image/svg+xml" if format == "svg" else "image/png",
        headers={
            "Content-Disposition": f'attachment; filename="carte_reseau_{instant:%Y%m%d_%H%M}.{format}"'
        },
    )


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
    """Les annotations saisies (d'un ouvrage si précisé). Avec un instant, chacune indique si elle s'applique."""
    with engine.connect() as conn:
        return annotations.lister(conn, ouvrage, instant)


@app.post("/annotations", tags=["Annotations"], status_code=201)
def creer_annotation(a: NouvelleAnnotation):
    """Ajoute une note sur une ligne ou un poste ; « degrade » marque une ligne comme dégradée (elle reste en service)."""
    with engine.begin() as conn:
        topo = visualisation.topologie(conn)
        nom = a.ouvrage[2:]
        if not (nom in topo.lignes if a.ouvrage.startswith("L:") else nom in topo.postes):
            raise HTTPException(404, f"Ouvrage inconnu : {a.ouvrage}")
        return annotations.creer(conn, a.ouvrage, a.texte, a.auteur, a.degrade, a.debut, a.fin)


@app.delete("/annotations/{annotation_id}", tags=["Annotations"], status_code=204)
def supprimer_annotation(annotation_id: int):
    with engine.begin() as conn:
        if not annotations.supprimer(conn, annotation_id):
            raise HTTPException(404, "Annotation introuvable")


# =============================================================== analyse causale (pourquoi ? que changer ?)
MetriqueCausale = Annotated[Literal[tuple(causal.METRIQUES)], Query()]  # type: ignore[valid-type]


@app.get("/causalite", tags=["Analyse causale"])
def causalite(
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
    metrique: MetriqueCausale = "charge_risque_mw",
    instant_ref: Annotated[datetime | None, Query(), AfterValidator(lambda x: heure_locale(x) if x else x)] = None,
    fictifs_ref: OuvragesQuery = None,
    pertes_ref: OuvragesQuery = None,
    consignations_ref: ConsignationsQuery = None,
    restitues_ref: OuvragesQuery = None,
):
    """Pourquoi cette situation est à risque : part de chaque ouvrage indisponible (valeurs de Shapley),
    effets de cumul, causes réelles, et plus petit ensemble de chantiers à décaler pour supprimer le risque.
    Avec instant_ref : pourquoi cette situation diffère de la situation de référence (contraste).
    Exemple : /causalite?instant=2027-03-01T08:00"""
    with engine.connect() as conn:
        for t in (instant, instant_ref):
            if t and not visualisation.couverture(conn, t)["couvert"]:
                raise HTTPException(409, "Date hors couverture des disponibilités : état du réseau inconnu.")
        if instant_ref is None:
            f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
            return causal.situation(conn, instant, f, p, c, metrique)
        f2, p2, c2 = _simulation(conn, fictifs_ref, pertes_ref, consignations_ref, restitues_ref)
        ref = visualisation.etats_observes(conn, visualisation.topologie(conn), instant_ref)   # avant de changer les restitutions
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        return causal.contraste(conn, instant, (f, p, c), instant_ref, (f2, p2, c2), metrique, reels_ref=ref)


@app.get("/causalite/periode", tags=["Analyse causale"])
def causalite_periode(
    debut: Instant,
    fin: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
    metrique: MetriqueCausale = "charge_risque_mw",
):
    """Responsabilité de chaque ouvrage dans le risque d'une période (par exemple une année) :
    parts de Shapley de chaque segment pondérées par sa durée, et gain si l'ouvrage avait été décalé."""
    if fin <= debut or fin - debut > timedelta(days=400):
        raise HTTPException(400, "Période attendue : fin après début, 400 jours au plus")
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        return causal.periode(conn, debut, fin, f, p, c, metrique)


# =============================================================== grandeurs électriques (modes de la carte)
@app.get("/grandeurs", tags=["Situation du réseau"])
def grandeurs_reseau(
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
):
    """Transit, courant, charge des lignes ; tension, consommation, production et équipement des postes.
    Flux calculés pour la situation (simulation comprise) : sert aux modes d'affichage de la carte."""
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        topo = visualisation.topologie(conn)
        if not visualisation.couverture(conn, instant)["couvert"]:
            raise HTTPException(409, "Date hors couverture des disponibilités : état du réseau inconnu.")
        reels = visualisation.etats_observes(conn, topo, instant)
        hors = visualisation.ouvrages_hors(reels) | frozenset(f) | frozenset(x.id for x in c if x.active(instant)) | frozenset(p)
        return grandeurs.calculer(topo, instant, hors, secours.charger_donnees(conn, topo, instant), secours.lire_config())


# =============================================================== constats de réunion
@app.get("/constats", tags=["Constats de réunion"])
def lister_constats(signature: str | None = Query(None, max_length=40)):
    """Les constats enregistrés (sans le contenu des fichiers joints). Avec signature : ceux de cette situation."""
    with engine.begin() as conn:
        constats.preparer(conn)
        return constats.lister(conn, signature)


@app.post("/constats", tags=["Constats de réunion"], status_code=201)
async def creer_constat(
    instant: Annotated[datetime, Form(), AfterValidator(heure_locale)],
    titre: Annotated[str, Form(max_length=200)],
    auteur: Annotated[str, Form(max_length=100)],
    texte: Annotated[str, Form(max_length=20000)] = "",
    reunion: Annotated[str | None, Form()] = None,
    fictifs: Annotated[str | None, Form()] = None,
    pertes: Annotated[str | None, Form()] = None,
    consignations: Annotated[str | None, Form()] = None,
    restitues: Annotated[str | None, Form()] = None,
    fichier: UploadFile | None = File(None),
):
    """Enregistre le constat d'une réunion sur la situation à cet instant (avec la simulation éventuelle).
    La situation est mémorisée par son empreinte : les autres dates au même schéma de réseau le retrouvent."""
    contenu = None
    if fichier is not None and fichier.filename:
        contenu = (fichier.filename, await fichier.read(constats.TAILLE_MAX + 1))
    try:
        jour = datetime.fromisoformat(reunion).date() if reunion else None
    except ValueError:
        raise HTTPException(400, "Date de réunion invalide")
    with engine.begin() as conn:
        constats.preparer(conn)
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        situ = visualisation.situation(conn, instant, f, p, c)
        if not situ["signature"]:
            raise HTTPException(409, "Date hors couverture des données : situation inconnue, pas de constat possible")
        scenario = {"instant": instant.isoformat(timespec="minutes"), "fictifs": f, "pertes": p,
                    "consignations": json.loads(consignations) if consignations else [],
                    "restitues": visualisation.lire_ids(visualisation.topologie(conn), restitues)}
        try:
            return constats.creer(conn, instant, situ["signature"], scenario, situ["kpis"]["ouvrages_indisponibles"],
                                  titre, texte, auteur, jour, contenu)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc


@app.get("/constats/{constat_id}/fichier", tags=["Constats de réunion"])
def fichier_constat(constat_id: int):
    """Le compte rendu joint, en téléchargement."""
    with engine.begin() as conn:
        constats.preparer(conn)
        f = constats.fichier(conn, constat_id)
    if not f:
        raise HTTPException(404, "Pas de fichier joint")
    nom, type_, contenu = f
    return Response(contenu, media_type=type_, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(nom)}", "X-Content-Type-Options": "nosniff"})


@app.put("/constats/{constat_id}", tags=["Constats de réunion"])
async def modifier_constat(
    constat_id: int,
    titre: Annotated[str, Form(max_length=200)],
    auteur: Annotated[str, Form(max_length=100)],
    texte: Annotated[str, Form(max_length=20000)] = "",
    reunion: Annotated[str | None, Form()] = None,
    retirer_fichier: Annotated[bool, Form()] = False,
    fichier: UploadFile | None = File(None),
):
    """Modifie un constat (titre, texte, auteur, date de réunion, compte rendu joint). Sa situation ne change pas."""
    contenu = (fichier.filename, await fichier.read(constats.TAILLE_MAX + 1)) if fichier is not None and fichier.filename else None
    try:
        jour = datetime.fromisoformat(reunion).date() if reunion else None
    except ValueError:
        raise HTTPException(400, "Date de réunion invalide")
    with engine.begin() as conn:
        constats.preparer(conn)
        try:
            c = constats.modifier(conn, constat_id, titre, texte, auteur, jour, contenu, retirer_fichier)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
    if c is None:
        raise HTTPException(404, "Constat introuvable")
    return c


@app.get("/constats/{constat_id}/export", tags=["Constats de réunion"])
def exporter_constat(constat_id: int):
    """Le constat en texte (Markdown), à enregistrer sur son ordinateur."""
    with engine.begin() as conn:
        constats.preparer(conn)
        c = constats.lire(conn, constat_id)
    if not c:
        raise HTTPException(404, "Constat introuvable")
    return Response(constats.en_texte(c), media_type="text/markdown; charset=utf-8", headers={
        "Content-Disposition": f"attachment; filename=constat-{constat_id}.md", "X-Content-Type-Options": "nosniff"})


@app.delete("/constats/{constat_id}", tags=["Constats de réunion"], status_code=204)
def supprimer_constat(constat_id: int):
    with engine.begin() as conn:
        constats.preparer(conn)
        if not constats.supprimer(conn, constat_id):
            raise HTTPException(404, "Constat introuvable")


# =============================================================== solutions de secours
def _delais(topo, texte: str | None) -> dict[str, float]:
    """'L:Poste10-Poste24=3,DJC:Poste20=0.5' -> délais de restitution (heures) imposés par l'utilisateur."""
    res = {}
    for morceau in filter(None, (m.strip() for m in (texte or "").split(","))):
        ident, _, heures = morceau.rpartition("=")
        try:
            valeur = float(heures)
        except ValueError:
            raise HTTPException(400, f"Délai invalide : {morceau}")
        if not 0 <= valeur <= 720:
            raise HTTPException(400, f"Délai hors bornes (0 à 720 h) : {morceau}")
        try:
            res[visualisation.resoudre_id(topo, ident)] = valeur
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
    return res


@app.get("/secours", tags=["Solutions de secours"])
def solutions_secours(
    instant: Instant,
    fictifs: OuvragesQuery = None,
    pertes: OuvragesQuery = None,
    consignations: ConsignationsQuery = None,
    restitues: OuvragesQuery = None,
    tempete: bool = False,
    bloques: OuvragesQuery = None,
    delais: Annotated[str | None, Query(max_length=6000)] = None,
    equipes: Annotated[int | None, Query(ge=1, le=10)] = None,
    poste: Annotated[str | None, Query(max_length=100)] = None,
):
    """Comment remettre le réseau en sécurité : ouvrages en travaux à restituer (1 à 3), délai avec les équipes
    disponibles, reprise par le réseau 20 kV en attendant, et vérification électrique (flux, tensions,
    transformateurs, tenue à une panne de plus). pertes = ouvrages détruits (jamais restitués) ;
    bloques = travaux non restituables ; delais = délais imposés, ex. « L:Poste10-Poste24=3 » ;
    tempete = les deux circuits d'une ligne double peuvent tomber ensemble ; poste = centrer la recherche sur ce
    poste (sa réalimentation, sa tenue à une perte supplémentaire, et d'où vient son électricité avec chaque solution).
    Exemple : /secours?instant=2025-01-15T19:00&pertes=L:Poste17-Poste19&tempete=true"""
    with engine.connect() as conn:
        f, p, c = _simulation(conn, fictifs, pertes, consignations, restitues)
        topo = visualisation.topologie(conn)
        try:
            b = frozenset(visualisation.lire_ids(topo, bloques))
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        d = _delais(topo, delais)
        if not visualisation.couverture(conn, instant)["couvert"]:
            raise HTTPException(409, "Date hors couverture des disponibilités : état du réseau inconnu.")
        reels = visualisation.etats_observes(conn, topo, instant)
        actives = [x.id for x in c if x.active(instant)]
        hors = visualisation.ouvrages_hors(reels) | frozenset(f) | frozenset(actives) | frozenset(p)
        donnees = secours.charger_donnees(conn, topo, instant)
    try:
        cfg = secours.lire_config()
    except (OSError, ValueError) as exc:
        raise HTTPException(500, f"Configuration des secours illisible : {exc}") from exc
    if poste is not None and poste not in topo.postes:
        raise HTTPException(404, f"Poste {poste} introuvable")
    secours.actualiser_meteo(topo, instant, donnees, poste)
    try:
        return secours.rechercher(topo, instant, hors, frozenset(p), donnees, cfg, b, d, tempete, equipes, poste)
    except KeyError:
        raise HTTPException(404, f"Poste {poste} introuvable")


# Après npm run build, un seul serveur suffit pour l'application locale/Linux.
DIST = Path(__file__).resolve().parent.parent / "frontend/dist"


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
