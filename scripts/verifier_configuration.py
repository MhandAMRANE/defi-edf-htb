"""Valide les fichiers JSON et, sur demande, leurs références en base."""

import argparse
import os

from backend import modele
from commun.db import get_engine


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", help="Fichier référentiel, équivalent à HTB_CONFIG")
    parser.add_argument(
        "--parametres", help="Règles du modèle, équivalent à HTB_PARAMETRES"
    )
    parser.add_argument(
        "--base",
        action="store_true",
        help="Vérifier le graphe contre les données importées",
    )
    args = parser.parse_args()
    if args.config:
        os.environ["HTB_CONFIG"] = args.config
    if args.parametres:
        os.environ["HTB_PARAMETRES"] = args.parametres
    try:
        params = modele.lire_parametres()
        if args.base:
            with get_engine().connect() as conn:
                topo = modele.charger(conn, params)
            print(
                f"Configuration valide : {len(topo.postes)} postes, {len(topo.ouvrages)} ouvrages."
            )
        else:
            print("Fichiers de configuration valides.")
    except (OSError, ValueError, TypeError, KeyError) as erreur:
        parser.exit(1, f"Configuration invalide : {erreur}\n")


if __name__ == "__main__":
    main()
