"""Solutions de secours : après un incident (tempête) ou avant une consignation, comment remettre le réseau en
sécurité, quitte à restituer des ouvrages en travaux ? Combien de temps cela prend-il ? Est-ce que ça tient
électriquement ?

L'algorithme, en quatre temps :

  1. DIAGNOSTIC de la situation : postes coupés, postes menacés par une panne de plus (perte supplémentaire), et en tempête les
     lignes doubles dont les deux circuits peuvent tomber ensemble (mêmes pylônes). Flux, tensions et
     transformateurs sont calculés par backend/electrique.py (lois de Kirchhoff, Newton-Raphson).

  2. RECHERCHE EXACTE des combinaisons d'ouvrages à restituer (1, 2 ou 3 actions parmi les ouvrages en travaux,
     jamais les ouvrages détruits). Chaque ouvrage restitué peut refermer une boucle et supprimer des « ponts »
     (lignes dont la perte isole des postes) : c'est le problème d'augmentation de la connexité d'un réseau.
     Il est difficile en général, mais il y a ici peu d'ouvrages en travaux : on énumère toutes les
     combinaisons, des plus petites aux plus grandes, et on écarte celles qui contiennent déjà une solution
     complète (une action de plus ne peut que rallonger le délai). Le résultat est donc optimal.

  3. VÉRIFICATION PHYSIQUE de chaque combinaison : un chemin dans le graphe ne suffit pas, il faut que les lignes
     portent le report de charge (en permanence et après une panne de plus), que la tension reste dans la plage
     et que les transformateurs tiennent.

  4. CLASSEMENT : on ne garde que les solutions qu'aucune autre ne bat sur tous les critères à la fois (front de
     Pareto) : postes coupés, postes menacés, contraintes électriques, délai, nombre d'actions, risque météo.
     Délai : les équipes travaillent en parallèle (ordonnancement « la plus longue tâche d'abord »).
     Pendant ce délai, les postes coupés sont repris autant que possible par le réseau 20 kV (HTA).

Les hypothèses (délais de restitution, équipes, limites électriques, production) sont dans config/secours.json.
"""

import json
import math
from dataclasses import dataclass, field
from datetime import datetime
from itertools import combinations
from pathlib import Path

from sqlalchemy import text

from backend import electrique, hta as reseau_hta, meteo_horaire, moteur
from backend.electrique import CaracLigne
from backend.modele import Topologie
from commun.configuration import lire_json

RACINE = Path(__file__).resolve().parent.parent
CONFIG = RACINE / "config" / "secours.json"


def lire_config() -> dict:
    return lire_json(CONFIG, "HTB_SECOURS")


# ============================================================================ données (base, sinon valeurs par défaut)
@dataclass
class Donnees:
    carac: dict[str, CaracLigne]
    liens_hta: dict[str, list[dict]] = field(default_factory=dict)   # poste secouru -> liens
    proba: dict[str, float] = field(default_factory=dict)            # ligne -> probabilité de défaut (aujourd'hui)
    meteo: dict = field(default_factory=dict)                        # résumé de la météo utilisée
    origine_carac: str = "valeurs par défaut"
    caracteristiques_meteo: dict[str, dict] = field(default_factory=dict)


def _table(conn, nom: str) -> bool:
    return bool(conn.execute(text("SELECT to_regclass(:t)"), {"t": nom}).scalar())


def charger_donnees(conn, topo: Topologie, instant: datetime) -> Donnees:
    reseau = json.loads((RACINE / "config/caracteristiques_reseau.json").read_text(encoding="utf-8"))
    defaut = reseau["conducteurs"]["almelec_228"]
    sinuo = reseau["type_pose"]["sinuosite"]["aerien"]
    carac, origine, lignes = {}, "valeurs par défaut (Almélec 228 mm², aérien)", []
    if _table(conn, "caracteristiques_lignes"):
        lignes = conn.execute(text("""SELECT l.nom, c.* FROM caracteristiques_lignes c JOIN lignes l ON l.id = c.ligne_id""")).mappings().all()
        for r in lignes:
            carac[r["nom"]] = CaracLigne(r["r_ohm"], r["x_ohm"], r["b_us"], r["s_max_hiver_mva"], r["s_max_ete_mva"],
                                         r["type_pose"], r["longueur_trace_km"])
        if lignes:
            origine = "caractéristiques créées (scripts/enrichir_reseau.py)"
    for nom in topo.lignes:
        carac.setdefault(nom, electrique.carac_defaut(topo, nom, defaut, sinuo))

    liens = {}
    if _table(conn, "liens_secours_hta"):
        for r in conn.execute(text("""SELECT a.nom AS secouru, b.nom AS secours, s.* FROM liens_secours_hta s
                                       JOIN postes a ON a.id = s.poste_secouru_id JOIN postes b ON b.id = s.poste_secours_id""")).mappings():
            liens.setdefault(r["secouru"], []).append(
                {"secours": r["secours"], "hiver": r["capacite_hiver_mw"], "ete": r["capacite_ete_mw"],
                 "delai_min": r["delai_min"], "telecommande": r["telecommande"], "distance_km": r["distance_km"]})

    lignes_meteo = {r["nom"]: r for r in lignes if r["nom"] in topo.lignes}
    return Donnees(carac=carac, liens_hta=liens, origine_carac=origine, caracteristiques_meteo=lignes_meteo)


def _nombre(valeur, minimum=-math.inf, maximum=math.inf) -> bool:
    return isinstance(valeur, (int, float)) and not isinstance(valeur, bool) and math.isfinite(valeur) and minimum <= valeur <= maximum


def _mesures_completes(c: dict, conditions: dict) -> bool:
    """Exiger uniquement les variables utilisées par les portions réellement présentes."""
    total, souterrain = c.get("longueur_trace_km"), c.get("longueur_souterraine_km")
    if not _nombre(total, 0) or not _nombre(souterrain, 0, total):
        return False
    if total > souterrain and not (
            _nombre(conditions.get("rafale_kmh"), 0)
            and all(isinstance(conditions.get(k), bool) for k in ("neige", "verglas", "orage"))):
        return False
    return not souterrain or _nombre(conditions.get("temperature_c"))


def _probabilite_journaliere(c: dict, conditions: dict, f: dict) -> float | None:
    """Modèle journalier de fragilité évalué avec les conditions de l’heure consultée."""
    if not _mesures_completes(c, conditions):
        return None
    a, s = f["aerien"]["par_jour"], f["souterrain"]["par_jour"]
    l_sout = c["longueur_souterraine_km"]
    l_aer = c["longueur_trace_km"] - l_sout
    lam = 0.0
    if l_aer:
        raf = conditions["rafale_kmh"]
        lam_aer = f["aerien"]["fond_par_an"] / 365 + (
            a["rafale_130"] if raf >= 130 else a["rafale_100_130"] if raf >= 100 else a["rafale_80_100"] if raf >= 80 else 0)
        lam_aer += sum(a[k] * conditions[k] for k in ("orage", "neige", "verglas"))
        lam += l_aer / 100 * lam_aer
    if l_sout:
        lam += l_sout / 100 * (f["souterrain"]["fond_par_an"] / 365 + s["chaleur_35"] * (conditions["temperature_c"] >= 35))
    return 1 - math.exp(-lam)


def actualiser_meteo(topo: Topologie, instant: datetime, d: Donnees, poste: str | None = None) -> None:
    """Même service, journée, heure et grille Open-Meteo que la carte, sans accès SQL."""
    reponse = meteo_horaire.service.lire(instant.date())
    grille = meteo_horaire.grille_pour_instant(reponse, instant)
    d.proba = {}
    d.meteo = {"source": "aucune", "jour": instant.date().isoformat(),
               "texte": reponse.get("raison") or "Aucune donnée météo disponible à cette heure.",
               "couverture": {"lignes_renseignees": 0, "lignes_total": len(topo.lignes)}}
    if grille is None:
        return
    heure = datetime.fromtimestamp(grille["instant"], meteo_horaire.PARIS)
    fournisseur = reponse.get("fournisseur", "open_meteo")
    d.meteo.update(source=fournisseur, modele=reponse.get("source"),
                  heure=heure.strftime("%Y-%m-%dT%H:00"),
                  texte=f"{reponse.get('source') or 'Météo'} du {heure:%d/%m/%Y} à {heure:%H}:00")
    cible = topo.postes.get(poste)
    if cible and _nombre(cible.lat, -90, 90) and _nombre(cible.lon, -180, 180):
        d.meteo["conditions"] = meteo_horaire.conditions_au_point(grille, cible.lat, cible.lon)
    fragilite = json.loads((RACINE / "config/fragilite_climatique.json").read_text(encoding="utf-8"))
    max_rafale = (None, None)
    for nom, c in d.caracteristiques_meteo.items():
        ligne = topo.lignes[nom]
        debut, fin = topo.postes[ligne.depart], topo.postes[ligne.arrivee]
        if not all(_nombre(p.lat, -90, 90) and _nombre(p.lon, -180, 180) for p in (debut, fin)):
            continue
        conditions = meteo_horaire.conditions_au_point(grille, (debut.lat + fin.lat) / 2, (debut.lon + fin.lon) / 2)
        p = _probabilite_journaliere(c, conditions, fragilite)
        if p is not None:
            d.proba[nom] = p
        rafale = conditions["rafale_kmh"]
        if _nombre(rafale, 0) and (max_rafale[1] is None or rafale > max_rafale[1]):
            max_rafale = (nom, rafale)
    d.meteo["couverture"]["lignes_renseignees"] = len(d.proba)
    if max_rafale[1] is not None:
        d.meteo.update(rafale_max_kmh=round(max_rafale[1]), ligne_plus_ventee=max_rafale[0])


# ============================================================================ diagnostic d'une configuration
def _doubles(topo: Topologie) -> list[tuple[str, str]]:
    """Les lignes doubles : deux circuits _A/_B sur les mêmes pylônes."""
    paires = {}
    for nom in topo.lignes:
        if nom[-2:] in ("_A", "_B"):
            paires.setdefault(nom[:-2], []).append(nom)
    return [tuple(sorted(v)) for v in paires.values() if len(v) == 2]


def diagnostic(topo: Topologie, hors: frozenset, semaine: int, saison: str, d: Donnees, cfg: dict,
               tempete: bool, avec_flux: bool = True) -> dict:
    reference = moteur.postes_alimentes(topo, frozenset())
    alim = moteur.postes_alimentes(topo, hors)
    coupes = sorted(reference - alim)
    nouveaux = moteur.risques_nouveaux(topo, hors)
    menaces = {}
    for o, perdus in nouveaux.items():
        for p in perdus & alim:
            menaces.setdefault(p, []).append(o)
    mode_commun = {}
    if tempete and cfg.get("tempete", {}).get("mode_commun_doubles_circuits", True):
        for a, b in _doubles(topo):
            la, lb = f"L:{a}", f"L:{b}"
            if not (moteur.ligne_active(topo, a, hors) and moteur.ligne_active(topo, b, hors)):
                continue
            perdus = (alim - moteur.postes_alimentes(topo, hors | {la, lb})) - (
                reference - moteur.postes_alimentes(topo, frozenset({la, lb})))
            for p in perdus:
                if p not in menaces:
                    mode_commun.setdefault(p, []).append(a.rsplit("_", 1)[0])
    conso = lambda p: topo.postes[p].conso.get(semaine) or 0.0

    # risque météo : MW qu'on s'attend à perdre aujourd'hui = somme(proba de défaut x MW coupés par ce défaut)
    # Une ligne inactive ne contribue pas au risque ; une ligne active non renseignée rend le total inconnu.
    meteo_complete = all(_nombre(d.proba.get(nom), 0, 1) for nom in topo.lignes if moteur.ligne_active(topo, nom, hors))
    risque_mw, p_aucune = 0.0, 1.0
    for o, perdus in moteur.analyse_n1(topo, hors).items():
        ligne = topo.ouvrages[o].ligne if topo.ouvrages[o].type == "ligne" else None
        p = d.proba.get(ligne, 0.0) if ligne else 0.0
        p = p if _nombre(p, 0, 1) else 0.0
        risque_mw += p * sum(conso(x) for x in perdus)
        p_aucune *= 1 - p
    if tempete:
        for a, b in _doubles(topo):
            if moteur.ligne_active(topo, a, hors) and moteur.ligne_active(topo, b, hors):
                perdus = alim - moteur.postes_alimentes(topo, hors | {f"L:{a}", f"L:{b}"})
                p = d.proba.get(a, 0.0)
                p = p if _nombre(p, 0, 1) else 0.0
                risque_mw += p * sum(conso(x) for x in perdus)

    res = {"alimentes": alim, "coupes": coupes, "menaces": menaces, "mode_commun": mode_commun,
           "risque_mw": round(risque_mw, 3) if meteo_complete else None,
           "proba_coupure": round(1 - p_aucune, 4) if meteo_complete else None,
           "flux": None, "surcharges": [], "tensions": [], "n1_flux": [], "transfos": []}
    if avec_flux:
        e = cfg.get("electrique", {})
        flux = electrique.ecoulement(topo, hors, semaine, saison, d.carac, cfg)
        res["flux"] = flux
        res["surcharges"] = sorted(({"ligne": k, **v} for k, v in flux["lignes"].items() if v["charge_pct"] > 100),
                                   key=lambda x: -x["charge_pct"])
        res["tensions"] = [{"poste": k, **v} for k, v in flux["postes"].items()
                           if not e.get("tension_min_pu", 0.9) <= v["u_pu"] <= e.get("tension_max_pu", 1.1)]
        res["n1_flux"] = flux["n1"]
        res["transfos"] = flux["transfos"]
        res["converge"] = flux["converge"]
    return res


def _contraintes(diag: dict) -> tuple[set, set]:
    elec = ({("ligne", x["ligne"]) for x in diag["surcharges"]} | {("tension", x["poste"]) for x in diag["tensions"]}
            | {("transfo", x["poste"]) for x in diag["transfos"]})
    return elec, {(x["ligne"], x["perte"]) for x in diag["n1_flux"]}


def _cle(diag: dict, cible: str | None = None, base: dict | None = None) -> tuple:
    """Ce qu'on cherche à réduire, du plus grave au moins grave.
    Avec un poste cible : son alimentation, puis sa tenue à une perte supplémentaire, puis les contraintes électriques que le plan
    CRÉE (celles qui existaient déjà ailleurs ne lui sont pas imputées)."""
    elec, n1 = _contraintes(diag)
    nc = 0 if diag.get("converge", True) else 99
    if cible is None:
        return (len(diag["coupes"]), len(diag["menaces"]), len(diag["mode_commun"]), len(elec) + nc, len(n1))
    elec0, n10 = _contraintes(base) if base else (set(), set())
    return (int(cible in diag["coupes"]), int(cible in diag["menaces"]), int(cible in diag["mode_commun"]),
            len(elec - elec0) + nc, len(n1 - n10))


def _complet(diag: dict, cible: str | None = None, base: dict | None = None) -> bool:
    return not any(_cle(diag, cible, base))


# ============================================================================ délais et reprise HTA
def ordonnancer(actions: list[tuple[str, float]], equipes: int) -> list[dict]:
    """Répartit les restitutions entre les équipes : la plus longue d'abord, à l'équipe la moins occupée (LPT)."""
    charge = [0.0] * max(1, equipes)
    plan = []
    for o, h in sorted(actions, key=lambda a: (-a[1], a[0])):
        k = min(range(len(charge)), key=lambda i: (charge[i], i))
        plan.append({"ouvrage": o, "equipe": k + 1, "debut_h": charge[k], "fin_h": charge[k] + h, "duree_h": h})
        charge[k] += h
    return sorted(plan, key=lambda a: (a["fin_h"], a["ouvrage"]))


# ============================================================================ la recherche
def _libelle(topo, o):
    ouv = topo.ouvrages[o]
    return f"Ligne {ouv.ligne}" if ouv.type == "ligne" else ouv.libelle


def rechercher(topo: Topologie, instant: datetime, hors: frozenset, pertes: frozenset, d: Donnees, cfg: dict,
               bloques: frozenset = frozenset(), delais: dict | None = None, tempete: bool = False,
               equipes: int | None = None, poste: str | None = None) -> dict:
    """poste : chercher le secours de CE poste (clic sur un poste coupé) ; sinon, de tout le réseau."""
    if poste is not None and poste not in topo.postes:
        raise KeyError(poste)
    semaine, saison = moteur.semaine_et_saison(instant, topo.params)
    delais = delais or {}
    equipes = equipes or cfg.get("equipes", 2)
    base = diagnostic(topo, hors, semaine, saison, d, cfg, tempete)
    restituables = sorted(o for o in hors if o not in pertes and o not in bloques)
    duree = lambda o: float(delais.get(o, cfg.get("restitution_h", {}).get(topo.ouvrages[o].type, 2.0)))

    cle = lambda diag: _cle(diag, poste, base)
    # la reprise par le 20 kV ne dépend que de la situation de départ : calculée une fois, pour les postes coupés
    plan_hta = reseau_hta.plan(topo, _concernes(base["coupes"], poste), base["alimentes"], hors, semaine, saison, d, cfg, base["flux"])
    noms = electrique.noms_production(topo, cfg)
    probleme = _probleme(topo, base, semaine, poste)
    reponse = {"poste": poste, "instant": instant, "saison": saison, "semaine": semaine, "tempete": tempete, "equipes": equipes,
               "meteo": d.meteo, "origine_caracteristiques": d.origine_carac, "probleme": probleme,
               "restituables": [{"ouvrage": o, "libelle": _libelle(topo, o), "delai_h": duree(o)} for o in restituables],
               "non_restituables": [{"ouvrage": o, "libelle": _libelle(topo, o),
                                     "raison": "détruit / perdu" if o in pertes else "déclaré non restituable"}
                                    for o in sorted(hors & (pertes | bloques))],
               "solutions": [], "ecartees": [], "hta": plan_hta, "attente_hta": plan_hta["postes"], "limites": _limites(topo, base, cfg, semaine)}
    if poste and poste in base["alimentes"]:
        reponse["origine_actuelle"] = electrique.tracer(topo, base["flux"], poste, d.carac, noms)
    if not probleme["a_traiter"]:
        reponse["texte"] = (f"{poste} est alimenté et résiste à une panne de plus : rien à faire." if poste
                            else "Aucune vulnérabilité à traiter : le réseau est sûr dans cette situation.")
        return reponse

    # pré-sélection si beaucoup d'ouvrages en travaux : on garde ceux qui améliorent seuls quelque chose
    if len(restituables) > cfg.get("max_candidats", 12):
        gains = sorted(restituables, key=lambda o: (cle(diagnostic(topo, hors - {o}, semaine, saison, d, cfg, tempete, False))[:3], duree(o), o))
        restituables = gains[: cfg.get("max_candidats", 12)]

    evalues, complets = {}, []
    for k in range(1, cfg.get("max_actions", 3) + 1):
        for combo in combinations(restituables, k):
            s = frozenset(combo)
            if any(c <= s for c in complets):
                continue  # contient déjà une solution complète : plus d'actions, délai au moins égal
            conn_seule = diagnostic(topo, hors - s, semaine, saison, d, cfg, tempete, avec_flux=False)
            # une action qui n'apporte rien par rapport à la combinaison sans elle est inutile
            if k > 1 and any(cle(evalues[s - {o}])[:3] == cle(conn_seule)[:3] for o in s if (s - {o}) in evalues) \
                    and not any(base[x] for x in ("surcharges", "tensions", "transfos", "n1_flux")):
                continue
            diag = diagnostic(topo, hors - s, semaine, saison, d, cfg, tempete)
            evalues[s] = diag
            if not any(cle(diag)):
                complets.append(s)

    candidats = []
    for s, diag in evalues.items():
        ameliore_meteo = diag["risque_mw"] is not None and base["risque_mw"] is not None and diag["risque_mw"] < base["risque_mw"]
        if cle(diag) >= cle(base) and not ameliore_meteo:
            continue  # n'améliore rien
        plan = ordonnancer([(o, duree(o)) for o in s], equipes)
        candidats.append((s, diag, plan, max(a["fin_h"] for a in plan)))

    # front de Pareto
    def vecteur(c):
        s, diag, plan, delai = c
        return (*cle(diag), delai, len(s), diag["risque_mw"] if diag["risque_mw"] is not None else math.inf)

    front = [c for c in candidats if not any(
        all(a <= b for a, b in zip(vecteur(x), vecteur(c))) and vecteur(x) != vecteur(c) for x in candidats)]
    front.sort(key=vecteur)
    n = cfg.get("max_solutions", 5)
    reponse["solutions"] = [_solution(topo, i + 1, c, base, semaine, saison, d, cfg, poste, noms, plan_hta["postes"]) for i, c in enumerate(front[:n])]
    reponse["ecartees"] = _ecartees(topo, candidats, front, base)
    reponse["texte"] = _texte(reponse)
    reponse["attente_hta"] = reponse["hta"]["postes"]
    return reponse


def _concernes(coupes, poste):
    return [p for p in coupes if poste is None or p == poste]


def _probleme(topo, base, semaine, poste=None) -> dict:
    conso = lambda p: topo.postes[p].conso.get(semaine)
    cible = None
    if poste:
        statut = ("coupe" if poste in base["coupes"] else "menace" if poste in base["menaces"]
                  else "mode_commun" if poste in base["mode_commun"] else "ok")
        cible = {"poste": poste, "statut": statut, "conso_mw": conso(poste),
                 "par": sorted(set(base["menaces"].get(poste, []) + base["mode_commun"].get(poste, [])))}
    return {
        "cible": cible,
        "coupes": [{"poste": p, "conso_mw": conso(p)} for p in base["coupes"]],
        "menaces": [{"poste": p, "par": sorted(o)} for p, o in sorted(base["menaces"].items())],
        "mode_commun": [{"poste": p, "par": sorted(set(o))} for p, o in sorted(base["mode_commun"].items())],
        "surcharges": base["surcharges"], "tensions": base["tensions"], "transfos": base["transfos"],
        "n1_flux": base["n1_flux"][:10], "risque_mw": base["risque_mw"], "proba_coupure": base["proba_coupure"],
        "a_traiter": any(_cle(base, poste, base)) if poste else any(_cle(base)),
    }


def _solution(topo, rang, c, base, semaine, saison, d, cfg, poste=None, noms=None, hta=()) -> dict:
    s, diag, plan, delai = c
    flux0, flux = base["flux"] or {"lignes": {}, "postes": {}}, diag["flux"] or {"lignes": {}, "postes": {}}
    actions = [{**a, "libelle": _libelle(topo, a["ouvrage"]), "type": topo.ouvrages[a["ouvrage"]].type,
                "ligne": topo.ouvrages[a["ouvrage"]].ligne} for a in plan]
    reconnectes = sorted(set(base["coupes"]) - set(diag["coupes"]))
    securises = sorted((set(base["menaces"]) | set(base["mode_commun"])) - set(diag["menaces"]) - set(diag["mode_commun"]) - set(base["coupes"]))
    lignes = {}
    for nom, v in flux["lignes"].items():
        avant = flux0["lignes"].get(nom, {}).get("p_mw", 0.0)
        delta = v["p_mw"] - avant
        role = "restituee" if f"L:{nom}" in s else ("report" if abs(delta) >= max(5.0, 0.2 * abs(avant)) else None)
        lignes[nom] = {**v, "delta_mw": round(delta, 1), "role": role}
    postes = {nom: {**v, "role": "reconnecte" if nom in reconnectes else "securise" if nom in securises else None}
              for nom, v in flux["postes"].items()}
    for p in diag["coupes"]:
        postes.setdefault(p, {})["role"] = "coupe"
    for p in diag["menaces"]:
        postes.setdefault(p, {})["role"] = postes.get(p, {}).get("role") or "menace"

    if poste:
        c = topo.postes[poste].conso.get(semaine)
        depart = (f"{poste} coupé" + (f" ({c:.1f} MW sans électricité)" if c else "") if poste in base["coupes"]
                  else f"{poste} alimenté mais vulnérable à une panne de plus")
    else:
        depart = _depart(base)
    etapes = [{"t_h": 0.0, "type": "depart", "texte": "Situation de départ : " + depart if poste else depart}]
    for h in hta:
        if h["liens"]:
            etapes.append({"t_h": h["delai_min"] / 60, "type": "hta",
                           "texte": f"Reprise par le 20 kV de {h['poste']} : {h['texte']}" + (f" ({len(h['etapes'])} paliers)" if h["paliers"] else "")})
    for a in actions:
        etapes.append({"t_h": a["fin_h"], "type": "restitution",
                       "texte": f"{a['libelle']} restituée (équipe {a['equipe']}, {a['duree_h']:g} h de travail)"})
    fin = []
    if reconnectes:
        fin.append(f"{', '.join(reconnectes)} réalimenté{'s' if len(reconnectes) > 1 else ''} par le réseau 90 kV")
    if securises:
        fin.append(f"tenue à une perte supplémentaire rétablie pour {', '.join(securises)}")
    if poste:
        fin = [{"sur": f"{poste} réalimenté par le réseau 90 kV et protégé contre une panne de plus",
                "fragile": f"{poste} réalimenté par le réseau 90 kV (mais une panne de plus le couperait)",
                "coupe": f"{poste} reste coupé : seule la reprise 20 kV l'alimente"}[
            "coupe" if poste in diag["coupes"] else "fragile" if poste in diag["menaces"] or poste in diag["mode_commun"] else "sur"]]
    texte_fin = " ; ".join(fin) or "situation améliorée"
    etapes.append({"t_h": delai, "type": "fin", "texte": texte_fin[0].upper() + texte_fin[1:]})
    if any(h["liens"] for h in hta) and (reconnectes if not poste else poste in reconnectes):
        etapes.append({"t_h": delai + 0.25, "type": "hta", "texte": "Retour du réseau 20 kV en schéma normal"})
    etapes.sort(key=lambda e: e["t_h"])

    avert = list(diag["flux"]["avertissements"]) if diag["flux"] else []
    if any(a["type"] == "ligne" for a in actions):
        avert.append("Restitution d'une ligne en travaux : fin de chantier, retrait des mises à la terre et levée de l'autorisation de travail avant remise sous tension.")
    for x in diag["surcharges"]:
        avert.append(f"Ligne {x['ligne']} chargée à {x['charge_pct']:.0f} % de sa capacité ({saison}).")
    for x in diag["n1_flux"][:3]:
        avert.append(f"Si la ligne {x['perte']} tombait aussi, {x['ligne']} monterait à {x['charge_pct']:.0f} % (limite temporaire {cfg['electrique'].get('surcharge_temporaire', 1.2) * 100:.0f} %).")
    for x in diag["tensions"]:
        avert.append(f"Tension hors plage à {x['poste']} : {x['u_kv']} kV ({x['u_pu']:.2f} pu).")
    for x in diag["transfos"]:
        avert.append(f"Transformateurs de {x['poste']} chargés à {x['charge_pct']:.0f} %.")
    restants = diag["coupes"] or list(diag["menaces"]) or list(diag["mode_commun"])
    return {
        "rang": rang, "id": "+".join(sorted(s)), "actions": actions, "delai_h": round(delai, 2), "nb_actions": len(s),
        "complete": _complet(diag, poste, base),
        "origine": electrique.tracer(topo, diag["flux"], poste, d.carac, noms) if poste and poste in diag["alimentes"] else None,
        "reconnectes": reconnectes, "securises": securises,
        "restent_coupes": diag["coupes"], "restent_menaces": sorted(set(diag["menaces"]) | set(diag["mode_commun"])),
        "risque_mw": diag["risque_mw"], "proba_coupure": diag["proba_coupure"],
        "charge_max_pct": max((v["charge_pct"] for v in flux["lignes"].values()), default=None),
        "tension_min_pu": min((v["u_pu"] for v in flux["postes"].values()), default=None),
        "pertes_mw": flux.get("pertes_mw"),
        "surcharges": diag["surcharges"], "n1_flux": diag["n1_flux"][:5], "tensions": diag["tensions"], "transfos": diag["transfos"],
        "lignes": lignes, "postes": postes, "hta": list(hta), "etapes": etapes, "avertissements": avert,
        "resume": _resume_cible(poste, actions, delai, diag) if poste else _resume_solution(actions, delai, reconnectes, securises, restants),
        "etat_cible": None if not poste else ("coupe" if poste in diag["coupes"] else "fragile" if poste in diag["menaces"] or poste in diag["mode_commun"] else "sur"),
    }


def _depart(base) -> str:
    morceaux = []
    if base["coupes"]:
        morceaux.append(f"{len(base['coupes'])} poste{'s' if len(base['coupes']) > 1 else ''} coupé{'s' if len(base['coupes']) > 1 else ''}")
    n = len(set(base["menaces"]) | set(base["mode_commun"]))
    if n:
        morceaux.append(f"{n} poste{'s' if n > 1 else ''} vulnérable{'s' if n > 1 else ''} à une panne de plus")
    return "Situation de départ : " + (", ".join(morceaux) or "contraintes électriques")


def _resume_cible(poste, actions, delai, diag) -> str:
    quoi = " + ".join(a["libelle"] for a in actions)
    quand = _duree(delai)
    if poste in diag["coupes"]:
        return f"Restituer {quoi} ne suffit pas à réalimenter {poste}"
    if poste in diag["menaces"] or poste in diag["mode_commun"]:
        return f"Restituer {quoi} : {poste} est alimenté en {quand}, mais une panne de plus le couperait encore"
    return f"Restituer {quoi} : {poste} est alimenté et protégé contre une panne de plus en {quand}"


def _duree(h: float) -> str:
    m = round(h * 60)
    return f"{m // 60} h {m % 60:02d}" if m % 60 and m >= 60 else f"{m} min" if m < 60 else f"{m // 60} h"


def _resume_solution(actions, delai, reconnectes, securises, restants) -> str:
    quoi = " + ".join(a["libelle"] for a in actions)
    gain = []
    if reconnectes:
        gain.append(f"réalimente {len(reconnectes)} poste{'s' if len(reconnectes) > 1 else ''}")
    if securises:
        gain.append(f"sécurise {len(securises)} poste{'s' if len(securises) > 1 else ''}")
    duree = f"{int(delai)} h {round((delai % 1) * 60):02d}" if delai % 1 else f"{int(delai)} h"
    return f"Restituer {quoi} : {' et '.join(gain) or 'améliore la situation'} en {duree}" + (
        "" if not restants else f" ; reste {len(restants)} poste{'s' if len(restants) > 1 else ''} à risque")


def _ecartees(topo, candidats, front, base) -> list[dict]:
    """Quelques solutions écartées pour raison électrique : pédagogique (« ce chemin existe mais ne tient pas »)."""
    res = []
    retenues = {c[0] for c in front}
    for s, diag, plan, delai in candidats:
        if s in retenues:
            continue
        raisons = []
        if diag["surcharges"]:
            x = diag["surcharges"][0]
            raisons.append(f"surcharge de {x['ligne']} ({x['charge_pct']:.0f} %)")
        if diag["tensions"]:
            raisons.append(f"tension basse à {diag['tensions'][0]['poste']}")
        if not diag.get("converge", True):
            raisons.append("le réseau ne tient pas (calcul non convergent)")
        if raisons and len(diag["coupes"]) <= len(base["coupes"]):
            res.append({"actions": [_libelle(topo, o) for o in sorted(s)], "raisons": raisons})
    return res[:3]


def _limites(topo, base, cfg, semaine) -> list[str]:
    textes = ["Grandeurs électriques créées (non fournies par EDF) : charges et tensions indicatives.",
              "Les réglages des protections (courant de court-circuit plus faible en antenne) ne sont pas vérifiés.",
              "Production placée sur les sites publics de production (config/secours.json) : à recaler avec les plans de production réels."]
    parts = electrique._parts_production(topo, cfg, semaine)
    isoles = [p for p in parts if p not in base["alimentes"]]
    if isoles:
        textes.append("Un moyen de production est isolé : l'équilibre production-consommation (fréquence) n'est pas étudié.")
    return textes


def _texte(r) -> str:
    if not r["solutions"]:
        if not r["restituables"]:
            return "Aucun ouvrage en travaux à restituer : seule la reprise par le réseau 20 kV est possible."
        return "Aucune combinaison de restitutions n'améliore la situation."
    return r["solutions"][0]["resume"]
