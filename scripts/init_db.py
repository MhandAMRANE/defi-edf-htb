"""Création/mise à jour des tables, sans effacement de données."""

from pathlib import Path
from sqlalchemy import text
from commun.db import get_engine


def initialiser(conn):
    racine = Path(__file__).resolve().parent.parent / "docker"
    if conn.execute(text("SELECT to_regclass('public.postes')")).scalar() is None:
        conn.execute(text((racine / "init.sql").read_text()))
    conn.execute(text((racine / "schema_edf.sql").read_text()))


if __name__ == "__main__":
    with get_engine().begin() as conn:
        initialiser(conn)
    print("Schéma HTB prêt (données conservées).")
