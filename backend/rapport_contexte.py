"""Données des objets et vues transmis au compositeur de rapports.

La préparation ne dessine rien. HTML et Word consomment les mêmes tableaux et
séries ; leurs figures ne sont produites que pour les rubriques cochées.
"""

import json
import math
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from matplotlib.figure import Figure
from sqlalchemy import text

from backend import sous_schemas, stats, visualisation


SECTIONS = {
    "fiche_selection": "Fiche de l’objet sélectionné",
    "consommation_selection": "Consommation du poste sélectionné",
    "transit_selection": "Transit de la ligne sélectionnée",
    "disponibilite_selection": "Disponibilité de la ligne sélectionnée",
    "historique_selection": "Historique de la ligne sélectionnée",
    "planning": "Planning des travaux transmis",
    "hypotheses": "Hypothèses de modélisation actives",
}
COMPATIBILITES = {
    "fiche_selection": {"poste", "ligne", "equipement"},
    "consommation_selection": {"poste", "equipement"},
    "transit_selection": {"ligne"},
    "disponibilite_selection": {"ligne"},
    "historique_selection": {"ligne"},
}
ETATS = {
    "en_service": "En service", "travaux": "Consignée", "consigne": "Consignée",
    "consigne_fictif": "Consignation fictive", "perte": "Perte simulée",
    "ouverte": "Ouverte", "inconnu": "Inconnu", "degrade": "Dégradée",
    "panne": "Panne", "hors_service": "Hors service",
}
ETATS_PLANNING = {"tous", "en_service", "travaux", "panne", "hors_service", "degrade"}


def preparer_options(sel, focus, sections, *, planning_debut=None, planning_fin=None,
                     planning_etat="tous", planning_recherche="", planning_ids=None):
    """Valide le transport du contexte avant toute lecture de la base."""
    selection = None
    if sel is not None:
        type_, separateur, nom = sel.partition(":")
        if not separateur or type_ not in {"poste", "ligne", "equipement"} or not nom.strip() or len(nom) > 200 or any(ord(c) < 32 for c in nom):
            raise ValueError("La sélection doit désigner un poste, une ligne ou un équipement existant.")
        selection = {"type": type_, "nom": nom}
    if focus and (not selection or len(focus) > 100 or any(ord(c) < 32 for c in focus)):
        raise ValueError("Un équipement ciblé nécessite une sélection parente valide.")
    for cle, types in COMPATIBILITES.items():
        if cle in sections and (not selection or selection["type"] not in types):
            raise ValueError(f"La rubrique {cle} est incompatible avec la sélection transmise.")
    if bool(planning_debut) != bool(planning_fin):
        raise ValueError("Le début et la fin du planning doivent être fournis ensemble.")
    if planning_debut and (planning_fin <= planning_debut or planning_fin - planning_debut > timedelta(days=31)):
        raise ValueError("Le planning doit couvrir une période positive de 31 jours au maximum.")
    if "planning" in sections and not planning_debut:
        raise ValueError("La rubrique planning nécessite ses dates de début et de fin.")
    if planning_etat not in ETATS_PLANNING:
        raise ValueError("Le filtre d’état du planning est inconnu.")
    ids = None
    if planning_ids is not None:
        valeurs = planning_ids.split(",") if planning_ids else []
        if len(valeurs) > 500 or any(not re.fullmatch(r"[0-9]+", v.strip()) or not 1 <= int(v.strip()) <= 2**63 - 1 for v in valeurs):
            raise ValueError("planning_ids doit contenir au plus 500 identifiants numériques positifs.")
        ids = list(dict.fromkeys(int(v.strip()) for v in valeurs))
    return {
        "selection": selection, "focus": focus or None,
        "planning_debut": planning_debut, "planning_fin": planning_fin,
        "planning_etat": planning_etat, "planning_recherche": planning_recherche,
        "planning_ids": ids,
    }


def _lire(conn, sql, params):
    return [dict(r._mapping) for r in conn.execute(text(sql), params)]


def _date(valeur):
    if valeur is None:
        return "Non renseignée"
    if isinstance(valeur, str):
        valeur = datetime.fromisoformat(valeur)
    return valeur.strftime("%d/%m/%Y %H:%M")


def _nombre(valeur, unite=""):
    if valeur is None:
        return "Inconnu"
    if isinstance(valeur, float):
        texte = f"{valeur:g}"
    else:
        texte = str(valeur)
    return texte + (f" {unite}" if unite else "")


def _table(entetes, lignes, largeurs=None, vide="Aucune donnée disponible."):
    return {"entetes": entetes, "lignes": lignes,
            "largeurs": largeurs or [17 / len(entetes)] * len(entetes), "vide": vide}


def _identite(type_, nom, detail):
    if type_ == "poste":
        return [
            ["Poste", nom], ["Référence", detail.get("code") or "Non renseignée"],
            ["Tension nominale", _nombre(detail.get("tension_kv"), "kV")],
            ["Alimentation", "Inconnue" if detail["alimente"] is None else "Alimenté" if detail["alimente"] else "Sans alimentation"],
            ["Chemins indépendants", _nombre(detail.get("chemins", {}).get("nombre"))],
            ["Consommation de la semaine", _nombre(detail.get("reprise", {}).get("conso_mw"), "MW")],
            ["Reprise possible", _nombre(detail.get("reprise", {}).get("reprise_mw"), "MW")],
            ["Déficit de reprise", _nombre(detail.get("reprise", {}).get("deficit_mw"), "MW")],
        ]
    if type_ == "ligne":
        return [
            ["Ligne", nom], ["Référence", detail.get("code") or "Non renseignée"],
            ["Départ / arrivée", f"{detail['depart']} / {detail['arrivee']}"],
            ["Tension nominale", _nombre(detail.get("tension_kv"), "kV")],
            ["Longueur à vol d’oiseau", _nombre(detail.get("longueur_km"), "km")],
            ["État à l’instant du scénario", ETATS.get(detail["etat"], detail["etat"])],
            ["Ouverture par", detail.get("ouverte_par") or "Aucune cause d’ouverture renseignée"],
            ["Transit à l’instant", _nombre(detail.get("transit_mw"), "MW")],
        ]
    return [
        ["Équipement", detail["id"]], ["Libellé", detail["libelle"]],
        ["Type", detail["type"]], ["Poste de rattachement", detail.get("poste") or "Non renseigné"],
        ["État à l’instant du scénario", ETATS.get(detail["etat"], detail["etat"])],
    ]


def _fiche(type_, nom, detail, focus):
    valeurs = _identite(type_, nom, detail)
    if focus:
        valeurs += [["Équipement ciblé", focus["id"]], ["État de l’équipement ciblé", ETATS.get(focus["etat"], focus["etat"])], ["Poste parent de l’équipement ciblé", focus.get("poste") or "Non renseigné"]]
    tableaux = [_table(["Champ", "Valeur"], valeurs, [5, 12])]
    notes = [f"Objet transmis : {type_} {nom}. État et calculs à la date du scénario, avec ses modifications de simulation."]
    if type_ == "ligne":
        tableaux.append(_table(["Contrainte de la ligne"], [[t] for t in detail.get("contraintes", [])]))
        tableaux.append(_table(["Poste affecté", "Consommation (MW)", "Reprise (MW)", "Déficit (MW)"], [
            [p["poste"], _nombre(p.get("conso_mw")), _nombre(p.get("reprise_mw")), _nombre(p.get("deficit_mw"))]
            for p in detail.get("si_perte", {}).get("postes", [])
        ], [5, 4, 4, 4], "Aucun poste affecté dans le modèle à cette date." if detail.get("couvert") else "Non déterminé : hors couverture."))
    elif type_ == "poste":
        if detail.get("hypothese"):
            notes.append(detail["hypothese"])
        tableaux.append(_table(["Ouvrage menaçant", "Origine du risque"], [
            [m.get("libelle", m["ouvrage"]), "Créé par la situation" if m.get("nouveau") else "Fragilité structurelle"]
            for m in detail.get("menaces", [])
        ], [11, 6], "Aucune menace dans le modèle à cette date." if detail.get("couvert") else "Non déterminé : hors couverture."))
    annotations = detail.get("annotations", [])
    if annotations:
        tableaux.append(_table(["Annotation", "Validité à l’instant du scénario"], [
            [a.get("texte", ""), "Inactive" if a.get("active") is False else "Active"] for a in annotations
        ], [12, 5]))
    return {"notes": [n for n in notes if n], "tableaux": tableaux}


def _periode_historique(conn):
    lignes = _lire(conn, "SELECT min(debut) AS d, max(fin) AS f FROM couvertures WHERE source = 'historique'", {})
    bornes = lignes[0] if lignes else {}
    fin = bornes.get("f") or datetime.now(ZoneInfo("Europe/Paris")).replace(tzinfo=None)
    return bornes.get("d") or fin - timedelta(days=365), fin


def _planning(conn, options):
    debut, fin = options["planning_debut"], options["planning_fin"]
    ids = options["planning_ids"]
    params = {"debut": debut, "fin": fin}
    filtres = ["e.debut < :fin", "(e.fin IS NULL OR e.fin > :debut)"]
    if ids is not None:
        params["ids"] = ids
        filtres.append("e.id = ANY(:ids)")
    if options["planning_etat"] != "tous":
        params["etat"] = options["planning_etat"]
        filtres.append("e.etat = :etat")
    evenements = [] if ids == [] else _lire(conn,
        "SELECT e.id, e.ligne_id, l.nom, e.etat, e.debut, e.fin, e.source, e.motif "
        "FROM etats_lignes e JOIN lignes l ON l.id = e.ligne_id WHERE " + " AND ".join(filtres) + " ORDER BY e.debut, e.id", params)
    terme = options["planning_recherche"].strip().casefold()
    if ids is None and terme:
        evenements = [e for e in evenements if terme in f"{e['nom']} {e.get('motif') or ''}".casefold()]
    notes = [
        f"Période transmise : du {_date(debut)} au {_date(fin)} (Europe/Paris), borne de fin exclusive.",
        f"Filtre d’état : {ETATS.get(options['planning_etat'], options['planning_etat'])}. Recherche : {options['planning_recherche'] or 'Aucune'}.",
        "Événements enregistrés de référence, hors simulation. Les dates originales des événements sont conservées.",
    ]
    if ids is not None:
        notes.append(f"Sélection transmise : {len(ids)} événement(s) visible(s), {len(evenements)} présent(s) avec ces dates et filtres.")
    lignes = [[str(e["id"]), e["nom"] + (f" — {e['motif']}" if e.get("motif") else ""), _date(e["debut"]), _date(e["fin"]), ETATS.get(e["etat"], e["etat"]), e.get("source") or "Inconnue"] for e in evenements]
    return {"notes": notes, "tableaux": [_table(["ID", "Ligne / intervention", "Début", "Fin", "État", "Source"], lignes, [0.8, 5.2, 2.8, 2.8, 2.7, 2.7], "Aucun événement pour cette période et les filtres transmis.")]}


def _hypotheses(params):
    lignes = []

    def parcourir(valeur, chemin):
        if isinstance(valeur, dict):
            if not valeur:
                lignes.append([chemin, "{}"])
            for cle, enfant in valeur.items():
                parcourir(enfant, f"{chemin}.{cle}" if chemin else cle)
        else:
            lignes.append([chemin, json.dumps(valeur, ensure_ascii=False) if isinstance(valeur, (list, bool)) or valeur is None else str(valeur)])

    parcourir(params, "")
    return {"notes": ["Hypothèses effectivement chargées par l’application, identiques à /parametres."],
            "tableaux": [_table(["Paramètre", "Valeur active"], lignes, [6, 11])]}


def charger_contexte(conn, situ, options, sections, *, fictifs=(), pertes=(), consignations=()):
    selection = options["selection"]
    resultat = {"selection": selection, "focus": options["focus"], "rubriques": {}, "details_postes": [], "avertissements": []}
    rubriques = resultat["rubriques"]
    topo = visualisation.topologie(conn) if selection or "hypotheses" in sections else None
    poste_detail = ligne_detail = equipement = focus = None
    noms_postes = []
    if selection:
        type_, nom = selection["type"], selection["nom"]
        if type_ == "poste":
            if nom not in topo.postes:
                raise KeyError(f"Poste {nom} introuvable")
            noms_postes = [nom]
        elif type_ == "ligne":
            if nom not in topo.lignes:
                raise KeyError(f"Ligne {nom} introuvable")
            ligne = topo.lignes[nom]
            noms_postes = [ligne.depart, ligne.arrivee]
        else:
            ouvrage = topo.ouvrages.get(nom)
            if ouvrage is None or ouvrage.type == "ligne":
                raise KeyError(f"Équipement {nom} introuvable")
            equipement = next((e for e in situ.get("equipements", []) if e["id"] == nom), None)
            if equipement is None:
                raise KeyError(f"Équipement {nom} absent de la situation")
            noms_postes = [ouvrage.poste] if ouvrage.poste else []
        if options["focus"]:
            id_ = options["focus"]
            ouvrage = topo.ouvrages.get(id_)
            if ouvrage is None or ouvrage.type == "ligne":
                raise KeyError(f"Équipement ciblé {id_} introuvable")
            if (type_ == "equipement" and id_ != nom) or ouvrage.poste not in noms_postes:
                raise ValueError("L’équipement ciblé n’appartient pas à la sélection transmise.")
            focus = next((e for e in situ.get("equipements", []) if e["id"] == id_), None)
            if focus is None:
                raise KeyError(f"Équipement ciblé {id_} absent de la situation")
        besoin_details = bool(set(sections) & {"schemas", "equipements", "chemins", "options"})
        besoin_poste = "consommation_selection" in sections or (type_ == "poste" and "fiche_selection" in sections)
        details = {}
        for poste in noms_postes if besoin_details else (noms_postes[:1] if besoin_poste else []):
            details[poste] = visualisation.detail_poste(conn, poste, situ["instant"], list(fictifs), list(pertes), consignations)
        if besoin_details:
            resultat["details_postes"] = list(details.values())
        poste_detail = details.get(noms_postes[0]) if noms_postes else None
        if type_ == "ligne" and set(sections) & {"fiche_selection", "transit_selection"}:
            ligne_detail = visualisation.detail_ligne(conn, nom, situ["instant"], list(fictifs), list(pertes), consignations)
        if "fiche_selection" in sections:
            detail = poste_detail if type_ == "poste" else ligne_detail if type_ == "ligne" else equipement
            rubriques["fiche_selection"] = _fiche(type_, nom, detail, focus)
        if "consommation_selection" in sections:
            if poste_detail is None:
                raise ValueError("L’équipement sélectionné n’a pas de poste de rattachement pour sa consommation.")
            profil = poste_detail.get("consommation_annuelle", [])
            limites = poste_detail.get("limites_reprise") or {}
            seuils = [{"y": limites[saison], "libelle": f"Secours {saison}"} for saison in ("hiver", "ete") if limites.get(saison) is not None]
            rubriques["consommation_selection"] = {
                "notes": [f"Poste {poste_detail['nom']}. Profil hebdomadaire de référence en MW ; semaine du scénario : {poste_detail['semaine']}.", "Profil de référence hors simulation ; les limites de secours correspondent aux données chargées."],
                "graphe": {"x": [p["semaine"] for p in profil], "y": [p["mw"] for p in profil], "etiquettes": [f"S{p['semaine']}" for p in profil], "seuils": seuils, "repere": poste_detail["semaine"], "unite": "MW", "caption": f"Profil de consommation hebdomadaire — {poste_detail['nom']}."},
                "tableaux": [_table(["Limite de reprise", "Valeur (MW)"], [["Hiver", _nombre(limites.get("hiver"))], ["Été", _nombre(limites.get("ete"))]], [9, 8])],
            }
        if "transit_selection" in sections:
            points = ligne_detail.get("courbe_transit", [])
            rubriques["transit_selection"] = {
                "notes": [f"Ligne {nom}. Mesures de référence sur les trois jours avant et après l’instant du scénario, hors simulation."],
                "graphe": {"x": [p["instant"] for p in points], "y": [p["mw"] for p in points], "etiquettes": [_date(p["instant"]) for p in points], "seuils": [], "repere": situ["instant"], "unite": "MW", "caption": f"Transit historique — {nom} (± 72 h)."},
            }
        if set(sections) & {"disponibilite_selection", "historique_selection"}:
            id_ligne = topo.lignes[nom].id_db
            if "disponibilite_selection" in sections:
                debut, fin = _periode_historique(conn)
                disponibilite = stats.disponibilite_ligne(conn, id_ligne, debut, fin)
                mois = disponibilite["par_mois"]
                rubriques["disponibilite_selection"] = {
                    "notes": [f"Ligne {nom}. Période de référence du {_date(debut)} au {_date(fin)}, hors simulation. Les mois non couverts restent inconnus."],
                    "tableaux": [_table(["Indicateur", "Valeur"], [["Disponibilité", _nombre(disponibilite.get("disponibilite_pct"), "%")], ["Heures d’indisponibilité enregistrées", _nombre(disponibilite.get("heures_indisponible"), "h")], ["Heures couvertes", _nombre(disponibilite.get("heures_couvertes"), "h")]], [11, 6])],
                    "graphe": {"x": list(range(len(mois))), "y": [m["disponibilite_pct"] for m in mois], "etiquettes": [m["mois"] for m in mois], "seuils": [], "unite": "%", "caption": f"Disponibilité mensuelle de référence — {nom}."},
                }
            if "historique_selection" in sections:
                evenements = _lire(conn, "SELECT etat, debut, fin, source, motif FROM etats_lignes WHERE ligne_id = :id ORDER BY debut DESC", {"id": id_ligne})
                rubriques["historique_selection"] = {
                    "notes": [f"Ligne {nom}. Historique complet et prévisions enregistrés, hors simulation ; dates originales des événements."],
                    "tableaux": [_table(["État", "Début", "Fin", "Motif", "Source"], [[ETATS.get(e["etat"], e["etat"]), _date(e["debut"]), _date(e.get("fin")), e.get("motif") or "Non renseigné", e.get("source") or "Inconnue"] for e in evenements], [2.4, 2.8, 2.8, 6, 3], "Aucun événement enregistré pour cette ligne.")],
                }
        for d in [poste_detail, ligne_detail, *resultat["details_postes"]]:
            if d:
                resultat["avertissements"].extend(d.get("avertissements", []))
    if "planning" in sections:
        rubriques["planning"] = _planning(conn, options)
    if "hypotheses" in sections:
        rubriques["hypotheses"] = _hypotheses(topo.params)
    resultat["avertissements"] = list(dict.fromkeys(resultat["avertissements"]))
    return resultat


def dessiner_graphique(graphe, format_="svg"):
    """Une seule série de référence pour SVG et PNG ; NaN interrompt les tracés."""
    fig = Figure(figsize=(7, 2.8), dpi=150)
    ax = fig.subplots()
    x_brut = graphe.get("x", [])
    temporel = bool(x_brut) and isinstance(x_brut[0], (datetime, str))
    x = [datetime.fromisoformat(v) if isinstance(v, str) else v for v in x_brut] if temporel else x_brut
    y = [float(v) if v is not None and math.isfinite(float(v)) else math.nan for v in graphe.get("y", [])]
    courbe, = ax.plot(x, y, color="#28485f", linewidth=1.3, marker="o", markersize=2.5)
    courbe.set_gid("serie-selection")
    for seuil in graphe.get("seuils", []):
        ax.axhline(seuil["y"], color="#777", linestyle="--", linewidth=.8, label=f"{seuil['libelle']} : {seuil['y']:g} {graphe.get('unite', '')}")
    if graphe.get("seuils"):
        ax.legend(fontsize=7, frameon=False, loc="best")
    repere = graphe.get("repere")
    if repere is not None and x:
        if isinstance(repere, str):
            repere = datetime.fromisoformat(repere)
        ax.axvline(repere, color="#999", linewidth=.8, linestyle=":")
    if temporel:
        import matplotlib.dates as mdates
        locator = mdates.AutoDateLocator(minticks=3, maxticks=6)
        ax.xaxis.set_major_locator(locator)
        ax.xaxis.set_major_formatter(mdates.DateFormatter("%d/%m\n%H:%M"))
    elif x:
        pas = max(1, math.ceil(len(x) / 8))
        indices = list(range(0, len(x), pas))
        ax.set_xticks([x[i] for i in indices], [graphe.get("etiquettes", [str(v) for v in x])[i] for i in indices])
    if graphe.get("unite") == "%":
        ax.set_ylim(0, 105)
    elif graphe.get("unite") == "MW" and any(math.isfinite(v) for v in y) and all(v >= 0 for v in y if math.isfinite(v)):
        ax.set_ylim(bottom=0)
    ax.set_ylabel(graphe.get("unite", ""), fontsize=8)
    ax.tick_params(labelsize=7, length=3, color="#aaa")
    ax.spines[["top", "right"]].set_visible(False)
    ax.spines[["left", "bottom"]].set_color("#aaa")
    ax.grid(axis="y", color="#ddd", linewidth=.5)
    ax.set_axisbelow(True)
    if not any(math.isfinite(v) for v in y):
        ax.text(.5, .5, "Aucune mesure disponible sur cette période", transform=ax.transAxes, ha="center", va="center", fontsize=9, color="#555")
    fig.tight_layout(pad=1.2)
    return sous_schemas.en_image(fig, format_)
