"""Libellés système à jour lors de la relecture des simulations anciennes."""

import json
from datetime import datetime
from types import SimpleNamespace

import pytest

from backend import constats, main, visualisation
from backend.presentation_requete import ConsignationPresentation


@pytest.mark.parametrize("modele,options", [
    (visualisation.Consignation, {}),
    (main.Consignation, {"type": "ligne"}),
    (main.ConsignationDatee, {}),
    (ConsignationPresentation, {}),
])
def test_une_ancienne_consignation_reprend_le_libelle_systeme_courant(modele, options):
    parametres = {"id": "L:P1-P2", "debut": datetime(2027, 1, 4, 8), "fin": datetime(2027, 1, 4, 18), **options}
    assert modele(**parametres, motif="Consignation fictive").motif == "Consignation simulée"
    texte_libre = "Consignation fictive personnalisée par l’auteur"
    assert modele(**parametres, motif=texte_libre).motif == texte_libre


@pytest.mark.parametrize("json_stocke", [False, True])
def test_un_constat_ancien_ne_republie_pas_un_ancien_motif_systeme(json_stocke):
    scenario = {"consignations": [{"id": "L:P1-P2", "motif": "Consignation fictive"},
                                  {"id": "L:P2-P3", "motif": "Texte libre de l’auteur"}]}
    row = SimpleNamespace(_mapping={"id": 1, "scenario": json.dumps(scenario) if json_stocke else scenario,
                                    "texte": "Compte rendu conservé"})

    class BaseLecture:
        def execute(self, query, params):
            assert str(query).startswith("SELECT ")
            return SimpleNamespace(one_or_none=lambda: row)

    resultat = constats.lire(BaseLecture(), 1)
    assert resultat["scenario"]["consignations"][0]["motif"] == "Consignation simulée"
    assert resultat["scenario"]["consignations"][1]["motif"] == "Texte libre de l’auteur"
    assert scenario["consignations"][0]["motif"] == "Consignation fictive"
    assert resultat["texte"] == "Compte rendu conservé"


def test_les_schemas_api_proposent_le_libelle_de_simulation_courant():
    schemas = main.app.openapi()["components"]["schemas"]
    motifs = [schema["properties"]["motif"] for schema in schemas.values() if "motif" in schema.get("properties", {})]
    assert motifs
    assert all(motif.get("default") == "Consignation simulée" for motif in motifs)
