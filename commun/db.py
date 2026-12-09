"""Connexion à la base PostgreSQL, partagée par tous les scripts et par l'API.

Les identifiants viennent du fichier .env (jamais écrits dans le code).
"""
import os

from dotenv import load_dotenv
from sqlalchemy import create_engine

load_dotenv()  # lit le fichier .env à la racine du projet


def get_engine():
    """Crée la connexion à la base à partir des valeurs du .env."""
    url = (
        f"postgresql+psycopg2://{os.getenv('POSTGRES_USER')}:{os.getenv('POSTGRES_PASSWORD')}"
        f"@{os.getenv('POSTGRES_HOST', 'localhost')}:{os.getenv('POSTGRES_PORT', '5432')}"
        f"/{os.getenv('POSTGRES_DB')}"
    )
    return create_engine(url)
