"""Les erreurs de composition doivent être rejetées avant d’accéder à la base."""
import pytest
from fastapi.testclient import TestClient
from backend import main

@pytest.fixture
def client(monkeypatch):
    class BaseInterdite:
        def connect(self):
            pytest.fail('Les entrées doivent être validées avant la connexion')
    monkeypatch.setattr(main,'engine',BaseInterdite())
    return TestClient(main.app)

def demande(**options):
    return {'modele':'reseau','a':{'instant':'2027-01-04T10:00'},'sections':['synthese'],**options}

@pytest.mark.parametrize('options',[
    {'modele':'inconnu'},
    {'modele':'comparaison'},
    {'modele':'ligne'},
    {'modele':'poste','sel':'ligne:A'},
    {'sections':['inconnue']},
    {'sections':['transit_selection'],'sel':'poste:P1'},
    {'a':{'instant':'2027-02-31T10:00'}},
    {'a':{'instant':'2027-01-04T10:00Z'}},
    {'a':{'instant':'2027-01-04T10:00','consignations':[{'id':'A','debut':'2027-01-05T10:00','fin':'2027-01-04T10:00'}]}},
    {'a':{'instant':'2027-01-04T10:00','restitues':['A'*101]}},
    {'cote':'b'},
    {'focus':'DJ:P1'},
    {'sections':['planning']},
])
def test_une_demande_invalide_ne_lit_pas_la_base(client,options):
    reponse=client.post('/presentation',json=demande(**options))
    assert reponse.status_code in (400,422)
