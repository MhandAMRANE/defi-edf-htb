"""Annotations des utilisateurs : des notes sur une ligne ou un poste, visibles sur la carte et dans les rapports.

Une annotation peut :
  - être limitée dans le temps (début et/ou fin), ou valoir tout le temps ;
  - marquer une ligne comme « dégradée » : la ligne reste en service (elle compte dans l'analyse N-1),
    mais elle est signalée dans un style à part (capacité réduite, défaut à surveiller, etc.).

L'ouvrage est désigné par son nom, stable d'un import à l'autre : "L:Poste10-Poste24" ou "P:Poste20".
"""
from datetime import datetime

from sqlalchemy import text

COLONNES = "id, ouvrage, texte, degrade, debut, fin, auteur, cree_le"


def _active(a: dict, instant: datetime) -> bool:
    return (a["debut"] is None or a["debut"] <= instant) and (a["fin"] is None or instant < a["fin"])


def lister(conn, ouvrage: str | None = None, instant: datetime | None = None) -> list[dict]:
    """Les annotations (d'un ouvrage si précisé), les plus récentes d'abord. Avec un instant,
    chaque annotation indique si elle s'applique à ce moment-là (champ « active »)."""
    sql = f"SELECT {COLONNES} FROM annotations"
    params = {}
    if ouvrage:
        sql += " WHERE ouvrage = :o"
        params["o"] = ouvrage
    res = [dict(r._mapping) for r in conn.execute(text(sql + " ORDER BY cree_le DESC, id DESC"), params)]
    if instant:
        for a in res:
            a["active"] = _active(a, instant)
    return res


def actives_par_ouvrage(conn, instant: datetime) -> dict[str, list[dict]]:
    """{ouvrage : annotations qui s'appliquent à cet instant}."""
    res: dict[str, list[dict]] = {}
    for a in conn.execute(text(f"""SELECT {COLONNES} FROM annotations
            WHERE (debut IS NULL OR debut <= :t) AND (fin IS NULL OR fin > :t)
            ORDER BY cree_le DESC, id DESC"""), {"t": instant}):
        res.setdefault(a.ouvrage, []).append(dict(a._mapping))
    return res


def creer(conn, ouvrage: str, texte: str, auteur: str, degrade: bool = False,
          debut: datetime | None = None, fin: datetime | None = None) -> dict:
    """Enregistre une annotation (l'ouvrage doit exister : vérifié par l'appelant)."""
    if degrade and not ouvrage.startswith("L:"):
        raise ValueError("Seule une ligne peut être déclarée dégradée")
    if debut and fin and fin <= debut:
        raise ValueError("La fin doit être après le début")
    r = conn.execute(text(f"""INSERT INTO annotations (ouvrage, texte, degrade, debut, fin, auteur)
            VALUES (:o, :t, :d, :debut, :fin, :a) RETURNING {COLONNES}"""),
                     {"o": ouvrage, "t": texte.strip(), "d": degrade, "debut": debut, "fin": fin, "a": auteur.strip()})
    return dict(r.one()._mapping)


def supprimer(conn, id_: int) -> bool:
    return conn.execute(text("DELETE FROM annotations WHERE id = :id"), {"id": id_}).rowcount > 0
