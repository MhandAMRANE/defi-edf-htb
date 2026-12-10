"""Exports autonomes construits depuis un seul snapshot TRK, sans base."""

import io
from datetime import datetime
from xml.etree import ElementTree as ET

from docx import Document

from backend import rapport


def donnees():
    secours = {
        "poste": "P2",
        "conso_mw": 12,
        "reprise_mw": None,
        "deficit_mw": None,
        "texte": "Secours inconnu",
    }
    s = {
        "instant": datetime(2027, 1, 4, 10),
        "semaine": 1,
        "saison": "hiver",
        "donnees": {
            "couvert": True,
            "source": "prevision",
            "libelle": "Prévisionnel fictif",
        },
        "conclusion": "sources",
        "fictifs": ["JDB:P1:1"],
        "pertes": [],
        "avertissements": ["Architecture hypothétique <à valider>"],
        "kpis": {
            "ouvrages_indisponibles": 1,
            "postes_sans_alimentation": 1,
            "postes_menaces": 0,
            "deficit_max_mw": None,
            "ouvrages_critiques": 0,
        },
        "message": {
            "niveau": "rouge",
            "situation": "Jeu de barres consigné",
            "probleme": "P2 déconnecté",
            "action": "Vérifier la reprise",
        },
        "indisponibles": [
            {
                "id": "JDB:P1:1",
                "type": "jeu_de_barres",
                "libelle": "Barres P1",
                "poste": "P1",
                "ligne": None,
                "etat": "consigne_fictif",
                "origine": "simulation",
                "motif": "Essai",
                "fin": None,
                "contraintes": [],
            }
        ],
        "lignes": [
            {
                "id": i,
                "ouvrage": f"L:P1-P2_{suffixe}",
                "nom": f"P1-P2_{suffixe}",
                "depart": "P1",
                "arrivee": "P2",
                "etat": "ouverte",
                "ouverte_par": "JDB:P1:1",
                "transit_mw": None,
                "critique": False,
                "contraintes": ["Contrainte fictive <sans injection>"],
                "annotation": None,
            }
            for i, suffixe in [(1, "A"), (2, "B")]
        ],
        "contraintes_actives": [
            {
                "ligne": "P1-P2_A",
                "etat": "ouverte",
                "ouverte_par": "JDB:P1:1",
                "textes": ["Contrainte fictive <sans injection>"],
            }
        ],
        "postes": [
            {
                "nom": nom,
                "lat": lat,
                "lon": 9,
                "statut": etat,
                "menace": False,
                "equipements_indisponibles": ["JDB:P1:1"] if nom == "P1" else [],
            }
            for nom, lat, etat in [
                ("P1", 42, "alimente"),
                ("P2", 42.2, "sans_alimentation"),
            ]
        ],
        "risques": [],
        "coupes": [secours],
    }
    detail = {
        "nom": "P2",
        "couvert": True,
        "alimente": False,
        "reprise": secours,
        "hypothese": "Sous-schéma généré, hypothèse à valider.",
        "chemins": {"nombre": 0, "chemins": []},
        "schema": {
            "jeux_de_barres": [
                {
                    "id": "JDB:P2:1",
                    "libelle": "Barres P2",
                    "etat": "en_service",
                    "sous_tension": False,
                }
            ],
            "couplage": None,
            "departs": [
                {
                    "ligne": "P1-P2_A",
                    "vers": "P1",
                    "jeu_de_barres": "JDB:P2:1",
                    "disjoncteur": {"id": "DJL:P2:A", "etat": "en_service"},
                    "etat_ligne": "ouverte",
                }
            ],
            "transformateurs": [
                {
                    "id": "TR:P2:1",
                    "puissance_mva": 20,
                    "jeu_de_barres": "JDB:P2:1",
                    "disjoncteur": {"id": "DJT:P2:1", "etat": "en_service"},
                    "en_service": False,
                }
            ],
        },
    }
    return s, [detail]


def texte_word(data):
    d = Document(io.BytesIO(data))
    return " ".join(p.text for p in d.paragraphs) + " ".join(
        c.text for t in d.tables for r in t.rows for c in r.cells
    ), d


def test_html_et_word_incluent_contrainte_effective_schema_et_etats():
    s, details = donnees()
    h = rapport.en_html(s, details)
    w, d = texte_word(rapport.en_word(s, details))
    for texte in [
        "Contrainte fictive",
        "Sous-schémas",
        "P2",
        "DJL:P2:A",
        "JDB:P1:1",
        "Chemins restants",
        "Inconnu",
    ]:
        assert texte in h
        assert texte in w
    assert "&lt;sans injection&gt;" in h
    assert "<sans injection>" not in h
    assert len(d.inline_shapes) >= 2


def test_svg_et_png_utilisent_le_meme_schema_de_poste():
    _, details = donnees()
    svg = rapport.schema_poste(details[0], "svg")
    ET.fromstring(svg)
    assert b"DJL:P2:A" in svg
    assert b"TR:P2:1" in svg
    assert rapport.schema_poste(details[0], "png").startswith(b"\x89PNG")


def test_le_svg_conserve_deux_circuits_distincts():
    s, _ = donnees()
    svg = ET.fromstring(rapport.carte(s, "svg"))
    identifiants = {element.get("id") for element in svg.iter()}
    assert {"L:P1-P2_A", "L:P1-P2_B"} <= identifiants


def test_les_postes_touches_incluent_les_extremites_des_lignes_ouvertes():
    s, _ = donnees()
    assert rapport.postes_concernes(s) == ["P1", "P2"]


def test_les_alternatives_fictives_gardent_leur_classement_dans_les_deux_rapports():
    s, details = donnees()
    options = [
        {
            "id": "ALT-B",
            "libelle": "Alternative mobile",
            "reprise_mw": 12,
            "deficit_mw": 0,
        },
        {
            "id": "ALT-A",
            "libelle": "Reprise partielle",
            "reprise_mw": 7,
            "deficit_mw": 5,
        },
    ]
    details[0]["reprise"]["options"] = options
    s["coupes"][0]["options"] = options
    h = rapport.en_html(s, details)
    w, _ = texte_word(rapport.en_word(s, details))
    for texte in [h, w]:
        assert "Alternatives de secours fictives" in texte
        assert texte.index("Alternative mobile") < texte.index("Reprise partielle")
        assert "Déficit résiduel" in texte
        assert texte.count("Alternative mobile") == 1
        assert "données anonymisées" not in texte.lower()
