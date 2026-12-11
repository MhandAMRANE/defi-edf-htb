"""Initialisation transactionnelle des constats dans des schémas de test isolés."""

from contextlib import contextmanager
import os
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text

from backend import constats


@contextmanager
def base_isolee():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL absent : test PostgreSQL non exécuté")
    if os.getenv("DATABASE_URL") != url:
        pytest.fail("DATABASE_URL doit désigner TEST_DATABASE_URL pour les tests constats")
    engine = create_engine(url)
    schema = "test_constats_" + uuid4().hex
    try:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        with engine.connect() as conn:
            conn.execute(text(f'SET search_path TO "{schema}"'))
            conn.commit()
            yield conn, schema
    finally:
        with engine.begin() as conn:
            conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        engine.dispose()


def existe(conn, schema):
    return conn.execute(text("SELECT to_regclass(:nom)"), {"nom": schema + ".constats"}).scalar() is not None


def test_une_creation_annulee_permet_d_initialiser_au_prochain_appel():
    with base_isolee() as (conn, schema):
        constats.preparer(conn)
        conn.rollback()  # par exemple le tout premier POST est rejeté (contenu vide).
        constats.preparer(conn)
        assert existe(conn, schema)


def test_initialiser_une_base_ne_desactive_pas_l_initialisation_d_une_autre():
    with base_isolee() as (premiere, schema1), base_isolee() as (seconde, schema2):
        constats.preparer(premiere)
        constats.preparer(seconde)
        assert existe(premiere, schema1) and existe(seconde, schema2)
