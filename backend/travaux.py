"""Planification des travaux : import du fichier, vérification, conflits, simulation, meilleure date.

L'import se fait en DEUX TEMPS (bonne pratique) :
  1. apercu()   : on lit et on vérifie le fichier SANS rien enregistrer -> l'utilisateur voit les problèmes ;
  2. importer() : on enregistre seulement les lignes valides.

Chaque ligne du fichier reçoit un statut :
  - "ok"            : tout va bien ;
  - "avertissement" : importable, mais attention (chevauchement, poste isolé pendant le chantier...) ;
  - "erreur"        : impossible à importer (ligne inconnue, dates invalides...).
"""

import io
import csv
import re
import unicodedata
from numbers import Number
from datetime import datetime, timedelta

import pandas as pd
from sqlalchemy import text

from backend import analyse

# Noms de colonnes acceptés dans le fichier (après normalisation) -> nom interne
COLONNES = {
    "ligne": "ligne",
    "ouvrage": "ligne",
    "line": "ligne",
    "nom ligne": "ligne",
    "debut": "debut",
    "date debut": "debut",
    "start": "debut",
    "date de debut": "debut",
    "fin": "fin",
    "date fin": "fin",
    "end": "fin",
    "date de fin": "fin",
    "type": "motif",
    "type de travaux": "motif",
    "motif": "motif",
    "nature": "motif",
    "description": "motif",
}


def normaliser(texte: str) -> str:
    """'Corte – Ajaccio' -> 'corte ajaccio' (sans accents, ni majuscules, ni ponctuation)."""
    t = (
        unicodedata.normalize("NFKD", str(texte))
        .encode("ascii", "ignore")
        .decode()
        .lower()
    )
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def lire_fichier(contenu: bytes, nom_fichier: str) -> pd.DataFrame:
    """Lit un CSV (séparateur et encodage devinés) ou un Excel, et renomme les colonnes connues."""
    if not nom_fichier or not nom_fichier.lower().endswith((".xlsx", ".csv")):
        raise ValueError("Formats acceptés : CSV ou XLSX")
    if nom_fichier.lower().endswith(".xlsx"):
        from zipfile import BadZipFile

        try:
            df = pd.read_excel(io.BytesIO(contenu))
        except (ValueError, BadZipFile, KeyError, OSError, EOFError, SyntaxError) as exc:
            raise ValueError("Classeur XLSX illisible") from exc
    else:
        for encodage in ("utf-8-sig", "latin-1"):
            try:
                df = pd.read_csv(
                    io.StringIO(contenu.decode(encodage)), sep=None, engine="python"
                )
                break
            except UnicodeDecodeError:
                continue
            except (csv.Error, pd.errors.EmptyDataError, pd.errors.ParserError) as exc:
                raise ValueError("CSV vide ou illisible. Utilisez les colonnes Ligne, Début et Fin, séparées par des points-virgules ou des virgules.") from exc
    if len(df) > 2000:
        raise ValueError("Import limité à 2000 chantiers par fichier")
    df.columns = [COLONNES.get(normaliser(c), normaliser(c)) for c in df.columns]
    if df.columns.duplicated().any():
        raise ValueError("Colonnes dupliquées après normalisation")
    manquantes = {"ligne", "debut", "fin"} - set(df.columns)
    if manquantes:
        raise ValueError(
            f"Colonnes manquantes : {', '.join(sorted(manquantes))}. "
            f"Colonnes trouvées : {', '.join(df.columns)}"
        )
    if "motif" not in df.columns:
        df["motif"] = None
    return df


def index_des_lignes(conn) -> dict:
    """{nom normalisé ou code normalisé : id}, y compris le nom à l'envers ('ajaccio corte')."""
    index = {}
    def ajouter(cle, identifiant):
        cle = normaliser(cle)
        index[cle] = identifiant if cle not in index or index[cle] == identifiant else None

    for r in conn.execute(text("SELECT id, nom, code FROM lignes")):
        ajouter(r.nom, r.id)
        extremites = re.split(
            r"\s*[–—-]\s+|\s+[–—-]\s*", r.nom
        )  # "Corte – Ajaccio" -> ["Corte", "Ajaccio"]
        if len(extremites) == 2:
            ajouter(extremites[1] + " " + extremites[0], r.id)
        if r.code:
            ajouter(r.code, r.id)
    return index


def verifier(conn, df: pd.DataFrame) -> list[dict]:
    """Vérifie chaque ligne du fichier et renvoie l'aperçu avec un statut et des messages."""
    index = index_des_lignes(conn)
    noms = {r.id: r.nom for r in conn.execute(text("SELECT id, nom FROM lignes"))}
    lignes = []
    for i, r in df.iterrows():
        msgs, statut = [], "ok"
        ligne_id = index.get(normaliser(r["ligne"]))

        def date_locale(valeur):
            if isinstance(valeur, Number):
                return pd.NaT
            resultat = pd.to_datetime(
                valeur,
                dayfirst=not bool(re.match(r"^\d{4}-\d{2}-\d{2}", str(valeur))),
                errors="coerce",
            )
            return pd.NaT if not pd.isna(resultat) and resultat.tzinfo else resultat

        debut = date_locale(r["debut"])
        fin = date_locale(r["fin"])
        if ligne_id is None:
            cause = "Référence de ligne ambiguë, utilisez son code" if normaliser(r["ligne"]) in index else "Ligne inconnue"
            statut, msgs = "erreur", msgs + [f"{cause} : « {r['ligne']} »"]
        if pd.isna(debut) or pd.isna(fin):
            statut, msgs = "erreur", msgs + ["Date de début ou de fin illisible"]
        elif fin <= debut:
            statut, msgs = "erreur", msgs + ["La fin doit être strictement après le début"]
        lignes.append(
            {
                "numero": i + 1,
                "ligne": str(r["ligne"]),
                "ligne_id": ligne_id,
                "nom_reconnu": noms.get(ligne_id),
                "debut": None if pd.isna(debut) else debut.to_pydatetime(),
                "fin": None if pd.isna(fin) else fin.to_pydatetime(),
                "motif": None if pd.isna(r["motif"]) else str(r["motif"]),
                "statut": statut,
                "messages": msgs,
            }
        )

    valides = [l for l in lignes if l["statut"] != "erreur"]
    instants = set()
    if valides:
        instants.update(analyse.instants_de_changement(conn, min(l["debut"] for l in valides), max(l["fin"] for l in valides)))
        instants.update(l[k] for l in valides for k in ("debut", "fin"))
    simultanees = {t: frozenset(l["ligne_id"] for l in valides if l["debut"] <= t < l["fin"]) for t in instants}
    analyses = {}
    for l in valides:
        # Chevauchement avec un état déjà connu de la même ligne
        n = conn.execute(
            text("""SELECT count(*) FROM etats_lignes WHERE ligne_id = :id
                                 AND debut < :f AND coalesce(fin, :f) > :d"""),
            {"id": l["ligne_id"], "d": l["debut"], "f": l["fin"]},
        ).scalar()
        if n:
            l["statut"] = "avertissement"
            l["messages"].append(
                "Chevauche une panne ou un chantier déjà enregistré sur cette ligne"
            )
        # Chevauchement avec un autre chantier du même fichier sur la même ligne
        if any(
            o is not l
            and o["ligne_id"] == l["ligne_id"]
            and o["debut"] < l["fin"]
            and o["fin"] > l["debut"]
            for o in valides
        ):
            l["statut"] = "avertissement"
            l["messages"].append(
                "Chevauche un autre chantier du fichier sur la même ligne"
            )
        # Contrôler chaque changement pendant le chantier, y compris les travaux
        # du fichier qui commencent plus tard que celui-ci.
        autres_messages = 0
        for instant in sorted(instants):
            if not l["debut"] <= instant < l["fin"]:
                continue
            if instant not in analyses:
                analyses[instant] = analyse.analyser(conn, instant, simultanees[instant])
            a = analyses[instant]
            if a["niveau"] != "vert":
                l["statut"] = "avertissement"
                message = f"{instant:%d/%m/%Y %H:%M} : {a['message']}"
                if message not in l["messages"] and len(l["messages"]) < 10:
                    l["messages"].append(message)
                else:
                    autres_messages += 1
        if autres_messages:
            l["messages"].append(f"{autres_messages} autre(s) période(s) de vigilance : consultez le planning après import.")
    return lignes


def apercu(conn, contenu: bytes, nom_fichier: str) -> dict:
    lignes = verifier(conn, lire_fichier(contenu, nom_fichier))
    return {
        "fichier": nom_fichier,
        "nb_lignes": len(lignes),
        "nb_ok": sum(l["statut"] == "ok" for l in lignes),
        "nb_avertissements": sum(l["statut"] == "avertissement" for l in lignes),
        "nb_erreurs": sum(l["statut"] == "erreur" for l in lignes),
        "lignes": lignes,
    }


def importer(conn, contenu: bytes, nom_fichier: str, remplacer_planning: bool) -> dict:
    """Enregistre les lignes sans erreur. remplacer_planning : efface d'abord les anciens travaux prévus."""
    # Deux imports simultanés doivent voir les événements enregistrés par le précédent.
    conn.execute(text("SELECT pg_advisory_xact_lock(hashtext('htb:import-travaux'))"))
    rapport = apercu(conn, contenu, nom_fichier)
    valides = [l for l in rapport["lignes"] if l["statut"] != "erreur"]
    if not valides:
        raise ValueError("Aucun chantier valide à importer. Le planning existant est conservé.")
    if remplacer_planning:
        conn.execute(
            text(
                "DELETE FROM etats_lignes WHERE source = 'prevision' AND etat = 'travaux' AND debut > timezone('Europe/Paris', now())"
            )
        )
    import_id = conn.execute(
        text("""
        INSERT INTO imports (fichier, source, nb_lignes, nb_erreurs, rapport)
        VALUES (:f, 'prevision', :n, :e, :r) RETURNING id"""),
        {
            "f": nom_fichier,
            "n": rapport["nb_lignes"],
            "e": rapport["nb_erreurs"],
            "r": "; ".join(
                f"ligne {l['numero']} : {', '.join(l['messages'])}"
                for l in rapport["lignes"]
                if l["messages"]
            ),
        },
    ).scalar()
    importees = 0
    for l in valides:
        cree = conn.execute(
            text("""INSERT INTO etats_lignes (ligne_id, etat, debut, fin, source, motif, import_id)
              SELECT :id, 'travaux', :d, :f, 'prevision', :m, :i
              WHERE NOT EXISTS (
                SELECT 1 FROM etats_lignes
                WHERE ligne_id = :id AND etat = 'travaux' AND source = 'prevision'
                  AND debut = :d AND fin = :f AND motif IS NOT DISTINCT FROM :m
              ) RETURNING id"""),
            {
                "id": l["ligne_id"],
                "d": l["debut"],
                "f": l["fin"],
                "m": l["motif"],
                "i": import_id,
            },
        ).scalar()
        importees += int(cree is not None)
    if valides:
        conn.execute(
            text("""INSERT INTO couvertures(source,debut,fin,hypothese) VALUES ('prevision',:d,:f,:h)
          ON CONFLICT(source,debut) DO UPDATE SET fin=greatest(couvertures.fin,excluded.fin),hypothese=excluded.hypothese"""),
            {
                "d": min(l["debut"] for l in valides),
                "f": max(l["fin"] for l in valides),
                "h": "Planning importé : les lignes non citées sont supposées disponibles entre les bornes du fichier.",
            },
        )
    return {**rapport, "import_id": import_id, "nb_importees": importees, "nb_doublons": len(valides) - importees}


def score_minimum(
    conn, debut: datetime, fin: datetime, coupees_en_plus: frozenset
) -> dict:
    """Le pire moment du réseau sur une fenêtre, en simulant des lignes coupées en plus."""
    pire = None
    for t in analyse.instants_de_changement(conn, debut, fin):
        a = analyse.analyser(conn, t, coupees_en_plus)
        if (
            pire is None
            or a["conclusion"] == "indeterminee"
            or a["score"] < pire["score"]
        ):
            pire = {**a, "instant": t}
        if a["conclusion"] == "indeterminee":
            break
    return pire


def simuler(conn, ligne_id: int, debut: datetime, fin: datetime) -> dict:
    """« Et si on faisait ce chantier à ces dates ? » : compare le réseau sans et avec le chantier."""
    sans = score_minimum(conn, debut, fin, frozenset())
    avec = score_minimum(conn, debut, fin, frozenset({ligne_id}))
    return {
        "ligne_id": ligne_id,
        "debut": debut,
        "fin": fin,
        "score_sans_chantier": sans["score"],
        "score_avec_chantier": avec["score"],
        "evalue": sans["conclusion"] != "indeterminee" and avec["conclusion"] != "indeterminee",
        "niveau": avec["niveau"],
        "message": avec["message"],
        "pire_moment": avec["instant"],
    }


def meilleures_dates(
    conn, ligne_id: int, duree_heures: int, debut: datetime, fin: datetime, nb: int | None = 5
) -> list[dict]:
    """Teste un départ chaque jour à 7 h et classe les créneaux du plus sûr au moins sûr."""
    candidats = []
    jour = debut.replace(hour=7, minute=0, second=0, microsecond=0)
    if jour < debut:
        jour += timedelta(days=1)
    jours_testes = 0
    while jour + timedelta(hours=duree_heures) <= fin and jours_testes < 180:
        jours_testes += 1
        f = jour + timedelta(hours=duree_heures)
        occupee = conn.execute(
            text("""SELECT count(*) FROM etats_lignes WHERE ligne_id = :id
                                       AND debut < :f AND coalesce(fin, :f) > :d"""),
            {"id": ligne_id, "d": jour, "f": f},
        ).scalar()
        if not occupee:
            pire = score_minimum(conn, jour, f, frozenset({ligne_id}))
            if pire["conclusion"] != "indeterminee":
                candidats.append(
                    {
                        "debut": jour,
                        "fin": f,
                        "score_minimum": pire["score"],
                        "niveau": pire["niveau"],
                        "message": pire["message"],
                    }
                )
        jour += timedelta(days=1)
    tries = sorted(candidats, key=lambda c: (-c["score_minimum"], c["debut"]))
    return tries if nb is None else tries[:nb]


def conflits(conn, debut: datetime, fin: datetime) -> list[dict]:
    """Compatibilité : vigilances pendant les chantiers, sur les dates évaluables."""
    return controle(conn, debut, fin)["conflits"]


def controle(conn, debut: datetime, fin: datetime) -> dict:
    """Distingue l'absence de vigilance et l'impossibilité d'évaluer une période."""
    resultat = []
    non_evalue, instants_evalues = [], 0
    instants = analyse.instants_de_changement(conn, debut, fin)
    for i, t in enumerate(instants):
        a = analyse.analyser(conn, t)
        suivant = instants[i + 1] if i + 1 < len(instants) else fin
        if a["conclusion"] == "indeterminee":
            if non_evalue and non_evalue[-1]["fin"] == t:
                non_evalue[-1]["fin"] = suivant
            else:
                non_evalue.append({"debut": t, "fin": suivant})
            continue
        instants_evalues += 1
        if a["niveau"] == "vert":
            continue
        chantiers = [
            dict(r._mapping)
            for r in conn.execute(
                text("""
            SELECT ligne_id, nom, motif, fin FROM etat_reseau(:t) WHERE etat = 'travaux'"""),
                {"t": t},
            )
        ]
        if chantiers:
            resultat.append(
                {
                    "instant": t,
                    "score": a["score"],
                    "niveau": a["niveau"],
                    "message": a["message"],
                    "chantiers_en_cause": chantiers,
                }
            )
    return {"debut": debut, "fin": fin, "couverture": "partielle" if non_evalue and instants_evalues else "absente" if non_evalue else "complete", "instants_evalues": instants_evalues, "non_evalue": non_evalue, "conflits": resultat}


def resume_semaine(conn, debut: datetime, jours: int = 7) -> dict:
    """Un résumé en français de la période à venir (sans IA : des phrases construites à partir des chiffres)."""
    fin = debut + timedelta(days=jours)
    chantiers = [
        dict(r._mapping)
        for r in conn.execute(
            text("""
        SELECT l.nom, e.debut, e.fin, e.motif FROM etats_lignes e JOIN lignes l ON l.id = e.ligne_id
        WHERE e.etat = 'travaux' AND e.debut < :f AND coalesce(e.fin, :f) > :d ORDER BY e.debut"""),
            {"d": debut, "f": fin},
        )
    ]
    rob = analyse.robustesse(conn, debut, fin)
    phrases = [
        f"Du {debut:%d/%m} au {fin:%d/%m} : {len(chantiers)} chantier(s) prévu(s)."
    ]
    for c in chantiers[:5]:
        phrases.append(
            f"• {c['nom']} : du {c['debut']:%d/%m à %Hh} au {c['fin']:%d/%m à %Hh}"
            + (f" ({c['motif']})" if c["motif"] else "")
        )
    if rob["nb_alertes"]:
        pire = min(rob["alertes"], key=lambda a: a["score"])
        phrases.append(
            f"Point de vigilance : le {pire['instant']:%d/%m à %Hh}, {pire['message'].lower()} "
            f"(robustesse {pire['score']}/100)."
        )
    else:
        phrases.append("Aucune fragilité du réseau détectée sur la période.")
    return {
        "debut": debut,
        "fin": fin,
        "texte": "\n".join(phrases),
        "nb_chantiers": len(chantiers),
        "nb_alertes": rob["nb_alertes"],
    }
