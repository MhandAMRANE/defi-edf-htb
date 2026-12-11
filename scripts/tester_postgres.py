"""Lance les tests sur un PostgreSQL temporaire, puis supprime ce conteneur."""

import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import uuid

RACINE = Path(__file__).resolve().parent.parent


def main():
    nom = 'htb-test-' + uuid.uuid4().hex[:10]
    mot_de_passe = secrets.token_urlsafe(24)
    cree = False
    try:
        subprocess.run(['docker', 'run', '--name', nom, '-d', '-e', 'POSTGRES_USER=htb', '-e', f'POSTGRES_PASSWORD={mot_de_passe}', '-e', 'POSTGRES_DB=htb_test', '-p', '127.0.0.1::5432', 'postgis/postgis:16-3.4'], check=True, stdout=subprocess.DEVNULL)
        cree = True
        # L'initialisation utilise d'abord un serveur temporaire sur socket Unix.
        # Le serveur TCP n'est prêt qu'après cette phase.
        for _ in range(60):
            pret = subprocess.run(['docker', 'exec', nom, 'pg_isready', '-h', '127.0.0.1', '-U', 'htb', '-d', 'htb_test'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if pret.returncode == 0:
                break
            time.sleep(1)
        else:
            print('PostgreSQL ne répond pas après 60 secondes.', file=sys.stderr)
            return 1
        adresse = subprocess.check_output(['docker', 'port', nom, '5432/tcp'], text=True).strip()
        url = f'postgresql+psycopg2://htb:{mot_de_passe}@{adresse}/htb_test'
        env = {**os.environ, 'DATABASE_URL': url, 'TEST_DATABASE_URL': url, 'HTB_CONFIG': 'config/demo.json', 'HTB_PARAMETRES': 'config/parametres.json', 'HTB_COMPLEMENTS': 'config/postes_complements.json'}
        print('Tests sur une base temporaire dédiée.', flush=True)
        arguments = sys.argv[1:] or ['-q', '--tb=short', 'tests', 'demo/test_donnees_demo.py']
        return subprocess.run([sys.executable, '-m', 'pytest', *arguments], cwd=RACINE, env=env).returncode
    finally:
        if cree:
            subprocess.run(['docker', 'rm', '-f', nom], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print('Conteneur de test supprimé.', flush=True)


if __name__ == '__main__':
    raise SystemExit(main())
