import importlib.util
from pathlib import Path
import stat
import pytest

spec = importlib.util.spec_from_file_location('configuration_locale', Path(__file__).resolve().parents[1] / 'scripts/configurer.py')
configuration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(configuration)


def test_configuration_demo_cree_un_secret_local_et_les_bons_ports(tmp_path):
    fichier = tmp_path / '.env.demo'
    configuration.creer_configuration('demo', fichier, 18020, 55449)
    valeurs = dict(l.split('=', 1) for l in fichier.read_text().splitlines() if not l.startswith('#'))
    assert valeurs['API_PORT'] == '18020'
    assert valeurs['POSTGRES_PORT'] == '55449'
    assert valeurs['HTB_CONFIG'] == 'config/demo.json'
    assert valeurs['POSTGRES_DB'] == 'htb_demo'
    assert len(valeurs['POSTGRES_PASSWORD']) >= 24
    assert stat.S_IMODE(fichier.stat().st_mode) == 0o600


def test_configuration_necrase_jamais_un_fichier_existant(tmp_path):
    fichier = tmp_path / '.env.reference'
    fichier.write_text('configuration à conserver')
    with pytest.raises(FileExistsError):
        configuration.creer_configuration('reference', fichier)
    assert fichier.read_text() == 'configuration à conserver'


def test_configuration_refuse_des_ports_invalides_avant_creation(tmp_path):
    for api, base in [(0, 5432), (8020, 65536), (8020, 8020)]:
        fichier = tmp_path / '.env.demo'
        with pytest.raises(ValueError):
            configuration.creer_configuration('demo', fichier, api, base)
        assert not fichier.exists()


def test_une_variable_de_complements_vide_garde_le_fichier_par_defaut():
    import os
    import subprocess
    import sys

    racine = Path(__file__).resolve().parents[1]
    chemin = subprocess.check_output(
        [sys.executable, '-c', 'from ingestion.importer_edf import COMPLEMENTS; print(COMPLEMENTS)'],
        cwd=racine, env={**os.environ, 'HTB_COMPLEMENTS': ''}, text=True,
    ).strip()
    assert Path(chemin).is_file(), 'Une variable vide doit conserver le fichier de compléments par défaut'


def test_compose_transmet_le_chemin_des_complements_a_limport():
    import json
    import os
    import shutil
    import subprocess

    if not shutil.which('docker'):
        pytest.skip('Docker Compose est nécessaire pour vérifier son paramétrage')
    racine = Path(__file__).resolve().parents[1]
    env = {**os.environ, 'POSTGRES_USER': 'test', 'POSTGRES_PASSWORD': 'fictif',
           'POSTGRES_DB': 'test', 'HTB_COMPLEMENTS': 'config/complements-audit.local.json'}
    resultat = subprocess.run(
        ['docker', 'compose', '--env-file', os.devnull, 'config', '--format', 'json'],
        cwd=racine, env=env, text=True, capture_output=True, check=True,
    )
    variables = json.loads(resultat.stdout)['services']['api']['environment']
    assert variables.get('HTB_COMPLEMENTS') == env['HTB_COMPLEMENTS']
