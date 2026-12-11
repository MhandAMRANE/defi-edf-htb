"""L'archive locale doit garder les dates, les inconnus et la source commune."""

from datetime import date, datetime
import gzip
import json

import pytest
from backend import meteo_horaire as m, meteo_locale as locale


@pytest.fixture
def archive(tmp_path, monkeypatch):
    p = tmp_path / 'meteo.json.gz'
    data = {'source': 'Observations horaires Météo-France', 'url': 'https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires',
            'stations': [{'id': 'station', 'nom': 'Station publique', 'lat': 41.5, 'lon': 9.2}],
            'heures': {'2025010906': [[0, 12.5, 86.4, 17]], '2025010907': [[0, 13.0, None, None]]}}
    with gzip.open(p, 'wt', encoding='utf-8') as f:
        json.dump(data, f)
    monkeypatch.setattr(locale, 'FICHIER', p)
    locale._archive.cache_clear()
    locale._voisins.cache_clear()
    locale.lire.cache_clear()
    yield data
    locale._archive.cache_clear()
    locale._voisins.cache_clear()
    locale.lire.cache_clear()


def lire(jour):
    return locale.lire(jour, (41.5, 41.6), (9.2, 9.3), tuple(m._heures(jour)))


def test_heure_utc_convertie_et_conditions_identiques_a_la_station(archive):
    jour = date(2025, 1, 9)
    r = lire(jour)
    assert r['fournisseur'] == 'meteo_france'
    grille = m.grille_pour_instant(r, datetime(2025, 1, 9, 7))
    assert m.conditions_au_point(grille, 41.5, 9.2) == {
        'temperature_c': 12.5, 'rafale_kmh': 86.4, 'orage': True, 'neige': False, 'verglas': False,
    }


def test_absences_non_remplacees_par_une_autre_heure_ou_un_zero(archive):
    r = lire(date(2025, 1, 9))
    assert m.grille_pour_instant(r, datetime(2025, 1, 9, 6)) is None
    grille = m.grille_pour_instant(r, datetime(2025, 1, 9, 8))
    assert m.conditions_au_point(grille, 41.5, 9.2)['rafale_kmh'] is None
    assert m.conditions_au_point(grille, 41.5, 9.2)['orage'] is None
    assert lire(date(2027, 3, 1)) is None


def test_carte_et_recherche_utilisent_la_meme_archive_sans_reseau(archive, monkeypatch):
    def reseau_interdit(*args, **kwargs):
        pytest.fail('Une journée embarquée ne doit pas nécessiter de requête Internet.')
    monkeypatch.setattr(m, 'urlopen', reseau_interdit)
    service = m.ServiceMeteoHoraire(lambda: date(2026, 12, 11), lecteur_local=lire)
    jour = date(2025, 1, 9)
    carte = service.lire(jour)
    recherche = service.lire_jours_au_point([jour], 41.5, 9.2)[jour]
    assert carte == recherche and recherche['source'] == archive['source']


def test_pas_d_extrapolation_a_plus_de_cent_kilometres(archive):
    r = locale.lire(date(2025, 1, 9), (43.8, 44.0), (12.0, 12.5), tuple(m._heures(date(2025, 1, 9))))
    assert all(v is None for heure in r['grille']['temperatures'] for v in heure)


def test_date_initiale_historique_couvre_les_vingt_quatre_heures_locales():
    jour = date(2025, 1, 1)
    r = m._lire_locale(jour)
    assert r is not None and r['fournisseur'] == 'meteo_france'
    for heure in range(24):
        grille = m.grille_pour_instant(r, datetime(2025, 1, 1, heure))
        assert grille is not None, f'Observation absente à {heure:02d}:00 Europe/Paris'
        conditions = m.conditions_au_point(grille, 41.5, 9.2)
        assert all(v is not None for v in conditions.values())
