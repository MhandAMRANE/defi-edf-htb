"""Exports autonomes construits depuis un seul snapshot TRK, sans base."""

import io
import re
from datetime import datetime
from xml.etree import ElementTree as ET

from docx import Document

from backend import rapport

import pytest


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
            "libelle": "Prévisionnel de démonstration",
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
                "contraintes": ["Contrainte de démonstration <sans injection>"],
                "annotation": None,
            }
            for i, suffixe in [(1, "A"), (2, "B")]
        ],
        "contraintes_actives": [
            {
                "ligne": "P1-P2_A",
                "etat": "ouverte",
                "ouverte_par": "JDB:P1:1",
                "textes": ["Contrainte de démonstration <sans injection>"],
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
        "Contrainte de démonstration",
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
        assert "Alternatives de secours simulées" in texte
        assert not re.search(r"\bficti(?:f|fs|ve|ves)\b", texte, re.IGNORECASE)
        assert texte.index("Alternative mobile") < texte.index("Reprise partielle")
        assert "Déficit résiduel" in texte
        assert texte.count("Alternative mobile") == 1
        assert "données anonymisées" not in texte.lower()


@pytest.mark.parametrize("format_", ["html", "word"])
def test_une_composition_ninclut_que_les_rubriques_choisies_et_dans_lordre_du_document(format_, monkeypatch):
    s, details = donnees()

    def image_interdite(*args, **kwargs):
        pytest.fail("Une rubrique décochée ne doit pas générer d’image")

    monkeypatch.setattr(rapport, "carte", image_interdite)
    monkeypatch.setattr(rapport, "schema_poste", image_interdite)
    if format_ == "html":
        texte = rapport.en_html(s, details, sections=["lignes", "contraintes", "lignes"])
        assert re.findall(r'<section class="rapport-section" id="([^"]+)"', texte) == ["contraintes", "lignes"]
    else:
        texte, document = texte_word(rapport.en_word(s, details, sections=["lignes", "contraintes", "lignes"]))
        assert len(document.tables) == 2
        assert not document.inline_shapes
    assert texte.index("Contraintes actives et annotations") < texte.index("État détaillé des lignes")
    assert "Contrainte de démonstration" in texte
    assert "Chemins restants" not in texte
    assert "Alternatives de secours simulées — à valider" not in texte
    assert "Sous-schémas des postes concernés" not in texte


@pytest.mark.parametrize("format_", ["html", "word"])
def test_une_composition_vide_conserve_la_date_la_provenance_et_les_limites(format_, monkeypatch):
    s, details = donnees()

    def image_interdite(*args, **kwargs):
        pytest.fail("Une composition vide ne doit pas générer d’image")

    monkeypatch.setattr(rapport, "carte", image_interdite)
    monkeypatch.setattr(rapport, "schema_poste", image_interdite)
    if format_ == "html":
        texte = rapport.en_html(s, details, sections=[])
        assert '<section class="rapport-section"' not in texte
        assert "&lt;à valider&gt;" in texte
    else:
        texte, document = texte_word(rapport.en_word(s, details, sections=[]))
        assert not document.tables
        assert not document.inline_shapes
    for obligatoire in ["04/01/2027", "Prévisionnel de démonstration", "Prototype pédagogique", "Architecture hypothétique"]:
        assert obligatoire in texte
    assert "Jeu de barres consigné" not in texte
    assert "Contrainte de démonstration" not in texte


@pytest.mark.parametrize("format_", ["html", "word"])
def test_les_transits_choisis_sans_mesure_restent_explicitement_indisponibles(format_):
    s, details = donnees()
    texte = rapport.en_html(s, details, sections=["transits"]) if format_ == "html" else texte_word(rapport.en_word(s, details, sections=["transits"]))[0]
    assert "Transits à cet instant (historique)" in texte
    assert "Aucune mesure de transit disponible à cet instant." in texte


@pytest.mark.parametrize("format_", ["html", "word"])
def test_hors_couverture_ne_devient_pas_une_absence_de_contrainte(format_):
    s, details = donnees()
    s["donnees"]["couvert"] = False
    texte = rapport.en_html(s, details, sections=["contraintes"]) if format_ == "html" else texte_word(rapport.en_word(s, details, sections=["contraintes"]))[0]
    assert "Non déterminé : hors couverture." in texte
    assert "Données hors couverture" in texte


def test_une_cle_de_rubrique_inconnue_est_refusee():
    s, details = donnees()
    for rendre in (rapport.en_html, rapport.en_word):
        with pytest.raises(ValueError, match="inconnue"):
            rendre(s, details, sections=["inventee"])


def test_les_tableaux_word_tiennent_dans_la_page_et_repetent_leur_entete():
    from docx.oxml.ns import qn
    from docx.shared import Cm

    s, details = donnees()
    _, doc = texte_word(rapport.en_word(s, details, sections=["indispo", "contraintes", "lignes", "equipements", "chemins"]))
    largeur_page = doc.sections[0].page_width - doc.sections[0].left_margin - doc.sections[0].right_margin
    for tableau in doc.tables:
        assert abs(sum(colonne.width for colonne in tableau.columns) - largeur_page) < Cm(0.01)
        assert tableau.rows[0]._tr.find("w:trPr/w:tblHeader", tableau.rows[0]._tr.nsmap) is not None
        for ligne in tableau.rows[1:]:
            assert ligne._tr.find("w:trPr/w:cantSplit", ligne._tr.nsmap) is not None
    assert doc.sections[0].footer._element.find(f".//{qn('w:fldSimple')}").get(qn("w:instr")) == "PAGE"


def test_le_paysage_tourne_le_reseau_en_gardant_les_libelles_debout():
    s, _ = donnees()
    avant = [(p["lon"], p["lat"]) for p in s["postes"]]
    svg = ET.fromstring(rapport.carte(s, "svg", orientation="paysage"))
    textes = {t.text: t for t in svg.iter("{http://www.w3.org/2000/svg}text")}
    sud, nord = textes["P1"], textes["P2"]
    assert float(sud.get("x")) < float(nord.get("x"))
    assert abs(float(sud.get("y")) - float(nord.get("y"))) < 0.01
    for t in textes.values():
        rotations = re.findall(r"rotate\(([-\d.]+)", t.get("transform", ""))
        assert all(float(angle) == 0 for angle in rotations), t.attrib
    assert [(p["lon"], p["lat"]) for p in s["postes"]] == avant
    # Le format portrait reste le défaut des rapports et des exports existants.
    portrait = ET.fromstring(rapport.carte(s, "svg"))
    assert float(portrait.get("height").removesuffix("pt")) > float(portrait.get("width").removesuffix("pt"))


def test_les_libelles_du_schema_gardent_un_espace_entre_colonnes():
    from matplotlib.backends.backend_agg import RendererAgg
    from matplotlib.font_manager import FontProperties

    _, details = donnees()
    detail = details[0]
    detail['nom'] = 'Poste02'
    schema = detail['schema']
    barre = schema['jeux_de_barres'][0]['id']
    schema['departs'] = [
        {'ligne': nom, 'vers': 'Poste01', 'jeu_de_barres': barre,
         'disjoncteur': {'id': f'DJL:Poste02:{nom}', 'etat': 'en_service'}, 'etat_ligne': 'en_service'}
        for nom in ['Poste01-Poste02_A', 'Poste01-Poste02_B', 'Poste02-Poste03', 'Poste04-Poste02']
    ]
    schema['transformateurs'] = [
        {'id': f'TR:Poste02:{i}', 'puissance_mva': 36, 'jeu_de_barres': barre,
         'disjoncteur': {'id': f'DJT:Poste02:{i}', 'etat': 'en_service'}, 'en_service': True}
        for i in [1, 2]
    ]
    svg = ET.fromstring(rapport.schema_poste(detail, 'svg'))
    rendu = RendererAgg(1000, 1000, 72)
    lignes = {}
    for element in svg.iter('{http://www.w3.org/2000/svg}text'):
        texte = element.text or ''
        style = element.get('style', '')
        taille = float(re.search(r'font-size: ([\d.]+)px', style).group(1))
        if taille != 7 or texte.startswith(('Sous-schéma', 'Carré plein', 'JDB:')):
            continue
        translation = re.search(r'translate\(([\d.]+) ([\d.]+)\)', element.get('transform', ''))
        if translation:
            x, y = map(float, translation.groups())
        else:
            x, y = float(element.get('x')), float(element.get('y'))
        largeur, _, _ = rendu.get_text_width_height_descent(texte, FontProperties(size=taille), False)
        if 'text-anchor: middle' in style:
            x -= largeur / 2
        lignes.setdefault(round(y, 3), []).append((x, x + largeur, texte))
    for libelles in lignes.values():
        libelles.sort()
        for gauche, droite in zip(libelles, libelles[1:]):
            assert droite[0] - gauche[1] >= 6, f'Libellés trop proches : {gauche[2]} / {droite[2]}'
