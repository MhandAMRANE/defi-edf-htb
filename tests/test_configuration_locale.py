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
