"""Manifeste de présentation partagé par l’aperçu et l’export PowerPoint.

Aucune lecture de base ni écriture de fichier : les seules images produites sont
les cartes et sous-schémas effectivement cochés. Tableaux et séries restent des
données éditables pour le client PowerPoint.
"""

import base64
import json
import math
import re
import unicodedata
from datetime import datetime
from numbers import Real

from backend.contingences import configuration_lignes

from backend import rapport, rapport_contexte


TITRES_MODELES = {
    "reseau": "Situation du réseau HTB Corse",
    "ligne": "Dossier de la ligne",
    "poste": "Étude du poste",
    "comparaison": "Comparaison des situations A / B",
}
ORDRES = {
    "reseau": ("synthese", "carte", "indispo", "coupes", "alertes", "contraintes", "options", "lignes", "equipements", "schemas"),
    "ligne": ("fiche_selection", "transit_selection", "disponibilite_selection", "historique_selection", "contraintes", "schemas", "synthese", "carte"),
    "poste": ("fiche_selection", "consommation_selection", "chemins", "options", "schemas", "equipements", "synthese", "carte"),
    "comparaison": ("synthese", "carte", "lignes", "equipements", "coupes", "alertes", "indispo", "contraintes", "options", "schemas"),
}
TITRES_SECTIONS = {
    **rapport.SECTIONS,
    "alertes": "Exposition à une perte supplémentaire",
    "options": "Alternatives de secours (à valider)",
    "schemas": "Sous-schémas des postes",
    "transits": "Transits historiques à l’instant choisi",
    "consommation_selection": "Consommation du poste sélectionné",
    "transit_selection": "Transit de la ligne sélectionnée",
    "disponibilite_selection": "Disponibilité de la ligne sélectionnée",
    "historique_selection": "Historique de la ligne sélectionnée",
}
INDICATEURS = (
    ("Ouvrages indisponibles", "ouvrages_indisponibles"),
    ("Postes sans alimentation", "postes_sans_alimentation"),
    ("Postes nouvellement exposés", "postes_menaces"),
    ("Déficit de secours max (MW)", "deficit_max_mw"),
)
MAX_TEXTE = 450
MAX_LIGNES_TABLEAU = 6
BUDGET_TABLEAU = 9


def _date(valeur):
    if isinstance(valeur, str):
        valeur = datetime.fromisoformat(valeur)
    return valeur


def _nombre(valeur):
    if valeur is None or isinstance(valeur, Real) and not math.isfinite(valeur):
        return "Inconnu"
    if isinstance(valeur, Real) and not isinstance(valeur, bool):
        return f"{valeur:g}".replace(".", ",")
    return str(valeur)


def _numerique(valeur):
    return isinstance(valeur, Real) and not isinstance(valeur, bool) and math.isfinite(valeur)


def _selection(selection, snapshots):
    if selection is None:
        selection = (snapshots[0].get("contexte") or {}).get("selection") if snapshots else None
    if isinstance(selection, str):
        type_, sep, nom = selection.partition(":")
        if not sep:
            raise ValueError("La sélection doit préciser son type et sa référence.")
        selection = {"type": type_, "nom": nom}
    if selection is not None and (not isinstance(selection, dict) or selection.get("type") not in {"poste", "ligne", "equipement"} or not selection.get("nom")):
        raise ValueError("Sélection de présentation invalide.")
    return selection


def _source(snapshot):
    situ = snapshot["situation"]
    date = _date(situ["instant"])
    return f"{snapshot['cote']} · {date:%d/%m/%Y %H:%M} (Europe/Paris) · {situ['donnees']['libelle']}"


def _couverture(snapshot):
    return "Date couverte" if snapshot["situation"]["donnees"]["couvert"] else "Données hors couverture : état non déterminé"


def _decouper(texte, limite, max_lignes=None):
    """Fragments concaténables : aucun caractère de la donnée n’est supprimé."""
    texte = str(texte)
    morceaux = []
    while len(texte) > limite or max_lignes is not None and texte.count("\n") >= max_lignes:
        retours = [m.end() for m in re.finditer("\n", texte[:limite + 1])]
        if max_lignes is not None and len(retours) >= max_lignes:
            coupure = retours[max_lignes - 1]
        else:
            coupure = max(texte.rfind(" ", 0, limite + 1), texte.rfind("\n", 0, limite + 1)) + 1
            if coupure < limite // 2:
                coupure = min(limite, len(texte))
        morceaux.append(texte[:coupure])
        texte = texte[coupure:]
    if texte or not morceaux:
        morceaux.append(texte)
    return morceaux


def _borner_visible(texte, limite, notes, libelle):
    texte = str(texte)
    if len(texte) <= limite:
        return texte
    notes.append(f"{libelle} : {texte}")
    return texte[:limite - 1].rstrip() + "…"


def _png(contenu):
    return "data:image/png;base64," + base64.b64encode(contenu).decode("ascii")


def _etat(ligne, snapshot):
    if ligne is None:
        return "Absent de cette situation"
    if not snapshot["situation"]["donnees"]["couvert"]:
        return "Inconnu (hors couverture)"
    valeur = ligne.get("etat", "inconnu")
    return rapport.LIBELLE_ETAT.get(valeur, valeur)


def _ecarts_lignes(a, b):
    def indexer(snapshot):
        return {ligne.get("ouvrage") or str(ligne["id"]): ligne for ligne in snapshot["situation"]["lignes"]}

    av, ap = indexer(a), indexer(b)
    lignes = []
    champs = ("etat", "ouverte_par", "annotation", "motif", "critique", "transit_mw")
    for id_ in sorted(av.keys() | ap.keys()):
        x, y = av.get(id_), ap.get(id_)
        if x is not None and y is not None and all(x.get(c) == y.get(c) for c in champs):
            continue
        ligne = x or y
        textes = []
        for cote, valeur in (("A", x), ("B", y)):
            if valeur:
                morceaux = [str(valeur[c]) for c in ("ouverte_par", "motif", "annotation") if valeur.get(c)]
                if valeur.get("critique"):
                    morceaux.append("Exposition à une perte de plus")
                if morceaux:
                    textes.append(f"{cote} : " + " ; ".join(morceaux))
        lignes.append([ligne["nom"], _etat(x, a), _etat(y, b), _nombre(x.get("transit_mw") if x else None), _nombre(y.get("transit_mw") if y else None), " / ".join(textes) or "—"])
    return lignes


def _lignes_jointes(a, b):
    """Toutes les lignes, y compris inchangées, rapprochées par référence stable."""
    av = {l.get("ouvrage") or str(l["id"]): l for l in a["situation"]["lignes"]}
    ap = {l.get("ouvrage") or str(l["id"]): l for l in b["situation"]["lignes"]}
    lignes, inchangees = [], 0
    couvert = all(s["situation"]["donnees"]["couvert"] for s in (a, b))
    champs = ("etat", "ouverte_par", "annotation", "motif", "critique", "transit_mw")
    for id_ in sorted(av.keys() | ap.keys()):
        x, y = av.get(id_), ap.get(id_)
        if x is not None and y is not None and all(x.get(c) == y.get(c) for c in champs):
            inchangees += 1
        va, vb = x.get("transit_mw") if x else None, y.get("transit_mw") if y else None
        delta = "Inconnu"
        if couvert and _numerique(va) and _numerique(vb):
            difference = vb - va
            delta = ("+" if difference > 0 else "") + _nombre(difference)
        lignes.append([(x or y)["nom"], _etat(x, a), _etat(y, b), _nombre(va), _nombre(vb), delta])
    return lignes, inchangees


def composer(modele, snapshots, sections, selection=None):
    """Compose le manifeste JSON à partir de snapshots déjà chargés et validés."""
    if modele not in TITRES_MODELES:
        raise ValueError("Modèle de présentation inconnu.")
    comparaison = modele == "comparaison"
    if len(snapshots) != (2 if comparaison else 1):
        raise ValueError("Le modèle comparaison exige deux situations ; les autres modèles en exigent une seule.")
    if comparaison:
        if {s.get("cote") for s in snapshots} != {"A", "B"}:
            raise ValueError("La comparaison nécessite les situations distinctes A et B.")
        snapshots = sorted(snapshots, key=lambda s: s["cote"])
    elif snapshots[0].get("cote") not in {"A", "B"}:
        raise ValueError("Le côté de la situation doit être A ou B.")
    selection = _selection(selection, snapshots)
    if modele == "ligne" and (not selection or selection["type"] != "ligne"):
        raise ValueError("Le modèle ligne nécessite une ligne sélectionnée.")
    if modele == "poste" and (not selection or selection["type"] not in {"poste", "equipement"}):
        raise ValueError("Le modèle poste nécessite un poste ou un équipement sélectionné.")
    choisies = rapport.normaliser_sections(sections)
    for snapshot in snapshots:
        rubriques = (snapshot.get("contexte") or {}).get("rubriques", {})
        manquantes = (set(choisies) & rapport_contexte.SECTIONS.keys()) - rubriques.keys()
        if manquantes:
            raise ValueError("Données manquantes pour les rubriques : " + ", ".join(sorted(manquantes)))
    ordre = list(dict.fromkeys([*ORDRES[modele], *rapport.SECTIONS]))
    choisies = [cle for cle in ordre if cle in choisies]
    titre = TITRES_MODELES[modele] + (f" ({selection['nom']})" if selection else "")
    date = _date(snapshots[0]["situation"]["instant"])
    nom = unicodedata.normalize("NFKD", str(selection["nom"])).encode("ascii", "ignore").decode() if selection else ""
    nom = re.sub(r"[^a-zA-Z0-9_-]+", "_", nom).strip("_")[:70]
    fichier = f"presentation_{modele}{'_' + nom if nom else ''}_{date:%Y%m%d_%H%M}.pptx"
    slides = []
    sources = " | ".join(_source(s) for s in snapshots)

    def ajouter(section, type_, titre_slide, *, source=sources, sous_titre="", notes=(), **contenu):
        notes = [str(n) for n in notes if n]
        if any(not s["situation"]["donnees"]["couvert"] for s in snapshots):
            notes.append("Une situation est hors couverture : les valeurs absentes et les comparaisons non concluantes restent inconnues.")
        slide = {
            "id": f"slide-{len(slides) + 1:03d}", "section": section, "type": type_,
            "titre": _borner_visible(titre_slide, 55, notes, "Titre complet"),
            "sous_titre": _borner_visible(sous_titre, 180, notes, "Sous-titre complet"),
            "source": _borner_visible(source, 170, notes, "Source complète"),
            "notes": notes,
            **contenu,
        }
        slides.append(slide)
        return slide

    def texte(section, titre_slide, paragraphes, *, source=sources, sous_titre="", notes=()):
        pages, page, taille = [], [], 0
        for paragraphe in paragraphes:
            if paragraphe is None or not str(paragraphe):
                continue
            for morceau in _decouper(paragraphe, MAX_TEXTE, 8):
                if page and taille + len(morceau) + 2 > MAX_TEXTE:
                    pages.append(page)
                    page, taille = [], 0
                page.append(morceau)
                taille += len(morceau) + 2
        if page:
            pages.append(page)
        for index, contenu in enumerate(pages, 1):
            suffixe = f" ({index}/{len(pages)})" if len(pages) > 1 else ""
            ajouter(section, "texte", titre_slide + suffixe, source=source, sous_titre=sous_titre, notes=notes, textes=contenu)

    def tableau(section, titre_slide, entetes, lignes, largeurs, *, source=sources, sous_titre="", notes=(), vide="Aucune donnée disponible."):
        if not lignes:
            texte(section, titre_slide, [vide], source=source, sous_titre=sous_titre, notes=notes)
            return
        largeur_totale = sum(largeurs) or 17
        capacites = [max(8, int(115 * w / largeur_totale)) for w in largeurs]
        lignes_physiques = []
        fragmente = False
        for ligne in lignes:
            cellules = [str(v) if v is not None else "Inconnu" for v in ligne]
            morceaux = [_decouper(v, min(180, capacites[i] * 3), 3) for i, v in enumerate(cellules)]
            nombre = max(len(m) for m in morceaux)
            fragmente = fragmente or nombre > 1
            for index in range(nombre):
                fragment = [m[index] if index < len(m) else (cellules[0] if i == 0 and len(m) == 1 else "") for i, m in enumerate(morceaux)]
                cout = max(sum(max(1, math.ceil(len(partie) / capacites[i])) for partie in v.split("\n")) for i, v in enumerate(fragment))
                lignes_physiques.append((fragment, cout))
        pages, page, cout_page = [], [], 0
        for ligne, cout in lignes_physiques:
            if page and (len(page) >= MAX_LIGNES_TABLEAU or cout_page + cout > BUDGET_TABLEAU):
                pages.append(page)
                page, cout_page = [], 0
            page.append(ligne)
            cout_page += cout
        if page:
            pages.append(page)
        notes_tableau = list(notes)
        if fragmente:
            notes_tableau.append("Les cellules longues sont réparties sur des lignes de continuation, sans suppression de texte. La première référence courte est répétée pour conserver le rattachement.")
        for index, lignes_page in enumerate(pages, 1):
            suffixe = f" ({index}/{len(pages)})" if len(pages) > 1 else ""
            ajouter(section, "tableau", titre_slide + suffixe, source=source, sous_titre=sous_titre, notes=notes_tableau, colonnes=list(entetes), lignes=lignes_page, largeurs=list(largeurs))

    couvertures = [f"Situation {s['cote']} du {_date(s['situation']['instant']):%d/%m/%Y à %H:%M} (Europe/Paris). {_couverture(s)}. Configuration {configuration_lignes(s['situation'])['notation']}." for s in snapshots]
    if selection:
        couvertures.append(f"Sélection : {selection['type']} {selection['nom']}.")
    provenance = [f"Scénario {s['cote']} (paramètres transmis) : {json.dumps(s['scenario'], ensure_ascii=False, sort_keys=True)}" for s in snapshots if s.get("scenario")]
    ajouter("couverture", "couverture", titre, sous_titre="Comparaison des deux scénarios transmis" if comparaison else "", notes=[*couvertures, *provenance, "Les états et risques correspondent aux scénarios transmis ; les mesures historiques gardent leur provenance."], textes=couvertures)

    prepares = {}

    def postes_cibles(snapshot):
        if modele not in {"poste", "ligne"} or not set(choisies) & {"schemas", "equipements", "chemins", "options"}:
            return None
        nom = selection["nom"]
        if selection["type"] == "poste":
            return [nom]
        if selection["type"] == "ligne":
            ligne = next((l for l in snapshot["situation"]["lignes"] if l["nom"] == nom), None)
            if ligne:
                return list(dict.fromkeys([ligne["depart"], ligne["arrivee"]]))
        else:
            equipement = next((e for e in snapshot["situation"].get("equipements", []) if e["id"] == nom), None)
            if equipement and equipement.get("poste"):
                return [equipement["poste"]]
        # Le chargeur de contexte fournit précisément le parent de l’équipement
        # ou les extrémités de la ligne, indépendamment des postes affectés.
        details = (snapshot.get("contexte") or {}).get("details_postes", [])
        parents = list(dict.fromkeys(d["nom"] for d in details))
        if parents and len(parents) <= (2 if modele == "ligne" else 1):
            return parents
        raise ValueError("Postes de la sélection absents des données de présentation.")

    def preparer(snapshot):
        cote = snapshot["cote"]
        if cote not in prepares:
            contexte = snapshot.get("contexte") or {}
            details = snapshot.get("details") or []
            if isinstance(details, dict):
                details = list(details.values())
            s = rapport._sections(snapshot["situation"], [*details, *contexte.get("details_postes", [])])
            cibles = postes_cibles(snapshot)
            if cibles is not None:
                s["details"] = [d for d in s["details"] if d["nom"] in cibles]
                s["equipements"] = rapport._equipements(s["details"])
                s["chemins"] = rapport._chemins(s["details"])
                s["options"] = [ligne for ligne in rapport._options_secours(snapshot["situation"], s["details"]) if ligne[0] in cibles]
                s["postes_selectionnes"] = cibles
            prepares[cote] = s
        return prepares[cote]

    for cle in choisies:
        titre_section = TITRES_SECTIONS[cle]
        if cle == "synthese":
            configs = [configuration_lignes(s["situation"]) for s in snapshots]
            config = {"libelle": "Configuration des lignes", "a": configs[0]["notation"]}
            if comparaison:
                config["b"] = configs[1]["notation"]
            indicateurs = [config]
            for libelle, champ in INDICATEURS:
                valeurs = [s["situation"]["kpis"].get(champ) for s in snapshots]
                indicateur = {"libelle": libelle, "a": _nombre(valeurs[0])}
                if comparaison:
                    indicateur["b"] = _nombre(valeurs[1])
                    if all(s["situation"]["donnees"]["couvert"] for s in snapshots) and all(_numerique(v) for v in valeurs):
                        delta = valeurs[1] - valeurs[0]
                        indicateur["delta"] = ("+" if delta > 0 else "") + _nombre(delta)
                indicateurs.append(indicateur)
            ajouter(cle, "indicateurs", "Indicateurs des situations A / B" if comparaison else "Indicateurs de la situation", sous_titre="Écart = B − A. Les valeurs inconnues ne donnent pas de delta." if comparaison else _couverture(snapshots[0]), indicateurs=indicateurs)
            for snapshot in snapshots:
                message = snapshot["situation"].get("message", {})
                texte(cle, f"{snapshot['cote']} : Lecture de la situation", [f"{libelle} : {message[champ]}" for libelle, champ in (("Situation", "situation"), ("Problème", "probleme"), ("Action", "action")) if message.get(champ)], source=_source(snapshot))
            continue
        if cle == "carte":
            images = [{"donnees": _png(rapport.carte(s["situation"], "png", orientation="paysage")), "legende": f"{s['cote']} · {_date(s['situation']['instant']):%d/%m/%Y %H:%M}"} for s in snapshots]
            ajouter(cle, "images", "Cartes des situations A / B" if comparaison else "Carte de la situation", sous_titre="États des ouvrages et exposition à une perte supplémentaire dans le modèle chargé", images=images, notes=["N−k : k lignes indisponibles. Le test d’une perte supplémentaire est distinct ; les équipements ne sont pas des lignes."])
            continue
        if cle == "lignes" and comparaison:
            concluant = all(s["situation"]["donnees"]["couvert"] for s in snapshots)
            tableau(cle, "Écarts des lignes A / B", ["Ligne", "État A", "État B", "Transit A (MW)", "Transit B (MW)", "Contexte A / B"], _ecarts_lignes(*snapshots), [3.8, 2.1, 2.1, 2, 2, 5], notes=["Rapprochement par identifiant stable d’ouvrage, indépendamment de l’ordre des lignes."], vide="Aucun écart renseigné entre les lignes de ces deux situations." if concluant else "Comparaison non concluante : une situation est hors couverture.")
            jointes, inchangees = _lignes_jointes(*snapshots)
            precision = f"{len(jointes)} lignes conservées, dont {inchangees} identiques dans les snapshots." if concluant else f"{len(jointes)} lignes conservées. Comparaison non concluante : une situation est hors couverture."
            tableau(cle, "Comparaison complète des lignes A / B", ["Ligne", "État A", "État B", "Transit A (MW)", "Transit B (MW)", "Écart (MW)"], jointes, [3.8, 2.8, 2.8, 2.5, 2.5, 2.6], sous_titre=precision, notes=["Toutes les lignes, y compris inchangées, sont conservées dans le tableau joint. Écart de transit = B − A ; aucun delta si une valeur est inconnue ou si une date est hors couverture."], vide="Aucune ligne présente dans les situations transmises.")
            continue
        for snapshot in snapshots:
            cote = snapshot["cote"]
            source = _source(snapshot)
            sous_titre = f"Situation {cote} · {_couverture(snapshot)}"
            titre_slide = f"{cote} : {titre_section}"
            if cle in rapport_contexte.SECTIONS:
                rubrique = snapshot["contexte"]["rubriques"][cle]
                notes = list(rubrique.get("notes", []))
                if cle in {"consommation_selection", "transit_selection", "disponibilite_selection", "historique_selection", "planning"}:
                    sous_titre = "Référence hors simulation. " + (notes[0] if notes else f"Situation {cote}.")
                graphe = rubrique.get("graphe")
                if graphe is not None:
                    etiquettes = graphe.get("etiquettes")
                    if etiquettes is None:
                        etiquettes = [str(x) for x in graphe.get("x", [])]
                    valeurs = [float(v) if _numerique(v) else None for v in graphe.get("y", [])]
                    if len(etiquettes) != len(valeurs):
                        raise ValueError(f"Catégories et valeurs incohérentes pour {cle}.")
                    seuils = [{"libelle": s["libelle"], "valeur": float(s["y"])} for s in graphe.get("seuils", []) if _numerique(s.get("y"))]
                    ajouter(cle, "graphique", titre_slide, source=source, sous_titre=sous_titre, notes=[*notes, graphe.get("caption", "")], etiquettes=list(etiquettes), series=[{"nom": f"Situation {cote}", "valeurs": valeurs}], unite=graphe.get("unite", ""), seuils=seuils)
                for t in rubrique.get("tableaux", []):
                    tableau(cle, titre_slide, t["entetes"], t["lignes"], t["largeurs"], source=source, sous_titre=sous_titre, notes=notes, vide=t.get("vide", "Aucune donnée disponible."))
                if graphe is None and not rubrique.get("tableaux"):
                    texte(cle, titre_slide, notes or ["Aucune donnée disponible pour cette rubrique."], source=source, sous_titre=sous_titre)
                continue
            s = preparer(snapshot)
            if cle in {"schemas", "equipements", "chemins", "options"} and s.get("postes_selectionnes"):
                noms = ", ".join(s["postes_selectionnes"])
                cible = f"des extrémités de {selection['nom']}" if modele == "ligne" else f"du poste {noms}"
                titre_scope = {"schemas": "Sous-schémas", "equipements": "Équipements", "chemins": "Chemins", "options": "Alternatives de secours"}[cle]
                titre_slide = f"{cote} : {titre_scope} {cible}"
                sous_titre = f"Postes inclus : {noms}. {sous_titre}"
            if cle == "schemas":
                for detail in s["details"]:
                    ajouter(cle, "images", f"{cote} : Sous-schéma du poste {detail['nom']}", source=source, sous_titre=sous_titre, notes=[detail.get("hypothese", "")], images=[{"donnees": _png(rapport.schema_poste(detail, "png")), "legende": f"Poste {detail['nom']} · situation {cote}"}])
                if not s["details"]:
                    texte(cle, titre_slide, [rapport._texte_vide(snapshot["situation"], cle)], source=source, sous_titre=sous_titre)
            else:
                notes = ["Alternatives de secours fictives ; classement fourni par le moteur, à valider avant toute utilisation réelle."] if cle == "options" else []
                tableau(cle, titre_slide, rapport.ENTETES[cle], s[cle], rapport.LARGEURS[cle], source=source, sous_titre=sous_titre, notes=notes, vide=rapport._texte_vide(snapshot["situation"], cle))

    limites = [rapport.LIMITES]
    for snapshot in snapshots:
        contexte = snapshot.get("contexte") or {}
        limites.append(f"Situation {snapshot['cote']} : {_couverture(snapshot)}. {snapshot['situation']['donnees']['libelle']}.")
        limites.extend(f"{snapshot['cote']} : {t}" for t in dict.fromkeys([*snapshot["situation"].get("avertissements", []), *contexte.get("avertissements", [])]))
    texte("limites", "Hypothèses, qualité des données et limites", limites)
    return {"modele": modele, "titre": titre, "fichier": fichier, "slides": slides}
