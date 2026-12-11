"""Crée un fichier d'environnement local sans écraser un fichier existant."""

import argparse
import os
from pathlib import Path
import secrets

RACINE = Path(__file__).resolve().parent.parent


def creer_configuration(profil, sortie, port_api=8020, port_base=55439):
    if profil not in {"demo", "reference"}:
        raise ValueError("Profil attendu : demo ou reference")
    if not all(1 <= p <= 65535 for p in (port_api, port_base)) or port_api == port_base:
        raise ValueError("Choisir deux ports distincts entre 1 et 65535")
    contenu = {
        "POSTGRES_USER": "htb",
        "POSTGRES_PASSWORD": secrets.token_urlsafe(24),
        "POSTGRES_DB": f"htb_{profil}",
        "POSTGRES_HOST": "localhost",
        "POSTGRES_PORT": str(port_base),
        "API_PORT": str(port_api),
        "CORS_ORIGINS": f"http://localhost:{port_api},http://127.0.0.1:{port_api}",
        "HTB_CONFIG": f"config/{'demo' if profil == 'demo' else 'reseau'}.json",
        "HTB_PARAMETRES": "config/parametres.json",
    }
    # O_EXCL empêche aussi l'écrasement d'un lien symbolique ou une course entre deux lancements.
    fd = os.open(sortie, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fichier:
        fichier.write("# Configuration locale : ne pas publier ce fichier.\n")
        fichier.write("\n".join(f"{cle}={valeur}" for cle, valeur in contenu.items()) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profil", choices=["demo", "reference"], required=True)
    parser.add_argument("--port-api", type=int, default=8020)
    parser.add_argument("--port-base", type=int, default=55439)
    parser.add_argument("--sortie", type=Path, help="Chemin du fichier à créer")
    args = parser.parse_args()
    sortie = args.sortie or RACINE / f".env.{args.profil}"
    try:
        creer_configuration(args.profil, sortie, args.port_api, args.port_base)
    except FileExistsError:
        parser.exit(1, f"Fichier déjà présent : {sortie}. Aucune modification.\n")
    except (OSError, ValueError) as erreur:
        parser.exit(1, f"Configuration non créée : {erreur}\n")
    print(f"Configuration créée : {sortie}")
    print(f"Application : http://localhost:{args.port_api}/app/")
    print("Mot de passe créé localement. Aucune base modifiée.")


if __name__ == "__main__":
    main()
