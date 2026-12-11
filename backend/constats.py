"""Constats de réunion : ce que l'équipe a conclu en analysant le réseau à une date donnée.

Un constat est rattaché à la SITUATION analysée, pas seulement à sa date : on garde son empreinte (l'ensemble
exact des ouvrages indisponibles, voir visualisation.signature). Quand une autre date, par exemple dans le
prévisionnel, a la même empreinte, c'est le même schéma de réseau : on retrouve le constat et on peut comparer
les deux dates côte à côte.

Un constat contient un titre, un texte (compte rendu), un auteur, la date de la réunion et, au choix, un fichier
joint (le compte rendu déjà rédigé : PDF, Word, OpenDocument, texte).
"""
import json
from datetime import date, datetime

from sqlalchemy import text

from backend.visualisation import normaliser_motif

TYPES_FICHIER = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".txt": "text/plain",
    ".md": "text/markdown",
}
TAILLE_MAX = 10 * 1024 * 1024  # 10 Mo

SCHEMA = """
CREATE TABLE IF NOT EXISTS constats (
    id           SERIAL PRIMARY KEY,
    instant      TIMESTAMP NOT NULL,
    signature    TEXT NOT NULL,
    scenario     JSONB NOT NULL DEFAULT '{}',
    indisponibles INTEGER,
    titre        TEXT NOT NULL CHECK (length(titre) BETWEEN 1 AND 200),
    texte        TEXT NOT NULL DEFAULT '' CHECK (length(texte) <= 20000),
    auteur       TEXT NOT NULL CHECK (length(auteur) BETWEEN 1 AND 100),
    reunion      DATE,
    fichier_nom  TEXT,
    fichier_type TEXT,
    fichier      BYTEA,
    cree_le      TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS constats_signature ON constats (signature);
"""
COLONNES = ("id, instant, signature, scenario, indisponibles, titre, texte, auteur, reunion, fichier_nom, "
            "fichier_type, octet_length(fichier) AS fichier_octets, cree_le")


def preparer(conn) -> None:
    """Crée la table si besoin, dans la transaction de l'appelant.

    Ne pas mémoriser cet état dans le processus : la transaction peut être annulée,
    et un même processus peut utiliser plusieurs bases.
    """
    conn.execute(text(SCHEMA))


def _ligne(r) -> dict:
    d = dict(r._mapping)
    if isinstance(d.get("scenario"), str):
        d["scenario"] = json.loads(d["scenario"])
    scenario = d.get("scenario")
    if isinstance(scenario, dict) and isinstance(scenario.get("consignations"), list):
        d["scenario"] = {**scenario, "consignations": [
            {**c, "motif": normaliser_motif(c["motif"])} if isinstance(c, dict) and "motif" in c else c
            for c in scenario["consignations"]]}
    return d


def lister(conn, signature: str | None = None) -> list[dict]:
    """Les constats (sans le contenu des fichiers), les plus récents d'abord."""
    sql, params = f"SELECT {COLONNES} FROM constats", {}
    if signature:
        sql += " WHERE signature = :s"
        params["s"] = signature
    return [_ligne(r) for r in conn.execute(text(sql + " ORDER BY cree_le DESC, id DESC"), params)]


def type_fichier(nom: str) -> str:
    """Le type d'un fichier joint autorisé, d'après son extension ; ValueError sinon."""
    ext = "." + nom.rsplit(".", 1)[-1].lower() if "." in nom else ""
    if ext not in TYPES_FICHIER:
        raise ValueError(f"Fichier non accepté : {', '.join(TYPES_FICHIER)} seulement")
    return TYPES_FICHIER[ext]


def creer(conn, instant: datetime, signature: str, scenario: dict, indisponibles: int, titre: str, texte: str,
          auteur: str, reunion: date | None, fichier: tuple[str, bytes] | None) -> dict:
    titre, texte, auteur = titre.strip(), (texte or "").strip(), auteur.strip()
    if not titre or not auteur:
        raise ValueError("Le titre et l'auteur sont obligatoires")
    if not texte and not fichier:
        raise ValueError("Écrire le constat ou joindre le compte rendu")
    nom = type_ = contenu = None
    if fichier:
        nom, contenu = fichier
        if len(contenu) > TAILLE_MAX:
            raise ValueError("Fichier trop gros (10 Mo au plus)")
        type_ = type_fichier(nom)
        nom = nom.replace("/", "_").replace("\\", "_")[-150:]
    r = conn.execute(text(f"""INSERT INTO constats (instant, signature, scenario, indisponibles, titre, texte, auteur,
            reunion, fichier_nom, fichier_type, fichier)
            VALUES (:i, :s, CAST(:sc AS JSONB), :n, :t, :x, :a, :r, :fn, :ft, :f) RETURNING {COLONNES}"""),
                     {"i": instant, "s": signature, "sc": json.dumps(scenario), "n": indisponibles, "t": titre,
                      "x": texte, "a": auteur, "r": reunion, "fn": nom, "ft": type_, "f": contenu})
    return _ligne(r.one())


def modifier(conn, id_: int, titre: str, texte: str, auteur: str, reunion: date | None,
             fichier: tuple[str, bytes] | None, retirer_fichier: bool = False) -> dict | None:
    """Change le contenu d'un constat (sa situation ne change pas). fichier : remplace le compte rendu joint."""
    titre, texte, auteur = titre.strip(), (texte or "").strip(), auteur.strip()
    if not titre or not auteur:
        raise ValueError("Le titre et l'auteur sont obligatoires")
    ancien = conn.execute(text("SELECT fichier IS NOT NULL AS a FROM constats WHERE id = :id"), {"id": id_}).one_or_none()
    if ancien is None:
        return None
    garde = ancien.a and not retirer_fichier and not fichier
    if not texte and not fichier and not garde:
        raise ValueError("Écrire le constat ou joindre le compte rendu")
    valeurs = {"id": id_, "t": titre, "x": texte, "a": auteur, "r": reunion}
    sql = "UPDATE constats SET titre = :t, texte = :x, auteur = :a, reunion = :r"
    if fichier:
        nom, contenu = fichier
        if len(contenu) > TAILLE_MAX:
            raise ValueError("Fichier trop gros (10 Mo au plus)")
        valeurs.update(fn=nom.replace("/", "_").replace("\\", "_")[-150:], ft=type_fichier(nom), f=contenu)
        sql += ", fichier_nom = :fn, fichier_type = :ft, fichier = :f"
    elif retirer_fichier:
        sql += ", fichier_nom = NULL, fichier_type = NULL, fichier = NULL"
    return _ligne(conn.execute(text(sql + f" WHERE id = :id RETURNING {COLONNES}"), valeurs).one())


def lire(conn, id_: int) -> dict | None:
    r = conn.execute(text(f"SELECT {COLONNES} FROM constats WHERE id = :id"), {"id": id_}).one_or_none()
    return _ligne(r) if r else None


def en_texte(c: dict) -> str:
    """Le constat en Markdown, pour l'enregistrer sur son ordinateur."""
    sc = c["scenario"] or {}
    simulation = [*(f"consignation simulée : {x}" for x in sc.get("fictifs", [])), *(f"perte simulée : {x}" for x in sc.get("pertes", []))]
    lignes = [f"# {c['titre']}", "",
              f"- Situation analysée : {c['instant']:%d/%m/%Y %H:%M} ({c['indisponibles']} ouvrage(s) indisponible(s), empreinte {c['signature']})",
              f"- Réunion : {c['reunion']:%d/%m/%Y}" if c["reunion"] else f"- Enregistré le : {c['cree_le']:%d/%m/%Y %H:%M}",
              f"- Auteur : {c['auteur']}"]
    if simulation:
        lignes.append(f"- Simulation : {', '.join(simulation)}")
    if c["fichier_nom"]:
        lignes.append(f"- Compte rendu joint : {c['fichier_nom']}")
    return "\n".join(lignes + ["", c["texte"] or "(pas de texte : voir le compte rendu joint)", ""])


def fichier(conn, id_: int) -> tuple[str, str, bytes] | None:
    r = conn.execute(text("SELECT fichier_nom, fichier_type, fichier FROM constats WHERE id = :id"), {"id": id_}).one_or_none()
    return (r.fichier_nom, r.fichier_type, bytes(r.fichier)) if r and r.fichier is not None else None


def supprimer(conn, id_: int) -> bool:
    return conn.execute(text("DELETE FROM constats WHERE id = :id"), {"id": id_}).rowcount > 0
