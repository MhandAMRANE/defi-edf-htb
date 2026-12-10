"""Connexion PostgreSQL configurable par DATABASE_URL ou les variables POSTGRES_*."""

import os
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine, URL

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def get_engine():
    url = os.getenv("DATABASE_URL") or URL.create(
        "postgresql+psycopg2",
        username=os.getenv("POSTGRES_USER", "edf"),
        password=os.getenv("POSTGRES_PASSWORD", "a_remplacer"),
        host=os.getenv("POSTGRES_HOST", "localhost"),
        port=int(os.getenv("POSTGRES_PORT", "5432")),
        database=os.getenv("POSTGRES_DB", "reseau_htb"),
    )
    return create_engine(url, pool_pre_ping=True)
