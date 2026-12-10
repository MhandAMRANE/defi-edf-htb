"""Moteur partagé de situations et de contingences, indépendant de HTTP et de PostGIS.

Les chemins prouvent une connectivité, pas un transit admissible. Les données
absentes sont signalées ; aucune topologie interne de poste n'est inventée.
"""

from copy import deepcopy
from datetime import datetime
from math import isfinite
import networkx as nx
from sqlalchemy import text
from commun.configuration import configuration


def actif(e, instant):
    debut, fin = e.get("debut"), e.get("fin")
    return (not debut or datetime.fromisoformat(str(debut)) <= instant) and (
        not fin or instant < datetime.fromisoformat(str(fin))
    )


def evaluer(donnees, instant, consignations=()):
    d = deepcopy(donnees)
    postes = {p["id"]: p for p in d["postes"]}
    ids = {p["nom"]: p["id"] for p in postes.values()}
    lignes = {str(l["id"]): l for l in d["lignes"]}
    equipements = {str(e["id"]): e for e in d.get("equipements", [])}
    avertissements = list(d.get("hypotheses", []))
    if not d.get("couvert", True):
        avertissements.append(
            "Instant hors couverture des disponibilités : état et risques indéterminés."
        )
        for l in lignes.values():
            l["etat"] = "inconnu"
    for e in equipements.values():
        e["etat"] = "en_service"
        for periode in e.get("periodes", []):
            if actif(periode, instant):
                e["etat"] = periode["etat"]
                e["motif"] = periode.get("motif")
    for a in d.get("annotations", []):
        if str(a["ligne_id"]) in lignes and actif(a, instant):
            l = lignes[str(a["ligne_id"])]
            l["annotation"] = a["texte"]
            if a.get("degrade") and l["etat"] == "en_service":
                l["etat"] = "degrade"
    for c in consignations:
        ouvrages = lignes if c["type"] == "ligne" else equipements
        if str(c["id"]) not in ouvrages:
            raise ValueError(f"Ouvrage inconnu : {c['type']} {c['id']}")
        if (
            c.get("debut")
            and c.get("fin")
            and datetime.fromisoformat(str(c["fin"]))
            <= datetime.fromisoformat(str(c["debut"]))
        ):
            raise ValueError("La fin doit être après le début")
        if actif(c, instant):
            ouvrages[str(c["id"])].update(
                etat="travaux",
                motif=c.get("motif") or "Consignation fictive",
                simule=True,
            )

    sources = {ids[n] for n in d.get("sources", []) if n in ids}
    if set(d.get("sources", [])) - set(ids):
        raise ValueError("Source inconnue dans la configuration")
    reference = nx.MultiGraph()
    reference.add_nodes_from(postes)
    for l in lignes.values():
        reference.add_edge(l["poste_depart_id"], l["poste_arrivee_id"], key=l["id"])
    mode = "sources" if sources else "connectivite"
    if not sources:
        principal = max(nx.connected_components(reference), key=len, default=set())
        # Ancre stable du réseau complet : jamais le plus grand morceau après coupure.
        sources = {min(principal)} if principal else set()
        avertissements.append(
            "Sources non renseignées : analyse de connectivité uniquement, alimentation non démontrée."
        )

    def configuration_active(perte=None):
        g = nx.MultiGraph()
        g.add_nodes_from(postes)
        actifs = {
            k
            for k, e in equipements.items()
            if e["etat"] in ("en_service", "degrade") and perte != ("equipement", k)
        }
        barres = {
            ids[e["poste"]]
            for k, e in equipements.items()
            if e["type"] == "jeu_barres" and k not in actifs
        }
        dj_lignes = {
            str(e["ligne_id"])
            for k, e in equipements.items()
            if e["type"] == "disjoncteur_ligne" and k not in actifs
        }
        for k, l in lignes.items():
            if (
                l["etat"] in ("en_service", "degrade")
                and perte != ("ligne", k)
                and k not in dj_lignes
                and not barres.intersection(
                    [l["poste_depart_id"], l["poste_arrivee_id"]]
                )
            ):
                g.add_edge(
                    l["poste_depart_id"],
                    l["poste_arrivee_id"],
                    key=l["id"],
                    nom=l["nom"],
                )
        connectes = set()
        for source in sources - barres:
            connectes.update(nx.node_connected_component(g, source))
        desservis = set(connectes)
        for p in postes.values():
            trs = [
                e
                for e in equipements.values()
                if e["type"] == "transformateur" and e["poste"] == p["nom"]
            ]
            if trs:
                disponibles = [
                    tr
                    for tr in trs
                    if str(tr["id"]) in actifs
                    and not any(
                        e["type"] == "disjoncteur_transformateur"
                        and e.get("transformateur") == tr["id"]
                        and k not in actifs
                        for k, e in equipements.items()
                    )
                ]
                if not disponibles:
                    desservis.discard(p["id"])
        return g, desservis, sources - barres

    g, desservis, sources_actives = configuration_active()
    chemins = []
    for p in postes.values():
        candidats = [
            nx.shortest_path(g, source, p["id"])
            for source in sources_actives
            if nx.has_path(g, source, p["id"])
        ]
        chemin = min(candidats, key=len, default=[])
        chemins.append(
            {
                "poste": p["nom"],
                "alimente": p["id"] in desservis,
                "postes": [postes[i]["nom"] for i in chemin],
                "lignes": [min(g[a][b]) for a, b in zip(chemin, chemin[1:])],
                "mode": mode,
            }
        )
    contingences = []
    for type_, ouvrages in [("ligne", lignes), ("equipement", equipements)]:
        for k, o in ouvrages.items():
            if o["etat"] not in ("en_service", "degrade"):
                continue
            _, restant, _ = configuration_active((type_, k))
            perdus = desservis - restant
            if perdus:
                contingences.append(
                    {
                        "ouvrage": {"type": type_, "id": k, "nom": o["nom"]},
                        "postes_perdus": sorted(postes[i]["nom"] for i in perdus),
                        "description": f"Perte supplémentaire de {o['nom']} : {', '.join(sorted(postes[i]['nom'] for i in perdus))}.",
                    }
                )
    isoles = sorted(p["nom"] for i, p in postes.items() if i not in desservis)
    risques = sorted({p for c in contingences for p in c["postes_perdus"]})
    semaine = instant.isocalendar().week
    saison = (
        "ete" if instant.month in d.get("mois_ete", [5, 6, 7, 8, 9, 10]) else "hiver"
    )
    secours = []
    for nom in sorted(set(isoles + risques)):
        p = ids[nom]
        conso = next(
            (
                c["mw"]
                for c in d.get("consommations", [])
                if c["poste_id"] == p and c["semaine"] == semaine
            ),
            None,
        )
        reprise = next(
            (
                r.get("limite_" + saison)
                for r in d.get("reprises", [])
                if r["poste_id"] == p
            ),
            None,
        )
        conso = conso if conso is not None and isfinite(conso) and conso >= 0 else None
        reprise = (
            reprise
            if reprise is not None and isfinite(reprise) and reprise >= 0
            else None
        )
        deficit = (
            None
            if conso is None or reprise is None
            else round(max(0, conso - reprise), 3)
        )
        statut = (
            "inconnu"
            if deficit is None
            else "suffisant"
            if deficit == 0
            else "partiel"
            if reprise > 0
            else "insuffisant"
        )
        secours.append(
            {
                "poste": nom,
                "semaine": semaine,
                "saison": saison,
                "consommation_mw": conso,
                "capacite_mw": reprise,
                "deficit_mw": deficit,
                "statut": statut,
                "scenario": "Données à compléter pour proposer un secours."
                if deficit is None
                else f"Reprise théorique de {min(conso, reprise):g} MW ; déficit {deficit:g} MW à couvrir par un moyen complémentaire à valider.",
            }
        )
    for l in lignes.values():
        l["connectee"] = g.has_edge(
            l["poste_depart_id"], l["poste_arrivee_id"], l["id"]
        )
        if not l["connectee"] and l["etat"] in ("en_service", "degrade"):
            l["etat"] = "hors_service"
            l["motif"] = "Déconnexion par un équipement indisponible"
        l["contraintes"] = [
            c["texte"] for c in d.get("contraintes", []) if c["ligne_id"] == l["id"]
        ]
        l["contraintes_actives"] = (
            l["contraintes"] if l["etat"] not in ("en_service", "inconnu") else []
        )
        l["transit_mw"] = next(
            (t["mw"] for t in d.get("transits", []) if t["ligne_id"] == l["id"]), None
        )
        l["connectee"] = g.has_edge(
            l["poste_depart_id"], l["poste_arrivee_id"], l["id"]
        )
    niveau = "rouge" if isoles else "orange" if risques else "vert"
    message = f"{len(isoles)} poste(s) isolé(s), {len(risques)} poste(s) exposé(s) à une perte supplémentaire."
    if not d.get("couvert", True):
        niveau, message = "orange", avertissements[0]
        isoles, risques, contingences, secours, chemins = [], [], [], [], []
    return {
        "instant": instant,
        "simulation": bool(consignations),
        "consignations": list(consignations),
        "postes": list(postes.values()),
        "lignes": list(lignes.values()),
        "equipements": list(equipements.values()),
        "analyse": {
            "niveau": niveau,
            "score": 0
            if isoles or not d.get("couvert", True)
            else 75
            if risques
            else 100,
            "message": message,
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
            "conclusion": "indeterminee" if not d.get("couvert", True) else mode,
        },
        "chemins": chemins,
        "secours": secours,
        "avertissements": avertissements,
        "couvert": d.get("couvert", True),
        "semaine": semaine,
        "saison": saison,
        "limites": [
            "Analyse topologique sans calcul de flux, de tension ou de protection.",
            "Les capacités de reprise sont des plafonds par poste ; leur disponibilité simultanée reste à valider.",
            "Sous-schémas de connectivité ; topologie interne limitée aux équipements configurés.",
        ],
    }


def charger(conn, instant):
    def lire(sql, params=None):
        return [dict(r._mapping) for r in conn.execute(text(sql), params or {})]

    cfg = configuration()
    postes = lire(
        "SELECT id, nom, tension_kv, ST_X(position) AS longitude, ST_Y(position) AS latitude FROM postes ORDER BY id"
    )
    lignes = lire(
        """SELECT l.id,l.nom,l.tension_kv,l.poste_depart_id,l.poste_arrivee_id,e.etat,e.motif,e.source,e.fin
                     FROM lignes l JOIN etat_reseau(:t) e ON e.ligne_id=l.id ORDER BY l.id""",
        {"t": instant},
    )
    for e in cfg["equipements"]:
        if e["poste"] not in {p["nom"] for p in postes}:
            raise ValueError(f"Poste inconnu pour l'équipement {e['id']}")
        if e["type"] == "disjoncteur_ligne" and e.get("ligne_id") not in {
            l["id"] for l in lignes
        }:
            raise ValueError(f"Ligne inconnue pour l'équipement {e['id']}")
    couvert = conn.execute(
        text("SELECT EXISTS(SELECT 1 FROM couvertures WHERE debut<=:t AND fin>:t)"),
        {"t": instant},
    ).scalar()
    return {
        **cfg,
        "postes": postes,
        "lignes": lignes,
        "couvert": couvert,
        "hypotheses": [
            r["hypothese"]
            for r in lire(
                "SELECT DISTINCT hypothese FROM couvertures WHERE debut<=:t AND fin>:t AND hypothese IS NOT NULL",
                {"t": instant},
            )
        ],
        "consommations": lire(
            "SELECT * FROM consommations WHERE semaine=:s",
            {"s": instant.isocalendar().week},
        ),
        "reprises": lire("SELECT * FROM reprises"),
        "contraintes": lire(
            "SELECT ligne_id, numero, texte FROM contraintes ORDER BY numero"
        ),
        "transits": lire(
            "SELECT ligne_id,mw,instant FROM transits WHERE instant=date_trunc('hour',CAST(:t AS timestamp))",
            {"t": instant},
        ),
    }


def calculer(conn, instant, consignations=()):
    return evaluer(charger(conn, instant), instant, consignations)
