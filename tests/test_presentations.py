"""Composition pure des diapositives à partir des snapshots de rapports."""

import base64
import copy
import importlib
import importlib.util
import json

import pytest

from backend import rapport
from test_exports import donnees


def module_presentation():
    assert importlib.util.find_spec("backend.presentation") is not None, "Le compositeur de présentations doit être disponible."
    return importlib.import_module("backend.presentation")


def snapshot(cote="A"):
    situ, details = donnees()
    return {"cote": cote, "situation": situ, "details": details, "contexte": {}}


def test_une_composition_vide_conserve_la_couverture_les_sources_et_les_limites(monkeypatch):
    p = module_presentation()
    snap = snapshot()

    def image_interdite(*args, **kwargs):
        pytest.fail("Une rubrique décochée ne doit pas produire d’image")

    monkeypatch.setattr(rapport, "carte", image_interdite)
    monkeypatch.setattr(rapport, "schema_poste", image_interdite)
    deck = p.composer("reseau", [snap], [])
    assert deck["slides"][0]["type"] == "couverture"
    assert all(s["section"] in {"couverture", "limites"} for s in deck["slides"])
    texte = json.dumps(deck, ensure_ascii=False)
    for valeur in ("04/01/2027", "Prévisionnel de démonstration", "Prototype pédagogique", "Architecture hypothétique <à valider>"):
        assert valeur in texte
    assert deck["fichier"].endswith(".pptx")


def test_la_synthese_compare_les_valeurs_reelles_et_ne_calcule_pas_un_delta_inconnu():
    p = module_presentation()
    a, b = snapshot("A"), snapshot("B")
    a["situation"]["kpis"]["ouvrages_indisponibles"] = 1
    b["situation"]["kpis"]["ouvrages_indisponibles"] = 3
    a["situation"]["kpis"]["deficit_max_mw"] = None
    b["situation"]["kpis"]["deficit_max_mw"] = 12
    deck = p.composer("comparaison", [b, a], ["synthese"])
    indicateurs = next(s["indicateurs"] for s in deck["slides"] if s["type"] == "indicateurs")
    indispo = next(i for i in indicateurs if i["libelle"] == "Ouvrages indisponibles")
    deficit = next(i for i in indicateurs if "Déficit" in i["libelle"])
    assert (indispo["a"], indispo["b"], indispo["delta"]) == ("1", "3", "+2")
    assert deficit["a"] == "Inconnu" and "delta" not in deficit
    b["situation"]["donnees"]["couvert"] = False
    deck = p.composer("comparaison", [a, b], ["synthese"])
    assert all("delta" not in i for s in deck["slides"] for i in s.get("indicateurs", []))


def test_les_ecarts_des_lignes_se_rapprochent_par_identifiant_et_non_par_position():
    p = module_presentation()
    a, b = snapshot("A"), snapshot("B")
    b["situation"]["lignes"].reverse()
    b["situation"]["lignes"][0]["etat"] = "en_service"
    deck = p.composer("comparaison", [a, b], ["lignes"])
    ecarts = [s for s in deck["slides"] if s["section"] == "lignes" and "Écarts" in s["titre"]]
    assert ecarts
    lignes = [r for s in ecarts for r in s.get("lignes", [])]
    assert len(lignes) == 1
    assert "P1-P2_B" in str(lignes[0]) and "P1-P2_A" not in str(lignes[0])
    assert "En service" in str(lignes[0])
    jointes = [s for s in deck["slides"] if "Comparaison complète" in s["titre"]]
    assert [r[0] for s in jointes for r in s.get("lignes", [])] == ["P1-P2_A", "P1-P2_B"]
    assert "1 identiques" in jointes[0]["sous_titre"]
    assert not any(s["titre"].startswith(("A : État détaillé", "B : État détaillé")) for s in deck["slides"])
    sans_lignes = p.composer("comparaison", [a, b], ["synthese"])
    assert not any("Écarts des lignes" in s["titre"] for s in sans_lignes["slides"])


def test_toutes_les_lignes_de_tableau_sont_paginees_sans_perte():
    p = module_presentation()
    snap = snapshot()
    modele = snap["situation"]["lignes"][0]
    snap["situation"]["lignes"] = [{**modele, "nom": f"Ligne-{i:03d}", "ouvrage": f"L:Ligne-{i:03d}", "id": i} for i in range(47)]
    deck = p.composer("reseau", [snap], ["lignes"])
    tableaux = [s for s in deck["slides"] if s["section"] == "lignes" and s["type"] == "tableau"]
    noms = [r[0] for s in tableaux for r in s["lignes"]]
    assert noms == [f"Ligne-{i:03d}" for i in range(47)]
    assert all(len(s["lignes"]) <= 8 for s in tableaux)
    assert all(s["colonnes"] == rapport.ENTETES["lignes"] for s in tableaux)


def test_les_cellules_tres_longues_sont_reparties_sans_tronquer_leur_texte():
    p = module_presentation()
    snap = snapshot()
    long = "Texte complet à conserver. " * 100 + "FIN DU CONSTAT"
    snap["contexte"] = {"rubriques": {"fiche_selection": {"notes": [], "tableaux": [
        {"entetes": ["Champ", "Valeur"], "lignes": [["Constat", long]], "largeurs": [4, 13]}
    ]}}}
    deck = p.composer("poste", [snap], ["fiche_selection"], {"type": "poste", "nom": "P2"})
    tableaux = [s for s in deck["slides"] if s["type"] == "tableau"]
    assert len(tableaux) > 1
    assert "".join(r[1] for s in tableaux for r in s["lignes"]) == long
    assert max(len(r[1]) for s in tableaux for r in s["lignes"]) <= 300


def test_le_graphique_garde_les_categories_les_inconnus_et_les_seuils_sans_bitmap():
    p = module_presentation()
    snap = snapshot()
    snap["contexte"] = {"rubriques": {"consommation_selection": {
        "notes": ["Profil de référence hors simulation"], "tableaux": [],
        "graphe": {"x": [1, 2, 3], "y": [12, None, 18], "etiquettes": ["S1", "S2", "S3"], "seuils": [{"libelle": "Hiver", "y": 15}], "unite": "MW", "caption": "Consommation réelle fournie"}
    }}}
    deck = p.composer("poste", [snap], ["consommation_selection"], "poste:P2")
    graphe = next(s for s in deck["slides"] if s["type"] == "graphique")
    assert graphe["etiquettes"] == ["S1", "S2", "S3"]
    assert graphe["series"][0]["valeurs"] == [12, None, 18]
    assert graphe["seuils"] == [{"libelle": "Hiver", "valeur": 15}]
    assert "images" not in graphe
    assert "Référence hors simulation" in graphe["sous_titre"]
    json.dumps(deck, allow_nan=False)


def test_les_cartes_comparees_sont_groupees_et_encodees_en_png(monkeypatch):
    p = module_presentation()
    a, b = snapshot("A"), snapshot("B")
    appels = []

    def carte(situ, format_, *, orientation="portrait"):
        appels.append((situ["instant"], format_, orientation))
        return b"\x89PNG\r\n\x1a\nimage"

    monkeypatch.setattr(rapport, "carte", carte)
    deck = p.composer("comparaison", [b, a], ["carte"])
    slide = next(s for s in deck["slides"] if s["section"] == "carte")
    assert slide["type"] == "images" and len(slide["images"]) == 2
    assert slide["images"][0]["legende"].startswith("A")
    assert appels == [(a["situation"]["instant"], "png", "paysage"), (b["situation"]["instant"], "png", "paysage")]
    for image in slide["images"]:
        assert image["donnees"].startswith("data:image/png;base64,")
        assert base64.b64decode(image["donnees"].split(",", 1)[1]).startswith(b"\x89PNG")


def test_le_modele_poste_place_la_fiche_avant_les_autres_rubriques_sans_muter_les_donnees(monkeypatch):
    p = module_presentation()
    snap = snapshot()
    snap["contexte"] = {"rubriques": {"fiche_selection": {"notes": ["Objet sélectionné P2"], "tableaux": []}}}
    avant = copy.deepcopy(snap)
    monkeypatch.setattr(rapport, "carte", lambda *a, **kwargs: b"\x89PNG")
    deck = p.composer("poste", [snap], ["carte", "fiche_selection"], "equipement:JDB:P2:1")
    sections = [s["section"] for s in deck["slides"]]
    assert sections.index("fiche_selection") < sections.index("carte")
    assert "JDB:P2:1" in deck["titre"]
    assert snap == avant


@pytest.mark.parametrize("modele,snaps,selection", [
    ("comparaison", [snapshot()], None),
    ("comparaison", [snapshot(), snapshot()], None),
    ("poste", [snapshot()], "ligne:P1-P2"),
    ("ligne", [snapshot()], "poste:P2"),
    ("ligne", [snapshot()], None),
    ("reseau", [], None),
    ("reseau", [snapshot(), snapshot("B")], None),
    ("invente", [snapshot()], None),
])
def test_une_composition_incompatible_est_refusee(modele, snaps, selection):
    p = module_presentation()
    with pytest.raises(ValueError):
        p.composer(modele, snaps, [], selection)


def test_une_rubrique_sans_ses_donnees_et_une_cle_inconnue_ne_sont_pas_ignorees():
    p = module_presentation()
    for choix in (["fiche_selection"], ["inventee"]):
        with pytest.raises(ValueError):
            p.composer("poste", [snapshot()], choix, "poste:P2")


def test_les_textes_et_cellules_multilignes_sont_repartis_sans_perte():
    p = module_presentation()
    snap = snapshot()
    contenu = "Ligne complète\n" * 40
    snap["contexte"] = {"rubriques": {"fiche_selection": {"notes": [], "tableaux": [
        {"entetes": ["Champ", "Valeur"], "lignes": [["Constat", contenu]], "largeurs": [4, 13]}
    ]}}}
    snap["situation"]["avertissements"] = [contenu]
    deck = p.composer("poste", [snap], ["fiche_selection"], "poste:P2")
    tableaux = [s for s in deck["slides"] if s["type"] == "tableau"]
    assert "".join(r[1] for s in tableaux for r in s["lignes"]) == contenu
    assert all(r[1].count("\n") <= 3 for s in tableaux for r in s["lignes"])
    assert all(sum(len(t) for t in s.get("textes", [])) <= 450 for s in deck["slides"] if s["type"] == "texte")


def test_les_metadonnees_longues_restent_completes_dans_les_notes_et_le_nom_est_sur():
    p = module_presentation()
    snap = snapshot()
    snap["situation"]["donnees"]["libelle"] = "Source détaillée " * 30
    selection = "poste:../../Poste très long " + "référence " * 20
    deck = p.composer("poste", [snap], [], selection)
    assert all(len(s["titre"]) <= 55 and len(s["source"]) <= 170 and len(s["sous_titre"]) <= 180 for s in deck["slides"])
    assert snap["situation"]["donnees"]["libelle"] in " ".join(deck["slides"][0]["notes"])
    assert "/" not in deck["fichier"] and ".." not in deck["fichier"]
    assert len({s["id"] for s in deck["slides"]}) == len(deck["slides"])


def test_le_tableau_joint_conserve_tous_les_transits_et_le_delta_reste_inconnu_hors_couverture():
    p = module_presentation()
    a, b = snapshot("A"), snapshot("B")
    a["situation"]["lignes"][0]["transit_mw"] = -3
    b["situation"]["lignes"][0]["transit_mw"] = 5
    deck = p.composer("comparaison", [a, b], ["lignes"])
    tableaux = [s for s in deck["slides"] if "Comparaison complète" in s["titre"]]
    assert tableaux[0]["colonnes"] == ["Ligne", "État A", "État B", "Transit A (MW)", "Transit B (MW)", "Écart (MW)"]
    assert tableaux[0]["lignes"][0][-3:] == ["-3", "5", "+8"]
    assert tableaux[0]["lignes"][1][-1] == "Inconnu"
    b["situation"]["donnees"]["couvert"] = False
    deck = p.composer("comparaison", [a, b], ["lignes"])
    assert all(r[-1] == "Inconnu" for s in deck["slides"] if "Comparaison complète" in s["titre"] for r in s["lignes"])


def test_les_titres_utilisent_les_reperes_et_precisions_convenus():
    p = module_presentation()
    snap = snapshot()
    snap["contexte"] = {"rubriques": {"fiche_selection": {"notes": ["Objet sélectionné P2"], "tableaux": []}}}
    deck = p.composer("poste", [snap], ["synthese", "fiche_selection"], "poste:P2")
    assert deck["titre"] == "Étude du poste (P2)"
    assert all(" · " not in s["titre"] and " — " not in s["titre"] for s in deck["slides"])
    assert any(s["titre"].startswith("A :") for s in deck["slides"])


def test_les_notes_conservent_exactement_les_modifications_et_restitutions_de_chaque_scenario():
    p = module_presentation()
    a, b = snapshot("A"), snapshot("B")
    a["scenario"] = {
        "instant": "2027-01-04T10:00", "fictifs": ["JDB:P1:1"], "pertes": ["L:P1-P2_A"], "restitues": [],
        "consignations": [{"id": "DJL:P2:P1-P2_A", "debut": "2027-01-04T08:00", "fin": "2027-01-04T18:00", "motif": "Essai A"}],
    }
    b["scenario"] = {
        "instant": "2027-01-04T10:00", "fictifs": [], "pertes": [], "restitues": ["L:P1-P2_A"],
        "consignations": [{"id": "DJL:P2:P1-P2_A", "debut": "2027-01-05T08:00", "fin": "2027-01-05T18:00", "motif": "Essai B"}],
    }
    deck = p.composer("comparaison", [b, a], [])
    couverture = deck["slides"][0]
    for snap in (a, b):
        note = next(n for n in couverture["notes"] if n.startswith(f"Scénario {snap['cote']} (paramètres transmis) : "))
        assert json.loads(note.split(" : ", 1)[1]) == snap["scenario"]
    assert "JDB:P1:1" not in " ".join(couverture["textes"])
    assert "Essai B" not in " ".join(couverture["textes"])
    simple = p.composer("reseau", [a], [])
    assert simple["slides"][0]["sous_titre"] == ""


@pytest.mark.parametrize("selection", ["poste:P2", "equipement:TR:P2:1"])
def test_le_modele_poste_limite_schemas_equipements_chemins_et_secours_au_poste_choisi(monkeypatch, selection):
    p = module_presentation()
    snap = snapshot()
    choisi = snap["details"][0]
    autre = copy.deepcopy(choisi)
    autre["nom"] = "P3"
    autre["reprise"]["poste"] = "P3"
    choisi["reprise"]["options"] = [{"id": "ALT-P2", "libelle": "Option du poste choisi", "reprise_mw": 12, "deficit_mw": 0}]
    autre["reprise"]["options"] = [{"id": "ALT-P3", "libelle": "Option du poste non choisi", "reprise_mw": 12, "deficit_mw": 0}]
    snap["details"].append(autre)
    snap["contexte"] = {"details_postes": [choisi]}
    snap["situation"]["equipements"] = [{"id": "TR:P2:1", "poste": "P2", "type": "transformateur", "libelle": "Transformateur du poste choisi", "etat": "en_service"}]
    dessines = []

    def schema(detail, format_):
        dessines.append(detail["nom"])
        return b"\x89PNG"

    monkeypatch.setattr(rapport, "schema_poste", schema)
    deck = p.composer("poste", [snap], ["schemas", "equipements", "chemins", "options"], selection)
    assert dessines == ["P2"]
    assert "Option du poste choisi" in json.dumps(deck, ensure_ascii=False)
    assert "Option du poste non choisi" not in json.dumps(deck, ensure_ascii=False)
    for slide in deck["slides"]:
        if slide["section"] in {"equipements", "chemins", "options"} and slide["type"] == "tableau":
            assert all(ligne[0] == "P2" for ligne in slide["lignes"])


def test_le_modele_ligne_garde_ses_deux_extremites_et_exclut_les_autres_postes(monkeypatch):
    p = module_presentation()
    snap = snapshot()
    p1 = copy.deepcopy(snap["details"][0])
    p1["nom"] = "P1"
    p3 = copy.deepcopy(snap["details"][0])
    p3["nom"] = "P3"
    snap["details"] += [p1, p3]
    snap["contexte"] = {"details_postes": [p1, snap["details"][0]]}
    dessines = []

    def schema(detail, format_):
        dessines.append(detail["nom"])
        return b"\x89PNG"

    monkeypatch.setattr(rapport, "schema_poste", schema)
    deck = p.composer("ligne", [snap], ["schemas", "equipements", "chemins"], "ligne:P1-P2_A")
    assert dessines == ["P1", "P2"]
    for slide in deck["slides"]:
        if slide["section"] in {"equipements", "chemins"} and slide["type"] == "tableau":
            assert {ligne[0] for ligne in slide["lignes"]} <= {"P1", "P2"}
            assert "extrémités" in slide["titre"]


def test_une_rubrique_globale_explicitement_cochee_reste_globale_dans_le_modele_poste():
    p = module_presentation()
    snap = snapshot()
    globale = {**snap["situation"]["lignes"][0], "nom": "Ligne_globale", "ouvrage": "L:Ligne_globale", "id": 99}
    snap["situation"]["lignes"].append(globale)
    deck = p.composer("poste", [snap], ["lignes"], "poste:P2")
    assert "Ligne_globale" in [ligne[0] for slide in deck["slides"] if slide["type"] == "tableau" for ligne in slide["lignes"]]


def test_les_cartes_de_presentation_sont_horizontales():
    import struct
    p = module_presentation()
    deck = p.composer("reseau", [snapshot()], ["carte"])
    slide = next(s for s in deck["slides"] if s["section"] == "carte")
    image = base64.b64decode(slide["images"][0]["donnees"].split(",", 1)[1])
    largeur, hauteur = struct.unpack(">II", image[16:24])
    assert largeur > 2 * hauteur, "La carte de présentation doit exploiter la largeur de la diapositive"
