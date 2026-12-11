"""Le modèle du réseau : postes, lignes et équipements internes des postes.

EDF fournit les postes et les lignes, mais pas l'intérieur des postes. On le GÉNÈRE à partir de règles simples
inspirées des schémas types des postes 90 kV (réglables dans config/parametres.json, sans toucher au code) :

  - un poste raccordé à 1 ou 2 lignes a UN jeu de barres 90 kV ;
  - à partir de 3 lignes (réglable), il a DEUX jeux de barres reliés par un disjoncteur de couplage,
    et ses lignes sont réparties alternativement sur l'un et l'autre ;
  - chaque ligne arrive dans le poste par un disjoncteur de ligne ;
  - chaque poste qui alimente de la consommation (présent dans la matrice EDF) a 2 transformateurs 90/20 kV,
    chacun derrière son disjoncteur ; leur puissance est la plus petite puissance normalisée qui couvre seule
    la pointe annuelle du poste.

Chaque équipement est un « ouvrage » avec un identifiant stable, utilisé partout (API, carte, rapports) :
    L:Poste10-Poste24          la ligne
    DJL:Poste10:Poste10-Poste24  le disjoncteur de cette ligne, côté Poste10
    JDB:Poste10:1              le jeu de barres n°1 du poste
    DJC:Poste10                le disjoncteur de couplage (postes à 2 jeux de barres)
    TR:Poste10:1 / DJT:Poste10:1  le transformateur n°1 et son disjoncteur
"""

from copy import deepcopy
from dataclasses import dataclass, field, replace
from math import isfinite
from pathlib import Path

from commun.configuration import configuration, lire_json

PARAMETRES = Path(__file__).resolve().parent.parent / "config" / "parametres.json"

# Les types d'ouvrages qu'on peut consigner depuis l'interface (cf. notice EDF, fonctionnalité 2)
CONSIGNABLES = (
    "ligne",
    "disjoncteur_ligne",
    "jeu_de_barres",
    "disjoncteur_couplage",
    "disjoncteur_transfo",
    "transformateur",
)


@dataclass(frozen=True)
class Ouvrage:
    id: str
    type: str  # ligne | jeu_de_barres | disjoncteur_ligne | disjoncteur_couplage | transformateur | disjoncteur_transfo
    libelle: str
    poste: str | None = None
    ligne: str | None = None


@dataclass
class Transformateur:
    id: str
    disjoncteur: str
    jeu_de_barres: str
    puissance_mva: int


@dataclass
class Poste:
    nom: str
    lat: float
    lon: float
    jeux_de_barres: list[str]
    lignes: dict[str, str]  # nom de ligne -> jeu de barres de raccordement
    disjoncteurs_lignes: dict[str, str]  # nom de ligne -> disjoncteur de ligne
    couplage: str | None
    transformateurs: list[Transformateur]
    conso: dict[int, float]  # semaine (1-52) -> consommation de pointe du soir, MW
    reprise: (
        dict[str, float] | None
    )  # {"hiver": MW, "ete": MW} : ce que les secours peuvent reprendre
    id_db: int | None = None
    tension_kv: int = 90
    code: str | None = None


@dataclass
class Ligne:
    id_db: int
    nom: str
    depart: str
    arrivee: str
    tension_kv: int = 90
    code: str | None = None

    @property
    def ouvrage(self) -> str:
        return f"L:{self.nom}"


@dataclass(eq=False)
class Topologie:
    postes: dict[str, Poste]
    lignes: dict[str, Ligne]
    ouvrages: dict[str, Ouvrage]
    params: dict = field(default_factory=dict)
    aliases: dict[str, str] = field(default_factory=dict)

    def ligne_par_id(self, id_db: int) -> Ligne | None:
        return next((l for l in self.lignes.values() if l.id_db == id_db), None)


def lire_parametres() -> dict:
    params = lire_json(PARAMETRES, "HTB_PARAMETRES")
    cfg = configuration()
    # Le référentiel existant reste l'autorité pour les sources et les saisons.
    params.setdefault("alimentation", {})["sources"] = cfg["sources"]
    params.setdefault("saisons", {})["mois_hiver"] = [
        m for m in range(1, 13) if m not in cfg["mois_ete"]
    ]
    params["configuration"] = cfg
    regles = params.get("modele_postes", {})
    puissances = regles.get("puissances_transformateurs_mva", [20, 36, 40])
    if not puissances or any(
        not isinstance(p, (int, float)) or not isfinite(p) or p <= 0 for p in puissances
    ):
        raise ValueError("Renseigner au moins une puissance de transformateur positive")
    types_n1 = params.get("analyse_n1", {}).get("types_ouvrages", [])
    if set(types_n1) - set(CONSIGNABLES):
        raise ValueError("Type d'ouvrage inconnu pour le test de perte supplémentaire")
    return params


def construire(
    postes: list[dict],
    lignes: list[dict],
    conso: list[dict],
    reprises: list[dict],
    params: dict,
) -> Topologie:
    """Construit le modèle complet à partir de simples listes (indépendant de la base : testable).

    postes   : [{nom, lat, lon}]          lignes   : [{id, nom, depart, arrivee}]
    conso    : [{poste, semaine, mw}]     reprises : [{poste, limite_hiver, limite_ete}]
    """
    params = deepcopy(params)
    noms_postes = {p["nom"] for p in postes}
    inconnues = set(params.get("alimentation", {}).get("sources", [])) - noms_postes
    if inconnues:
        raise ValueError(
            f"Source inconnue dans la configuration : {', '.join(sorted(inconnues))}"
        )
    regles = params.get("modele_postes", {})
    seuil_double = regles.get("nb_lignes_pour_double_jeu_de_barres", 3)
    nb_tr_defaut = regles.get("transformateurs_par_poste", 2)
    puissances = sorted(regles.get("puissances_transformateurs_mva", [20, 36, 40]))
    exceptions = {
        k: v for k, v in params.get("postes", {}).items() if not k.startswith("_")
    }

    conso_par_poste: dict[str, dict[int, float]] = {}

    def nombre(v):
        if v is None:
            return None
        v = float(v)
        return v if isfinite(v) and v >= 0 else None

    for c in conso:
        valeur = nombre(c["mw"])
        if valeur is not None:
            conso_par_poste.setdefault(c["poste"], {})[int(c["semaine"])] = valeur
    reprise_par_poste = {
        r["poste"]: {"hiver": nombre(r["limite_hiver"]), "ete": nombre(r["limite_ete"])}
        for r in reprises
    }

    objets_lignes = {
        l["nom"]: Ligne(
            l["id"], l["nom"], l["depart"], l["arrivee"], l.get("tension_kv", 90), l.get("code")
        )
        for l in lignes
    }
    ouvrages: dict[str, Ouvrage] = {}
    for l in objets_lignes.values():
        ouvrages[l.ouvrage] = Ouvrage(l.ouvrage, "ligne", f"Ligne {l.nom}", ligne=l.nom)

    cfg = params.get("configuration", {})
    secours_inconnus = set(cfg.get("secours", {})) - noms_postes
    if secours_inconnus:
        raise ValueError(
            f"Secours configuré pour un poste inconnu : {', '.join(sorted(secours_inconnus))}"
        )
    config_par_poste = {}
    for e in cfg.get("equipements", []):
        config_par_poste.setdefault(e["poste"], []).append(e)
    objets_postes = {}
    for p in postes:
        nom = p["nom"]
        ses_lignes = sorted(
            l.nom for l in objets_lignes.values() if nom in (l.depart, l.arrivee)
        )
        regle = exceptions.get(nom, {})
        connus = config_par_poste.get(nom, [])
        barres_connues = [e for e in connus if e["type"] == "jeu_barres"]
        nb_jdb = regle.get(
            "jeux_de_barres",
            len(barres_connues) or (2 if len(ses_lignes) >= seuil_double else 1),
        )
        if nb_jdb not in (1, 2):
            raise ValueError(
                f"{nom} : le modèle prend en charge un ou deux jeux de barres"
            )
        jdb = [f"JDB:{nom}:{k}" for k in range(1, nb_jdb + 1)]
        for k, j in enumerate(jdb, 1):
            ouvrages[j] = Ouvrage(
                j, "jeu_de_barres", f"Jeu de barres 90 kV n°{k} — {nom}", poste=nom
            )
        couplage = f"DJC:{nom}" if nb_jdb >= 2 else None
        if couplage:
            ouvrages[couplage] = Ouvrage(
                couplage,
                "disjoncteur_couplage",
                f"Disjoncteur de couplage — {nom}",
                poste=nom,
            )

        # Répartition alternée des lignes sur les jeux de barres (les 2 circuits _A/_B tombent sur des barres différentes)
        raccordement = {ligne: jdb[i % nb_jdb] for i, ligne in enumerate(ses_lignes)}
        dj_lignes = {}
        for ligne in ses_lignes:
            dj = f"DJL:{nom}:{ligne}"
            dj_lignes[ligne] = dj
            ouvrages[dj] = Ouvrage(
                dj,
                "disjoncteur_ligne",
                f"Disjoncteur de ligne {ligne} (côté {nom})",
                poste=nom,
                ligne=ligne,
            )

        trs = []
        cp = conso_par_poste.get(nom, {})
        trs_connus = [e for e in connus if e["type"] == "transformateur"]
        if cp or trs_connus:
            nb_tr = regle.get("transformateurs", len(trs_connus) or nb_tr_defaut)
            pointe = max(cp.values(), default=0)
            puissance = next((s for s in puissances if s >= pointe), puissances[-1])
            for k in range(1, nb_tr + 1):
                t = Transformateur(
                    f"TR:{nom}:{k}", f"DJT:{nom}:{k}", jdb[(k - 1) % nb_jdb], puissance
                )
                trs.append(t)
                ouvrages[t.id] = Ouvrage(
                    t.id,
                    "transformateur",
                    f"Transformateur TR{k} 90/20 kV ({puissance} MVA) — {nom}",
                    poste=nom,
                )
                ouvrages[t.disjoncteur] = Ouvrage(
                    t.disjoncteur,
                    "disjoncteur_transfo",
                    f"Disjoncteur du transformateur TR{k} — {nom}",
                    poste=nom,
                )

        objets_postes[nom] = Poste(
            nom,
            float(p["lat"]),
            float(p["lon"]),
            jdb,
            raccordement,
            dj_lignes,
            couplage,
            trs,
            cp,
            reprise_par_poste.get(nom),
            p.get("id"),
            p.get("tension_kv", 90),
            p.get("code"),
        )

    topo = Topologie(objets_postes, objets_lignes, ouvrages, params)
    appliquer_referentiel(topo, config_par_poste)
    return topo


def appliquer_referentiel(topo: Topologie, config_par_poste: dict) -> None:
    """Relie chaque identifiant du référentiel à un ouvrage unique du graphe."""
    for nom, equipements in config_par_poste.items():
        if nom not in topo.postes:
            raise ValueError(f"Poste inconnu : {nom}")
        poste = topo.postes[nom]
        barres = iter(poste.jeux_de_barres)
        transformateurs = iter(poste.transformateurs)
        dj_par_tr = {t.id: t.disjoncteur for t in poste.transformateurs}
        for e in sorted(
            equipements, key=lambda e: e["type"] == "disjoncteur_transformateur"
        ):
            type_ = e["type"]
            if type_ == "jeu_barres":
                identifiant = next(barres, None)
            elif type_ == "transformateur":
                tr = next(transformateurs, None)
                identifiant = tr.id if tr else None
            elif type_ == "disjoncteur_transformateur":
                identifiant = dj_par_tr.get(
                    topo.aliases.get(str(e.get("transformateur")))
                )
            else:
                l = topo.ligne_par_id(e.get("ligne_id"))
                identifiant = poste.disjoncteurs_lignes.get(l.nom) if l else None
            alias = str(e["id"])
            if (
                not identifiant
                or identifiant in topo.aliases.values()
                or alias in topo.aliases
                or (alias in topo.ouvrages and alias != identifiant)
            ):
                raise ValueError(
                    f"Équipement {alias} sans correspondance unique dans le schéma de {nom}"
                )
            topo.aliases[alias] = identifiant
            topo.ouvrages[identifiant] = replace(
                topo.ouvrages[identifiant], libelle=e["nom"]
            )


def charger(conn, params: dict | None = None) -> Topologie:
    """Lit postes, lignes, consommations et reprises dans la base, puis construit le modèle."""
    from sqlalchemy import text

    lire = lambda sql: [dict(r._mapping) for r in conn.execute(text(sql))]
    postes = lire(
        "SELECT id, code, nom, tension_kv, ST_Y(position) AS lat, ST_X(position) AS lon FROM postes ORDER BY id"
    )
    lignes = lire("""SELECT l.id, l.code, l.nom, l.tension_kv, d.nom AS depart, a.nom AS arrivee FROM lignes l
                     JOIN postes d ON d.id = l.poste_depart_id JOIN postes a ON a.id = l.poste_arrivee_id ORDER BY l.id""")
    conso = lire(
        "SELECT p.nom AS poste, c.semaine, c.mw FROM consommations c JOIN postes p ON p.id = c.poste_id"
    )
    reprises = lire(
        "SELECT p.nom AS poste, r.limite_hiver, r.limite_ete FROM reprises r JOIN postes p ON p.id = r.poste_id"
    )
    return construire(
        postes,
        lignes,
        conso,
        reprises,
        params if params is not None else lire_parametres(),
    )
