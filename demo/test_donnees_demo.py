"""Contrôles du jeu synthétique, exécutables sans PostgreSQL."""

import json
import os
from pathlib import Path
import subprocess
import sys


RACINE = Path(__file__).resolve().parents[1]


def test_le_jeu_complet_peut_etre_verifie_sans_connexion_base():
    resultat = subprocess.run(
        [sys.executable, "-m", "scripts.demo", "--verifier-seulement"],
        cwd=RACINE,
        env={**os.environ, "DATABASE_URL": "postgresql+psycopg2://inaccessible@127.0.0.1:1/inexistante"},
        capture_output=True,
        text=True,
        check=False,
    )
    assert resultat.returncode == 0, resultat.stderr
    bilan = json.loads(resultat.stdout)
    assert bilan["postes"] == 5
    assert bilan["lignes"] == 6
    assert bilan["transits"] == 6 * 365 * 24
    assert bilan["consommations"] == 5 * 53


def test_les_reperes_de_la_demonstration_restent_stables():
    from scripts.demo import preparer_demo

    jeu = preparer_demo()
    assert [p["nom"] for p in jeu["postes"]] == [f"Poste{i:02}" for i in range(1, 6)]
    mesure = next(t for t in jeu["transits"] if t["ligne"] == "Poste01-Poste02_A" and t["instant"].isoformat() == "2025-01-04T10:00:00")
    assert mesure["mw"] == 13
    assert next(c["mw"] for c in jeu["consommations"] if c["poste"] == "Poste03" and c["semaine"] == 1) == 20
    chantier = next(e for e in jeu["evenements"] if e["ligne"] == "Poste01-Poste02_A" and e["source"] == "prevision")
    assert chantier["debut"].isoformat() == "2027-01-04T08:00:00"
    assert chantier["fin"].isoformat() == "2027-01-04T18:00:00"


def test_profils_et_evenements_sont_coherents():
    from scripts.demo import preparer_demo

    jeu = preparer_demo()
    assert len({(t["ligne"], t["instant"]) for t in jeu["transits"]}) == len(jeu["transits"])
    assert all(t["mw"] >= 0 for t in jeu["transits"])
    assert len({t["mw"] for t in jeu["transits"] if t["ligne"] == "Poste01-Poste02_A"}) > 24
    assert all(e["fin"] > e["debut"] for e in jeu["evenements"])
    for evenement in jeu["evenements"]:
        for mesure in jeu["transits"]:
            if evenement["source"] == "historique" and mesure["ligne"] == evenement["ligne"] and evenement["debut"] <= mesure["instant"] < evenement["fin"]:
                assert mesure["mw"] == 0
