"""Contrats historiques de l'API, projetés depuis le moteur de l'espace Réseau."""

from datetime import datetime

import networkx as nx

from backend import modele, moteur, visualisation


def lire_consignations(topo, entrees):
    """Les anciennes requêtes utilisent les ID numériques de ligne et les alias de configuration."""
    lignes = {str(l.id_db): l.ouvrage for l in topo.lignes.values()}
    resultat = []
    for c in entrees:
        identifiant = str(c["id"])
        ouvrage = lignes.get(identifiant) if c["type"] == "ligne" else identifiant
        if not ouvrage:
            raise ValueError(f"Ouvrage inconnu : {identifiant}")
        i = visualisation.resoudre_id(topo, ouvrage)
        if c["type"] == "equipement" and topo.ouvrages[i].type == "ligne":
            raise ValueError(f"Équipement inconnu : {identifiant}")
        debut = datetime.fromisoformat(str(c["debut"])) if c.get("debut") else None
        fin = datetime.fromisoformat(str(c["fin"])) if c.get("fin") else None
        if (debut is None) != (fin is None) or (debut is not None and fin <= debut):
            raise ValueError("Indiquer un début et une fin postérieure")
        resultat.append(
            visualisation.Consignation(
                i, debut, fin, c.get("motif") or "Consignation fictive"
            )
        )
    return tuple(resultat)


def parametres_scenario(conn, entrees):
    topo = visualisation.topologie(conn)
    return topo, lire_consignations(topo, entrees)


def calculer(conn, instant, consignations=()):
    topo, periode = parametres_scenario(conn, consignations)
    reels = visualisation.etats_observes(conn, topo, instant)
    visuel = visualisation.construire_situation(
        topo,
        instant,
        [],
        [],
        visualisation.couverture(conn, instant),
        reels,
        visualisation.transits(conn, instant),
        visualisation.contraintes(conn),
        periode,
        visualisation.annotations_actives(conn, topo, instant),
    )
    return projection(topo, visuel, consignations)


def analyse_compat(topo, hors, couvert):
    """Indicateurs historiques. Les risques incluent les fragilités structurelles."""
    isoles = (
        sorted(set(topo.postes) - moteur.postes_alimentes(topo, hors))
        if couvert
        else []
    )
    n1 = moteur.analyse_n1(topo, hors) if couvert else {}
    risques = sorted(set().union(*n1.values()))
    aliases = {i: alias for alias, i in topo.aliases.items()}
    contingences = []
    for i, perdus in n1.items():
        o = topo.ouvrages[i]
        ligne = topo.lignes[o.ligne] if o.type == "ligne" else None
        id_ = str(ligne.id_db) if ligne else aliases.get(i, i)
        noms = sorted(perdus)
        contingences.append(
            {
                "ouvrage": {
                    "type": "ligne" if ligne else "equipement",
                    "id": id_,
                    "nom": ligne.nom if ligne else o.libelle,
                },
                "postes_perdus": noms,
                "description": f"Perte supplémentaire de {o.libelle} : {', '.join(noms)}.",
            }
        )
    return {
        "niveau": "orange"
        if not couvert
        else "rouge"
        if isoles
        else "orange"
        if risques
        else "vert",
        "score": 0 if isoles or not couvert else 75 if risques else 100,
        "message": f"{len(isoles)} poste(s) isolé(s), {len(risques)} poste(s) exposé(s) à une perte supplémentaire."
        if couvert
        else "État et risques indéterminés hors couverture.",
        "postes_isoles": isoles,
        "postes_a_risque": risques,
        "contingences": contingences,
        "lignes_critiques": [
            {
                "ligne_id": int(c["ouvrage"]["id"]),
                "nom": c["ouvrage"]["nom"],
                "postes_qui_seraient_coupes": c["postes_perdus"],
            }
            for c in contingences
            if c["ouvrage"]["type"] == "ligne"
        ],
        "conclusion": (
            "sources"
            if topo.params.get("alimentation", {}).get("sources")
            else "connectivite"
        )
        if couvert
        else "indeterminee",
    }


def projection(topo, s, consignations):
    inst = s["instant"]
    couvert = s["donnees"]["couvert"]
    hors = frozenset(i["id"] for i in s["indisponibles"])
    analyse = analyse_compat(topo, hors, couvert)
    alimente = set(topo.postes) - set(analyse["postes_isoles"])
    g = moteur.graphe(topo, hors)
    sources = sorted(moteur.noeuds_sources(topo) & set(g))
    parcours = nx.multi_source_dijkstra_path(g, sources) if couvert and sources else {}
    chemins = []
    for p in topo.postes.values():
        trace = min(
            (parcours[j] for j in p.jeux_de_barres if j in parcours),
            key=len,
            default=[],
        )
        aretes = [min(g[a][b]) for a, b in zip(trace, trace[1:])]
        chemins.append(
            {
                "poste": p.nom,
                "alimente": p.nom in alimente,
                "postes": list(dict.fromkeys(g.nodes[j]["poste"] for j in trace)),
                "lignes": [
                    topo.lignes[i[2:]].id_db for i in aretes if i.startswith("L:")
                ],
                "mode": analyse["conclusion"],
            }
        )

    indisponibles = {e["id"]: e for e in s["indisponibles"]}
    etats = {
        "consigne_fictif": "travaux",
        "consigne": "travaux",
        "ouverte": "hors_service",
        "perte": "panne",
    }
    lignes = []
    for l in s["lignes"]:
        modele_l = topo.lignes[l["nom"]]
        e = indisponibles.get(l["ouvrage"], {})
        lignes.append(
            {
                **l,
                "etat": etats.get(l["etat"], l["etat"]),
                "poste_depart_id": topo.postes[l["depart"]].id_db,
                "poste_arrivee_id": topo.postes[l["arrivee"]].id_db,
                "connectee": couvert and moteur.ligne_active(topo, l["nom"], hors),
                "contraintes_actives": l["contraintes"],
                "source": e.get("origine"),
                "fin": e.get("fin"),
                "simule": l["ouvrage"] in s["fictifs"],
                "tension_kv": modele_l.tension_kv,
            }
        )
    equips = {e["id"]: e for e in s["equipements"]}
    equipements = [
        {
            **e,
            **{
                k: v
                for k, v in indisponibles.get(topo.aliases[str(e["id"])], {}).items()
                if k in ("motif", "fin")
            },
            "etat": etats.get(
                equips[topo.aliases[str(e["id"])]]["etat"],
                equips[topo.aliases[str(e["id"])]]["etat"],
            ),
            "simule": topo.aliases[str(e["id"])] in s["fictifs"],
        }
        for e in topo.params.get("configuration", {}).get("equipements", [])
    ]
    secours = []
    for nom in sorted(set(analyse["postes_isoles"]) | set(analyse["postes_a_risque"])):
        r = moteur.reprise_poste(topo, nom, s["semaine"], s["saison"])
        secours.append(
            {
                **r,
                "semaine": s["semaine"],
                "saison": s["saison"],
                "consommation_mw": r["conso_mw"],
                "capacite_mw": r["reprise_mw"],
                "statut": {"total": "suffisant", "aucun": "insuffisant"}.get(
                    r["statut"], r["statut"]
                ),
                "scenario": r["texte"],
            }
        )
    return {
        "instant": inst,
        "simulation": bool(consignations),
        "consignations": list(consignations),
        "postes": [
            {
                "id": p.id_db,
                "nom": p.nom,
                "latitude": p.lat,
                "longitude": p.lon,
                "tension_kv": p.tension_kv,
            }
            for p in topo.postes.values()
        ],
        "lignes": lignes,
        "equipements": equipements,
        "analyse": analyse,
        "chemins": chemins if couvert else [],
        "secours": secours,
        "avertissements": s["avertissements"],
        "couvert": couvert,
        "semaine": s["semaine"],
        "saison": s["saison"],
        "limites": [
            "Analyse topologique sans calcul de flux, de tension ou de protection."
        ],
    }


def evaluer(donnees, instant, consignations=()):
    """Évalue également les anciens snapshots en mémoire avec le modèle partagé."""
    d = donnees
    postes = {p["id"]: p["nom"] for p in d["postes"]}
    noms = {l["id"]: l["nom"] for l in d["lignes"]}
    topo = modele.construire(
        [{**p, "lat": p["latitude"], "lon": p["longitude"]} for p in d["postes"]],
        [
            {
                **l,
                "depart": postes[l["poste_depart_id"]],
                "arrivee": postes[l["poste_arrivee_id"]],
            }
            for l in d["lignes"]
        ],
        [{**c, "poste": postes[c["poste_id"]]} for c in d.get("consommations", [])],
        [{**r, "poste": postes[r["poste_id"]]} for r in d.get("reprises", [])],
        {
            "configuration": d,
            "alimentation": {"sources": d.get("sources", [])},
            "saisons": {
                "mois_hiver": [
                    m for m in range(1, 13) if m not in d.get("mois_ete", [])
                ]
            },
            "modele_postes": {
                "nb_lignes_pour_double_jeu_de_barres": float("inf"),
                "transformateurs_par_poste": 0,
            },
            "analyse_n1": {
                "types_ouvrages": modele.CONSIGNABLES,
                "equipements_explicites_seulement": True,
            },
        },
    )
    reels = {f"L:{l['nom']}": l for l in d["lignes"]}
    reels.update(visualisation.etats_equipements(topo, instant))
    textes = {}
    for c in d.get("contraintes", []):
        textes.setdefault(noms[c["ligne_id"]], []).append(c["texte"])
    periodes = lire_consignations(topo, consignations)
    couverture = {
        "couvert": d.get("couvert", True),
        "hypotheses": d.get("hypotheses", []),
        "libelle": "État connu"
        if d.get("couvert", True)
        else "État inconnu hors couverture",
    }
    s = visualisation.construire_situation(
        topo,
        instant,
        [],
        [],
        couverture,
        reels,
        {noms[t["ligne_id"]]: t["mw"] for t in d.get("transits", [])},
        textes,
        periodes,
    )
    projectionnee = projection(topo, s, consignations)
    projectionnee["_visuel"] = s
    return projectionnee
