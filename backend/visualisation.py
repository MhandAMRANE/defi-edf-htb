"""La « situation » du réseau à un instant : ce que l'interface et les rapports affichent.

Une situation = l'état réel du réseau à une date (historique 2025 ou prévisionnel 2027, lu dans la base)
              + des consignations fictives ajoutées par l'utilisateur (simulation)
              + des pertes d'ouvrages simulées (« et si cet ouvrage tombait ? »).

Ce module fait le lien entre la base de données et le moteur d'analyse (backend/moteur.py).
"""

import math
from datetime import datetime, timedelta

from sqlalchemy import text

from backend import modele, moteur
from backend.modele import CONSIGNABLES, Topologie

_topologie: Topologie | None = None
_contraintes: dict[str, list[str]] | None = None


# ============================================================================ chargement (une seule fois)
def topologie(conn) -> Topologie:
    global _topologie
    params = modele.lire_parametres()
    if _topologie is None or _topologie.params != params:
        invalider()
        _topologie = modele.charger(conn, params)
    return _topologie


def invalider():
    """À appeler après un import de données ou un changement de paramètres."""
    global _topologie, _contraintes
    _topologie, _contraintes = None, None


def contraintes(conn) -> dict[str, list[str]]:
    """Textes de contraintes associés à la consignation de chaque ligne (feuille EDF contraintes_texte)."""
    global _contraintes
    if _contraintes is None:
        _contraintes = {}
        for r in conn.execute(
            text("""SELECT l.nom, c.numero, c.texte FROM contraintes c
                                      JOIN lignes l ON l.id = c.ligne_id ORDER BY l.nom, c.numero""")
        ):
            _contraintes.setdefault(r.nom, []).append(r.texte)
    return _contraintes


def lire_ids(topo: Topologie, texte: str | None) -> list[str]:
    """'L:Poste10-Poste24,JDB:Poste10:1' -> liste d'ouvrages, en vérifiant qu'ils existent et sont consignables."""
    ids = [i.strip() for i in (texte or "").split(",") if i.strip()]
    for i in ids:
        o = topo.ouvrages.get(i)
        if o is None or o.type not in CONSIGNABLES:
            raise ValueError(f"Ouvrage inconnu ou non consignable : {i}")
    return ids


# ============================================================================ données de la base
def indisponibilites_reelles(conn, instant: datetime) -> dict[str, dict]:
    """Les lignes consignées à cet instant d'après l'historique ou le prévisionnel."""
    lignes = conn.execute(
        text(
            "SELECT nom, etat, source, motif, fin FROM etat_reseau(:t) WHERE etat NOT IN ('en_service', 'inconnu', 'degrade')"
        ),
        {"t": instant},
    )
    return {
        f"L:{r.nom}": {"origine": r.source, "motif": r.motif, "fin": r.fin}
        for r in lignes
        if r.etat not in ("en_service", "inconnu", "degrade")
    }


def couverture(conn, instant: datetime) -> dict:
    """L'instant est-il couvert par les données ? (historique 2025, prévisionnel 2027, sinon rien)"""
    lignes = list(
        conn.execute(
            text("""SELECT source, debut, fin, hypothese FROM couvertures
        WHERE debut <= :t AND fin > :t
        ORDER BY CASE source WHEN 'historique' THEN 0 ELSE 1 END, debut"""),
            {"t": instant},
        )
    )
    if lignes:
        r = lignes[0]
        libelle = "historique" if r.source == "historique" else "prévisionnel"
        return {
            "source": r.source,
            "libelle": f"{libelle} {r.debut.year}",
            "couvert": True,
            "debut": r.debut,
            "fin": r.fin,
            "hypotheses": list(
                dict.fromkeys(l.hypothese for l in lignes if l.hypothese)
            ),
        }
    return {
        "source": None,
        "couvert": False,
        "hypotheses": [],
        "libelle": "Hors couverture des disponibilités : états et risques indéterminés.",
    }


def transits(conn, instant: datetime) -> dict[str, float]:
    """Transit de chaque ligne (MW) à l'heure de l'instant, quand l'historique le fournit."""
    return {
        r.nom: round(r.mw, 1)
        for r in conn.execute(
            text("""
        SELECT l.nom, t.mw FROM transits t JOIN lignes l ON l.id = t.ligne_id
        WHERE t.instant = date_trunc('hour', CAST(:t AS timestamp))"""),
            {"t": instant},
        )
    }


# ============================================================================ outils
def etat_ouvrage(i: str, reels: dict, fictifs: list[str], pertes: list[str]) -> str:
    if i in pertes:
        return "perte"
    if i in fictifs:
        return "consigne_fictif"
    if i in reels:
        return "consigne"
    return "en_service"


def cause_ouverture(topo: Topologie, nom: str, hors: frozenset) -> str | None:
    """Pourquoi une ligne ne transporte plus rien alors qu'elle n'est pas consignée elle-même ?
    (un de ses disjoncteurs ou le jeu de barres où elle arrive est hors service)"""
    l = topo.lignes[nom]
    for p in (l.depart, l.arrivee):
        poste = topo.postes[p]
        for o in (poste.disjoncteurs_lignes[nom], poste.lignes[nom]):
            if o in hors:
                return o
    return None


def libelle_court(topo: Topologie, i: str) -> str:
    o = topo.ouvrages[i]
    return o.ligne if o.type == "ligne" else o.libelle


def longueur_km(topo: Topologie, nom: str) -> float:
    """Longueur à vol d'oiseau entre les deux postes (le tracé réel n'est pas fourni)."""
    a, b = topo.postes[topo.lignes[nom].depart], topo.postes[topo.lignes[nom].arrivee]
    la1, lo1, la2, lo2 = map(math.radians, (a.lat, a.lon, b.lat, b.lon))
    h = (
        math.sin((la2 - la1) / 2) ** 2
        + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    )
    return round(6371 * 2 * math.asin(math.sqrt(h)), 1)


def avertissements(topo: Topologie, donnees: dict) -> list[str]:
    textes = [
        "Architecture interne des postes générée par hypothèse ; schémas non fournis par EDF."
    ]
    if not topo.params.get("alimentation", {}).get("sources"):
        textes.append(
            "Sources non renseignées : connectivité à une référence stable du réseau complet ; alimentation électrique non démontrée."
        )
    if topo.params.get("configuration", {}).get("equipements"):
        textes.append(
            "Les équipements du référentiel existant ne décrivent pas les jeux de barres du modèle généré ; leurs états restent disponibles dans la simulation détaillée historique."
        )
    if not donnees["couvert"]:
        textes.append(donnees["libelle"])
    return textes + donnees.get("hypotheses", [])


def annotation_ligne(topo: Topologie, nom: str, instant: datetime) -> dict | None:
    ligne = topo.lignes[nom]
    for a in topo.params.get("configuration", {}).get("annotations", []):
        if str(a.get("ligne_id")) != str(ligne.id_db):
            continue
        debut, fin = a.get("debut"), a.get("fin")
        if (not debut or datetime.fromisoformat(str(debut)) <= instant) and (
            not fin or instant < datetime.fromisoformat(str(fin))
        ):
            return a
    return None


def total_connu(details: list[dict], cle: str) -> float | None:
    valeurs = [d[cle] for d in details]
    return None if any(v is None for v in valeurs) else round(sum(valeurs), 1)


# ============================================================================ la situation complète
def situation(conn, instant: datetime, fictifs: list[str], pertes: list[str]) -> dict:
    topo = topologie(conn)
    donnees = couverture(conn, instant)
    reels = indisponibilites_reelles(conn, instant)
    hors = frozenset(reels) | frozenset(fictifs) | frozenset(pertes)
    alimentes = (
        moteur.postes_alimentes(topo, hors) if donnees["couvert"] else frozenset()
    )
    nouveaux = moteur.risques_nouveaux(topo, hors) if donnees["couvert"] else {}
    structurels = moteur.risques_structurels(topo) if donnees["couvert"] else {}
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)
    flux = transits(conn, instant)
    textes = contraintes(conn)
    reprise = lambda p: moteur.reprise_poste(topo, p, semaine, saison)

    # ---- ouvrages indisponibles (réels, fictifs, pertes simulées)
    indisponibles = []
    for i in sorted(hors):
        o = topo.ouvrages[i]
        r = reels.get(i, {})
        indisponibles.append(
            {
                "id": i,
                "type": o.type,
                "libelle": o.libelle,
                "poste": o.poste,
                "ligne": o.ligne,
                "etat": etat_ouvrage(i, reels, fictifs, pertes),
                "origine": r.get("origine", "simulation"),
                "motif": r.get("motif"),
                "fin": r.get("fin"),
                "contraintes": textes.get(o.ligne, []) if o.type == "ligne" else [],
            }
        )

    # ---- lignes : état, transit, criticité
    menaces_par_ouvrage = {o: sorted(p) for o, p in nouveaux.items()}
    lignes = []
    for l in topo.lignes.values():
        etat = etat_ouvrage(l.ouvrage, reels, fictifs, pertes)
        cause = cause_ouverture(topo, l.nom, hors) if etat == "en_service" else None
        if cause:
            etat = "ouverte"
        annotation = annotation_ligne(topo, l.nom, instant)
        if etat == "en_service" and annotation and annotation.get("degrade"):
            etat = "degrade"
        if not donnees["couvert"]:
            etat, cause = "inconnu", None
        lignes.append(
            {
                "id": l.id_db,
                "ouvrage": l.ouvrage,
                "nom": l.nom,
                "depart": l.depart,
                "arrivee": l.arrivee,
                "etat": etat,
                "ouverte_par": cause,
                "transit_mw": flux.get(l.nom)
                if etat in ("en_service", "degrade")
                else None,
                "annotation": annotation.get("texte") if annotation else None,
                "critique": l.ouvrage in nouveaux,
                "postes_menaces": menaces_par_ouvrage.get(l.ouvrage, []),
                "fragile_par_construction": l.ouvrage in structurels,
            }
        )

    # ---- postes : alimentation, menace N-1, secours
    menaces = set().union(*nouveaux.values()) if nouveaux else set()
    fragiles = set().union(*structurels.values()) if structurels else set()
    postes = []
    for p in topo.postes.values():
        internes = [i for i in hors if topo.ouvrages[i].poste == p.nom]
        statut = (
            ("alimente" if p.nom in alimentes else "sans_alimentation")
            if donnees["couvert"]
            else "inconnu"
        )
        postes.append(
            {
                "nom": p.nom,
                "lat": p.lat,
                "lon": p.lon,
                "statut": statut,
                "menace": statut == "alimente" and p.nom in menaces,
                "fragile_par_construction": p.nom in fragiles,
                "equipements_indisponibles": sorted(internes),
                "secours": reprise(p.nom),
            }
        )

    # ---- alertes : postes déjà coupés, puis risques N-1 créés par la situation
    coupes = [reprise(p["nom"]) for p in postes if p["statut"] == "sans_alimentation"]
    risques = []
    for o, perdus in nouveaux.items():
        detail = [reprise(p) for p in sorted(perdus)]
        risques.append(
            {
                "ouvrage": o,
                "libelle": topo.ouvrages[o].libelle,
                "court": libelle_court(topo, o),
                "type": topo.ouvrages[o].type,
                "postes": detail,
                "nb_postes": len(detail),
                "conso_mw": total_connu(detail, "conso_mw"),
                "deficit_mw": total_connu(detail, "deficit_mw"),
            }
        )
    risques.sort(
        key=lambda r: (
            -(r["deficit_mw"] or 0),
            r["deficit_mw"] is not None,
            -r["nb_postes"],
            r["ouvrage"],
        )
    )

    deficits = [r["deficit_mw"] for r in risques] + [c["deficit_mw"] for c in coupes]
    deficit_max = None if any(d is None for d in deficits) else max(deficits + [0])

    kpis = {
        "ouvrages_indisponibles": len(hors),
        "postes_sans_alimentation": len(coupes) if donnees["couvert"] else None,
        "postes_menaces": len(menaces - (set(topo.postes) - alimentes))
        if donnees["couvert"]
        else None,
        "deficit_max_mw": deficit_max if donnees["couvert"] else None,
        "ouvrages_critiques": len(risques) if donnees["couvert"] else None,
    }
    textes_qualite = avertissements(topo, donnees)
    if any(d is None for d in deficits):
        textes_qualite.append(
            "Consommations ou capacités de reprise incomplètes : le déficit de secours n'est pas entièrement déterminé."
        )
    resume = (
        message(topo, kpis, coupes, risques)
        if donnees["couvert"]
        else {
            "niveau": "orange",
            "situation": donnees["libelle"],
            "probleme": "L'état des lignes, l'alimentation et les risques ne peuvent pas être déterminés.",
            "action": "Choisir une date couverte ou importer des données de disponibilité.",
        }
    )
    return {
        "instant": instant,
        "semaine": semaine,
        "saison": saison,
        "donnees": donnees,
        "avertissements": textes_qualite,
        "conclusion": (
            "sources"
            if topo.params.get("alimentation", {}).get("sources")
            else "connectivite"
        )
        if donnees["couvert"]
        else "indeterminee",
        "fictifs": fictifs,
        "pertes": pertes,
        "kpis": kpis,
        "message": resume,
        "indisponibles": indisponibles,
        "lignes": lignes,
        "postes": postes,
        "coupes": coupes,
        "risques": risques,
        "risques_structurels": len(structurels),
    }


def message(
    topo: Topologie, kpis: dict, coupes: list[dict], risques: list[dict]
) -> dict:
    """Le résumé en trois temps (data storytelling) : la situation, le problème, l'action."""
    n = kpis["ouvrages_indisponibles"]
    situation_ = (
        f"{n} ouvrage{'s' if n > 1 else ''} indisponible{'s' if n > 1 else ''}."
        if n
        else "Tous les ouvrages sont en service."
    )
    if coupes:
        noms = ", ".join(c["poste"] for c in coupes)
        deficit = total_connu(coupes, "deficit_mw")
        probleme = f"{len(coupes)} poste(s) sans alimentation : {noms}."
        action = (
            "Secours inconnu ou incomplet : compléter les consommations et capacités de reprise."
            if deficit is None
            else f"Mobiliser les secours : déficit de reprise de {deficit:.1f} MW."
            if deficit
            else "Les secours couvrent la consommation de ces postes."
        )
        return {
            "niveau": "rouge",
            "situation": situation_,
            "probleme": probleme,
            "action": action,
        }
    if risques:
        r = risques[0]
        probleme = (
            f"Si {r['court']} tombe, {r['nb_postes']} poste(s) perdent leur alimentation"
            + (
                " (secours inconnu ou incomplet)."
                if r["deficit_mw"] is None
                else f" (déficit de secours {r['deficit_mw']:.1f} MW)."
                if r["deficit_mw"]
                else " (reprise théorique suffisante)."
            )
        )
        if len(risques) > 1:
            probleme += f" {len(risques) - 1} autre(s) ouvrage(s) critique(s)."
        action = f"Ne rien consigner de plus sur {r['court']} et préparer la reprise des postes concernés."
        return {
            "niveau": "orange" if not r["deficit_mw"] else "rouge",
            "situation": situation_,
            "probleme": probleme,
            "action": action,
        }
    return {
        "niveau": "vert",
        "situation": situation_,
        "probleme": "Aucun nouveau risque N-1 détecté dans le modèle ; les fragilités structurelles restent à examiner.",
        "action": "Interpréter ce résultat avec les hypothèses du modèle et les données de secours.",
    }


# ============================================================================ détails (panneau du bas)
def detail_poste(
    conn, nom: str, instant: datetime, fictifs: list[str], pertes: list[str]
) -> dict:
    topo = topologie(conn)
    if nom not in topo.postes:
        raise KeyError(nom)
    p = topo.postes[nom]
    donnees = couverture(conn, instant)
    couvert = donnees["couvert"]
    reels = indisponibilites_reelles(conn, instant)
    hors = frozenset(reels) | frozenset(fictifs) | frozenset(pertes)
    sous_tension = moteur.jdb_sous_tension(topo, moteur.graphe(topo, hors))
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)
    etat = lambda i: etat_ouvrage(i, reels, fictifs, pertes) if couvert else "inconnu"
    situ_lignes = {
        l["nom"]: l["etat"] if couvert else "inconnu"
        for l in situation_lignes(topo, reels, fictifs, pertes, hors, instant)
    }

    schema = {
        "jeux_de_barres": [
            {
                "id": j,
                "libelle": topo.ouvrages[j].libelle,
                "etat": etat(j),
                "sous_tension": j in sous_tension if couvert else None,
            }
            for j in p.jeux_de_barres
        ],
        "couplage": {"id": p.couplage, "etat": etat(p.couplage)}
        if p.couplage
        else None,
        "departs": [
            {
                "ligne": l,
                "vers": topo.lignes[l].arrivee
                if topo.lignes[l].depart == nom
                else topo.lignes[l].depart,
                "jeu_de_barres": j,
                "disjoncteur": {
                    "id": p.disjoncteurs_lignes[l],
                    "etat": etat(p.disjoncteurs_lignes[l]),
                },
                "etat_ligne": situ_lignes[l],
            }
            for l, j in p.lignes.items()
        ],
        "transformateurs": [
            {
                "id": t.id,
                "puissance_mva": t.puissance_mva,
                "jeu_de_barres": t.jeu_de_barres,
                "disjoncteur": {"id": t.disjoncteur, "etat": etat(t.disjoncteur)},
                "en_service": t.id not in hors
                and t.disjoncteur not in hors
                and t.jeu_de_barres in sous_tension
                if couvert
                else None,
            }
            for t in p.transformateurs
        ],
    }

    tous = moteur.analyse_n1(topo, hors) if couvert else {}
    structurels = moteur.risques_structurels(topo) if couvert else {}
    menaces = [
        {
            "ouvrage": o,
            "libelle": topo.ouvrages[o].libelle,
            "court": libelle_court(topo, o),
            "nouveau": nom not in structurels.get(o, frozenset()),
        }
        for o, perdus in tous.items()
        if nom in perdus
    ]
    return {
        "nom": nom,
        "couvert": couvert,
        "avertissements": avertissements(topo, donnees),
        "alimente": nom in moteur.postes_alimentes(topo, hors) if couvert else None,
        "semaine": semaine,
        "saison": saison,
        "reprise": moteur.reprise_poste(topo, nom, semaine, saison),
        "consommation_annuelle": [
            {"semaine": s, "mw": round(v, 1)} for s, v in sorted(p.conso.items())
        ],
        "limites_reprise": p.reprise,
        "chemins": moteur.chemins(topo, hors, nom)
        if couvert
        else {"nombre": None, "chemins": []},
        "menaces": menaces,
        "schema": schema,
        "hypothese": "Schéma interne généré (règles de config/parametres.json), non fourni par EDF.",
    }


def situation_lignes(topo, reels, fictifs, pertes, hors, instant=None) -> list[dict]:
    res = []
    for l in topo.lignes.values():
        etat = etat_ouvrage(l.ouvrage, reels, fictifs, pertes)
        if etat == "en_service" and cause_ouverture(topo, l.nom, hors):
            etat = "ouverte"
        annotation = annotation_ligne(topo, l.nom, instant) if instant else None
        if etat == "en_service" and annotation and annotation.get("degrade"):
            etat = "degrade"
        res.append({"nom": l.nom, "etat": etat})
    return res


def detail_ligne(
    conn, nom: str, instant: datetime, fictifs: list[str], pertes: list[str]
) -> dict:
    topo = topologie(conn)
    if nom not in topo.lignes:
        raise KeyError(nom)
    l = topo.lignes[nom]
    donnees = couverture(conn, instant)
    couvert = donnees["couvert"]
    reels = indisponibilites_reelles(conn, instant)
    hors = frozenset(reels) | frozenset(fictifs) | frozenset(pertes)
    etat = next(
        x["etat"]
        for x in situation_lignes(topo, reels, fictifs, pertes, hors)
        if x["nom"] == nom
    )
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)

    # Conséquence si la ligne tombait (ou, si elle est déjà hors service, ce qu'elle coupe déjà)
    if not couvert:
        perdus = frozenset()
    elif (
        l.ouvrage in hors
    ):  # déjà hors service : les postes qu'elle coupe en ce moment (qu'elle seule réalimenterait)
        perdus = moteur.postes_alimentes(
            topo, hors - {l.ouvrage}
        ) - moteur.postes_alimentes(topo, hors)
    else:
        perdus = moteur.analyse_n1(topo, hors).get(l.ouvrage, frozenset())
    nouveaux = (
        perdus - moteur.risques_structurels(topo).get(l.ouvrage, frozenset())
        if couvert
        else frozenset()
    )
    annotation = annotation_ligne(topo, nom, instant)
    if etat == "en_service" and annotation and annotation.get("degrade"):
        etat = "degrade"
    if not couvert:
        etat = "inconnu"

    debut, fin = instant - timedelta(hours=72), instant + timedelta(hours=72)
    courbe = [
        {"instant": r.instant, "mw": round(r.mw, 1)}
        for r in conn.execute(
            text("""
        SELECT t.instant, t.mw FROM transits t WHERE t.ligne_id = :id AND t.instant BETWEEN :d AND :f
        ORDER BY t.instant"""),
            {"id": l.id_db, "d": debut, "f": fin},
        )
    ]
    periodes = [
        dict(r._mapping)
        for r in conn.execute(
            text("""
        SELECT debut, fin, source, motif FROM etats_lignes WHERE ligne_id = :id ORDER BY debut"""),
            {"id": l.id_db},
        )
    ]
    precedente = next(
        (p for p in reversed(periodes) if p["fin"] and p["fin"] <= instant), None
    )
    en_cours = next(
        (
            p
            for p in periodes
            if p["debut"] <= instant and (p["fin"] is None or p["fin"] > instant)
        ),
        None,
    )
    suivante = next((p for p in periodes if p["debut"] > instant), None)
    return {
        "nom": nom,
        "couvert": couvert,
        "avertissements": avertissements(topo, donnees),
        "ouvrage": l.ouvrage,
        "depart": l.depart,
        "arrivee": l.arrivee,
        "etat": etat,
        "annotation": annotation.get("texte") if annotation else None,
        "ouverte_par": cause_ouverture(topo, nom, hors) if couvert else None,
        "longueur_km": longueur_km(topo, nom),
        "transit_mw": transits(conn, instant).get(nom)
        if etat in ("en_service", "degrade")
        else None,
        "courbe_transit": courbe,
        "contraintes": contraintes(conn).get(nom, []),
        "si_perte": {
            "postes": [
                moteur.reprise_poste(topo, p, semaine, saison) for p in sorted(perdus)
            ],
            "nouveau": bool(nouveaux) if couvert else None,
        },
        "consignations": {
            "precedente": precedente,
            "en_cours": en_cours,
            "suivante": suivante,
            "nombre_total": len(periodes),
        },
    }


# ============================================================================ frise des risques
def frise(
    conn, debut: datetime, fin: datetime, fictifs: list[str], pertes: list[str]
) -> list[dict]:
    """Le niveau de risque du réseau tout au long d'une période, par segments où la configuration ne change pas.
    Sert à colorer la barre du temps : on voit d'un coup d'œil les périodes où les travaux fragilisent le réseau."""
    topo = topologie(conn)
    periodes = [
        (r.nom, r.debut, r.fin)
        for r in conn.execute(
            text("""
        SELECT l.nom, e.debut, e.fin FROM etats_lignes e JOIN lignes l ON l.id = e.ligne_id
        WHERE e.etat NOT IN ('en_service', 'inconnu', 'degrade') AND e.debut < :f AND coalesce(e.fin, :f) > :d"""),
            {"d": debut, "f": fin},
        )
    ]
    bornes = [
        t
        for r in conn.execute(
            text("SELECT debut, fin FROM couvertures WHERE debut < :f AND fin > :d"),
            {"d": debut, "f": fin},
        )
        for t in (r.debut, r.fin)
        if debut < t < fin
    ]
    instants = sorted(
        {debut}
        | set(bornes)
        | {t for _, d, f in periodes for t in (d, f) if t and debut < t < fin}
    )
    simules = frozenset(fictifs) | frozenset(pertes)
    segments = []
    for k, t in enumerate(instants):
        couvert = couverture(conn, t)["couvert"]
        hors = frozenset(indisponibilites_reelles(conn, t)) | simules
        alim = moteur.postes_alimentes(topo, hors) if couvert else frozenset()
        nouveaux = moteur.risques_nouveaux(topo, hors) if couvert else {}
        menaces = (set().union(*nouveaux.values()) if nouveaux else set()) & alim
        coupes = len(topo.postes) - len(alim) if couvert else None
        niveau = (
            ("rouge" if coupes else ("orange" if menaces else "vert"))
            if couvert
            else "orange"
        )
        seg = {
            "debut": t,
            "fin": instants[k + 1] if k + 1 < len(instants) else fin,
            "niveau": niveau,
            "couvert": couvert,
            "indisponibles": len(hors),
            "postes_sans_alimentation": coupes,
            "postes_menaces": len(menaces) if couvert else None,
        }
        precedent = segments[-1] if segments else None
        if precedent and all(
            precedent[c] == seg[c]
            for c in (
                "couvert",
                "niveau",
                "indisponibles",
                "postes_sans_alimentation",
                "postes_menaces",
            )
        ):
            precedent["fin"] = seg["fin"]
        else:
            segments.append(seg)
    return segments
