"""La « situation » du réseau à un instant : ce que l'interface et les rapports affichent.

Une situation = l'état réel du réseau à une date (historique 2025 ou prévisionnel 2027, lu dans la base)
              + des consignations fictives ajoutées par l'utilisateur (simulation)
              + des pertes d'ouvrages simulées (« et si cet ouvrage tombait ? »).

Ce module fait le lien entre la base de données et le moteur d'analyse (backend/moteur.py).
"""

import hashlib
import math
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime, timedelta
from threading import RLock

from sqlalchemy import text

from backend import annotations as notes, modele, moteur
from backend.modele import CONSIGNABLES, Topologie

_topologie: Topologie | None = None
_contraintes: dict[str, list[str]] | None = None
_verrou = RLock()
# Ouvrages en travaux que l'utilisateur remet en service pour la durée d'une requête (plan de secours appliqué).
RESTITUES: ContextVar[frozenset] = ContextVar("restitues", default=frozenset())


# ============================================================================ chargement (une seule fois)
def topologie(conn) -> Topologie:
    global _topologie
    params = modele.lire_parametres()
    with _verrou:
        if _topologie is None or _topologie.params != params:
            invalider()
            _topologie = modele.charger(conn, params)
        return _topologie


def invalider():
    """À appeler après un import de données ou un changement de paramètres."""
    global _topologie, _contraintes
    with _verrou:
        _topologie, _contraintes = None, None


def contraintes(conn) -> dict[str, list[str]]:
    """Textes de contraintes associés à la consignation de chaque ligne (feuille EDF contraintes_texte)."""
    global _contraintes
    with _verrou:
        if _contraintes is None:
            valeurs = {}
            for r in conn.execute(
                text("""SELECT l.nom, c.numero, c.texte FROM contraintes c
                                          JOIN lignes l ON l.id = c.ligne_id ORDER BY l.nom, c.numero""")
            ):
                valeurs.setdefault(r.nom, []).append(r.texte)
            _contraintes = valeurs
        return _contraintes


def lire_ids(topo: Topologie, texte: str | None) -> list[str]:
    """'L:Poste10-Poste24,JDB:Poste10:1' -> liste d'ouvrages, en vérifiant qu'ils existent et sont consignables."""
    ids = [i.strip() for i in (texte or "").split(",") if i.strip()]
    return list(dict.fromkeys(resoudre_id(topo, i) for i in ids))


def resoudre_id(topo: Topologie, identifiant: str) -> str:
    i = topo.aliases.get(identifiant, identifiant)
    o = topo.ouvrages.get(i)
    if o is None or o.type not in CONSIGNABLES:
        raise ValueError(f"Ouvrage inconnu ou non consignable : {identifiant}")
    return i


@dataclass(frozen=True)
class Consignation:
    id: str
    debut: datetime | None = None
    fin: datetime | None = None
    motif: str = "Consignation fictive"

    def active(self, instant: datetime) -> bool:
        return (self.debut is None or self.debut <= instant) and (
            self.fin is None or instant < self.fin
        )


def actif(periode: dict, instant: datetime) -> bool:
    debut, fin = periode.get("debut"), periode.get("fin")
    return (not debut or datetime.fromisoformat(str(debut)) <= instant) and (
        not fin or instant < datetime.fromisoformat(str(fin))
    )


# ============================================================================ données de la base
def etats_observes(conn, topo: Topologie, instant: datetime) -> dict[str, dict]:
    """Les lignes consignées à cet instant d'après l'historique ou le prévisionnel."""
    lignes = conn.execute(
        text("SELECT nom, etat, source, motif, fin FROM etat_reseau(:t)"),
        {"t": instant},
    )
    etats = {
        f"L:{r.nom}": {
            "etat": r.etat,
            "origine": r.source,
            "motif": r.motif,
            "fin": r.fin,
        }
        for r in lignes
    }
    etats.update(etats_equipements(topo, instant))
    for i in RESTITUES.get():
        if i in etats:
            etats[i] = {"etat": "en_service", "origine": "simulation", "motif": "Restitué (plan de secours simulé)", "fin": None}
    return etats


def etats_equipements(topo: Topologie, instant: datetime) -> dict:
    return {
        topo.aliases[str(e["id"])]: {**periode, "origine": "configuration"}
        for e in topo.params.get("configuration", {}).get("equipements", [])
        for periode in e.get("periodes", [])
        if actif(periode, instant)
    }


def signature(hors) -> str:
    """Empreinte d'une situation : l'ensemble exact des ouvrages indisponibles. Deux dates qui ont la même
    empreinte ont le même schéma de réseau (mêmes lignes, disjoncteurs, transformateurs hors service)."""
    return hashlib.sha1(",".join(sorted(hors)).encode()).hexdigest()[:12]


def ouvrages_hors(etats: dict) -> frozenset:
    return frozenset(
        i
        for i, e in etats.items()
        if e["etat"]
        not in (
            "en_service",
            "inconnu",
            "degrade",
        )
    )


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
        etat = reels[i]["etat"]
        return "consigne" if etat == "travaux" else etat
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
    if not donnees["couvert"]:
        textes.append(donnees["libelle"])
    return textes + donnees.get("hypotheses", [])


def annotations_actives(conn, topo: Topologie, instant: datetime) -> dict[str, list[dict]]:
    """{ouvrage : annotations qui s'appliquent à cet instant}.
    Deux origines : les notes saisies par les utilisateurs (table annotations) et celles de la configuration
    (HTB_CONFIG, par numéro de ligne), présentées sous la même forme."""
    res = notes.actives_par_ouvrage(conn, instant)
    par_id = {str(l.id_db): l.ouvrage for l in topo.lignes.values()}
    for a in topo.params.get("configuration", {}).get("annotations", []):
        ouvrage = par_id.get(str(a.get("ligne_id")))
        if ouvrage and actif(a, instant):
            res.setdefault(ouvrage, []).append({
                "id": None, "ouvrage": ouvrage, "texte": a["texte"], "degrade": bool(a.get("degrade")),
                "debut": a.get("debut"), "fin": a.get("fin"), "auteur": "configuration", "cree_le": None,
            })
    return res


def annotation_ligne(topo: Topologie, nom: str, instant: datetime, annots: dict | None = None) -> dict | None:
    """Résumé des annotations actives d'une ligne : textes réunis, « degrade » si l'une d'elles le dit."""
    liste = (annots or {}).get(topo.lignes[nom].ouvrage, [])
    if not liste:
        return None
    return {"texte": " · ".join(a["texte"] for a in liste), "degrade": any(a["degrade"] for a in liste), "liste": liste}


def total_connu(details: list[dict], cle: str) -> float | None:
    valeurs = [d[cle] for d in details]
    return None if any(v is None for v in valeurs) else round(sum(valeurs), 1)


# ============================================================================ la situation complète
def situation(
    conn,
    instant: datetime,
    fictifs: list[str],
    pertes: list[str],
    consignations: tuple[Consignation, ...] = (),
) -> dict:
    topo = topologie(conn)
    return construire_situation(
        topo,
        instant,
        fictifs,
        pertes,
        couverture(conn, instant),
        etats_observes(conn, topo, instant),
        transits(conn, instant),
        contraintes(conn),
        consignations,
        annotations_actives(conn, topo, instant),
    )


def construire_situation(
    topo, instant, fictifs, pertes, donnees, reels, flux, textes, consignations=(), annots=None
) -> dict:
    actives = {c.id: c for c in consignations if c.active(instant)}
    fictifs = list(dict.fromkeys([*fictifs, *actives]))
    hors = ouvrages_hors(reels) | frozenset(fictifs) | frozenset(pertes)
    alimentes = (
        moteur.postes_alimentes(topo, hors) if donnees["couvert"] else frozenset()
    )
    nouveaux = moteur.risques_nouveaux(topo, hors) if donnees["couvert"] else {}
    structurels = moteur.risques_structurels(topo) if donnees["couvert"] else {}
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)
    reprise = lambda p: moteur.reprise_poste(topo, p, semaine, saison)

    # Le contrat historique inclut les fragilités structurelles, en complément
    # des risques supplémentaires mis en évidence sur la carte.
    from backend.situation import analyse_compat

    robustesse = analyse_compat(topo, hors, donnees["couvert"])
    if not donnees["couvert"]:
        robustesse = {**robustesse, "score": None}
    isoles = set(robustesse["postes_isoles"])
    postes_bilan = sorted(isoles | set(robustesse["postes_a_risque"]))
    bilan_postes = [{**reprise(nom), "isole": nom in isoles} for nom in postes_bilan]

    # ---- ouvrages indisponibles (réels, fictifs, pertes simulées)
    indisponibles = []
    for i in sorted(hors):
        o = topo.ouvrages[i]
        r = reels.get(i, {})
        simulation = actives.get(i)
        indisponibles.append(
            {
                "id": i,
                "type": o.type,
                "libelle": o.libelle,
                "poste": o.poste,
                "ligne": o.ligne,
                "etat": etat_ouvrage(i, reels, fictifs, pertes),
                "origine": "simulation"
                if i in fictifs or i in pertes
                else r.get("origine"),
                "motif": simulation.motif if simulation else r.get("motif"),
                "fin": simulation.fin if simulation else r.get("fin"),
                "contraintes": textes.get(o.ligne, []) if o.type == "ligne" else [],
            }
        )

    # ---- lignes : état, transit, criticité
    menaces_par_ouvrage = {o: sorted(p) for o, p in nouveaux.items()}
    lignes = []
    for l in topo.lignes.values():
        annotation = annotation_ligne(topo, l.nom, instant, annots)
        etat, cause = etat_ligne(
            topo, l.nom, reels, fictifs, pertes, hors, annotation, donnees["couvert"]
        )
        contr = (
            textes.get(l.nom, [])
            if etat not in ("en_service", "inconnu", "degrade")
            else []
        )
        consigne = actives.get(l.ouvrage)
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
                "annotations": annotation["liste"] if annotation else [],
                "motif": consigne.motif
                if consigne
                else reels.get(l.ouvrage, {}).get("motif"),
                "contraintes": contr,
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
                "id": p.id_db,
                "nom": p.nom,
                "lat": p.lat,
                "lon": p.lon,
                "statut": statut,
                "menace": statut == "alimente" and p.nom in menaces,
                "fragile_par_construction": p.nom in fragiles,
                "equipements_indisponibles": sorted(internes),
                "annotations": (annots or {}).get(f"P:{p.nom}", []),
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
        "signature": signature(hors) if donnees["couvert"] else None,
        "kpis": kpis,
        "robustesse": robustesse,
        "bilan_postes": bilan_postes,
        "message": resume,
        "indisponibles": indisponibles,
        "lignes": lignes,
        "contraintes_actives": [
            {
                "ligne": l["nom"],
                "etat": l["etat"],
                "ouverte_par": l["ouverte_par"],
                "textes": l["contraintes"],
            }
            for l in lignes
            if l["contraintes"]
        ],
        "equipements": [
            {
                **vars(o),
                "etat": etat_ouvrage(i, reels, fictifs, pertes)
                if donnees["couvert"]
                else "inconnu",
            }
            for i, o in topo.ouvrages.items()
            if o.type != "ligne"
        ],
        "postes": postes,
        "coupes": coupes,
        "risques": risques,
        "risques_structurels": len(structurels),
        "annotations": [a for liste in (annots or {}).values() for a in liste],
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
    conn,
    nom: str,
    instant: datetime,
    fictifs: list[str],
    pertes: list[str],
    consignations: tuple[Consignation, ...] = (),
) -> dict:
    topo = topologie(conn)
    return detail_poste_etat(
        topo,
        nom,
        instant,
        fictifs,
        pertes,
        couverture(conn, instant),
        etats_observes(conn, topo, instant),
        consignations,
        annotations_actives(conn, topo, instant),
        notes.lister(conn, f"P:{nom}", instant),
    )


def detail_poste_etat(
    topo, nom, instant, fictifs, pertes, donnees, reels, consignations=(), annots=None, notes_poste=None
) -> dict:
    if nom not in topo.postes:
        raise KeyError(nom)
    p = topo.postes[nom]
    couvert = donnees["couvert"]
    fictifs = [*fictifs, *(c.id for c in consignations if c.active(instant))]
    hors = ouvrages_hors(reels) | frozenset(fictifs) | frozenset(pertes)
    sous_tension = (
        moteur.jdb_sous_tension(topo, moteur.graphe(topo, hors)) if couvert else set()
    )
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)
    etat = lambda i: etat_ouvrage(i, reels, fictifs, pertes) if couvert else "inconnu"
    situ_lignes = {
        l: etat_ligne(
            topo,
            l,
            reels,
            fictifs,
            pertes,
            hors,
            annotation_ligne(topo, l, instant, annots),
            couvert,
        )[0]
        for l in p.lignes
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
        "code": p.code,
        "tension_kv": p.tension_kv,
        "lat": p.lat,
        "lon": p.lon,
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
        "annotations": notes_poste if notes_poste is not None else (annots or {}).get(f"P:{nom}", []),
        "hypothese": "Schéma interne généré (règles de config/parametres.json), non fourni par EDF.",
    }


def etat_ligne(topo, nom, reels, fictifs, pertes, hors, annotation, couvert) -> tuple:
    if not couvert:
        return "inconnu", None
    etat = etat_ouvrage(topo.lignes[nom].ouvrage, reels, fictifs, pertes)
    if etat in ("en_service", "degrade"):
        cause = cause_ouverture(topo, nom, hors)
        if cause:
            return "ouverte", cause
        if annotation and annotation.get("degrade"):
            return "degrade", None
    return etat, None


def detail_ligne(
    conn,
    nom: str,
    instant: datetime,
    fictifs: list[str],
    pertes: list[str],
    consignations: tuple[Consignation, ...] = (),
) -> dict:
    topo = topologie(conn)
    if nom not in topo.lignes:
        raise KeyError(nom)
    l = topo.lignes[nom]
    donnees = couverture(conn, instant)
    couvert = donnees["couvert"]
    reels = etats_observes(conn, topo, instant)
    actives = {c.id: c for c in consignations if c.active(instant)}
    fictifs = [*fictifs, *actives]
    hors = ouvrages_hors(reels) | frozenset(fictifs) | frozenset(pertes)
    annotation = annotation_ligne(topo, nom, instant, annotations_actives(conn, topo, instant))
    etat, cause = etat_ligne(
        topo, nom, reels, fictifs, pertes, hors, annotation, couvert
    )
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)

    # Conséquence si la ligne tombait (ou, si elle est déjà hors service, ce qu'elle coupe déjà)
    if not couvert:
        perdus = frozenset()
    elif l.ouvrage in hors or cause:
        # Postes qui seraient réalimentés par le seul rétablissement de l'ouvrage ouvert.
        perdus = moteur.postes_alimentes(
            topo, hors - {cause or l.ouvrage}
        ) - moteur.postes_alimentes(topo, hors)
    else:
        perdus = moteur.analyse_n1(topo, hors).get(l.ouvrage, frozenset())
    nouveaux = (
        perdus - moteur.risques_structurels(topo).get(l.ouvrage, frozenset())
        if couvert
        else frozenset()
    )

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
    periodes.extend(
        {"debut": c.debut, "fin": c.fin, "source": "simulation", "motif": c.motif}
        for c in consignations
        if c.id == l.ouvrage and c.debut is not None
    )
    periodes.sort(key=lambda p: p["debut"])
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
        "id": l.id_db,
        "nom": nom,
        "code": l.code,
        "tension_kv": l.tension_kv,
        "couvert": couvert,
        "avertissements": avertissements(topo, donnees),
        "ouvrage": l.ouvrage,
        "depart": l.depart,
        "arrivee": l.arrivee,
        "etat": etat,
        "annotation": annotation.get("texte") if annotation else None,
        # toutes les notes de la ligne (y compris hors période, marquées « active » : false) + celles de la configuration
        "annotations": notes.lister(conn, l.ouvrage, instant)
        + [a for a in (annotation or {}).get("liste", []) if a["id"] is None],
        "ouverte_par": cause,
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
def instants_de_changement(conn, topo, debut, fin, consignations=()):
    periodes = [
        (r.debut, r.fin)
        for r in conn.execute(
            text("""
            SELECT debut, fin FROM etats_lignes
            WHERE etat NOT IN ('en_service', 'inconnu', 'degrade')
              AND debut < :f AND coalesce(fin, :f) > :d
            """),
            {"d": debut, "f": fin},
        )
    ]
    periodes.extend(
        (r.debut, r.fin)
        for r in conn.execute(
            text("SELECT debut, fin FROM couvertures WHERE debut < :f AND fin > :d"),
            {"d": debut, "f": fin},
        )
    )
    periodes.extend(
        tuple(
            datetime.fromisoformat(p[cle]) if p.get(cle) else None
            for cle in ("debut", "fin")
        )
        for e in topo.params.get("configuration", {}).get("equipements", [])
        for p in e.get("periodes", [])
    )
    periodes.extend((c.debut, c.fin) for c in consignations)
    return sorted(
        {debut} | {t for d, f in periodes for t in (d, f) if t and debut < t < fin}
    )


def frise(
    conn,
    debut: datetime,
    fin: datetime,
    fictifs: list[str],
    pertes: list[str],
    consignations: tuple[Consignation, ...] = (),
) -> list[dict]:
    """Niveau de risque par segment temporel, avec les bornes des simulations datées."""
    topo = topologie(conn)
    instants = instants_de_changement(conn, topo, debut, fin, consignations)
    simules = frozenset(fictifs) | frozenset(pertes)
    segments = []
    for k, t in enumerate(instants):
        couvert = couverture(conn, t)["couvert"]
        hors = (
            ouvrages_hors(etats_observes(conn, topo, t))
            | simules
            | {c.id for c in consignations if c.active(t)}
        )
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
            "signature": signature(hors) if couvert else None,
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
                "signature",
            )
        ):
            precedent["fin"] = seg["fin"]
        else:
            segments.append(seg)
    return segments
