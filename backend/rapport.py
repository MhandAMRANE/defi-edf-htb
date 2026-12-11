"""Rapports : la carte du réseau (SVG / PNG) et un rapport complet en HTML (imprimable en PDF) ou en Word.

Le même rapport sert pour :
  - une date passée : état du réseau, lignes ouvertes, transits ;
  - une date future ou une simulation : alertes N-1 et leur description, capacités de secours.
"""

import html
import io
import textwrap
from collections.abc import Sequence
from datetime import datetime
from zoneinfo import ZoneInfo

from matplotlib.figure import Figure
from matplotlib.lines import Line2D
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.transforms import Bbox

from backend import rapport_contexte, sous_schemas
from backend.contingences import description_configuration
from backend.identite_rapport import LOGO_BASE64, LOGO_PNG, CONTOUR_BASE64

# Même code couleur que le site : gris pour le normal, couleur réservée à ce qui demande l'attention
GRIS, BLEU, ORANGE, ROUGE = "#9A9A96", "#1F5FBF", "#D9822B", "#C62828"
SARCELLE = "#00908A"  # ligne dégradée : teinte distincte de l'orange des alertes N-1
STYLE_LIGNE = {
    "en_service": dict(color=GRIS, lw=1.6, ls="-"),
    "consigne": dict(color=BLEU, lw=2.6, ls=(0, (5, 3))),
    "consigne_fictif": dict(color=BLEU, lw=2.6, ls=(0, (1, 2))),
    "perte": dict(color=ROUGE, lw=2.6, ls=(0, (1, 2))),
    "ouverte": dict(color=BLEU, lw=1.4, ls=(0, (2, 2))),
    "inconnu": dict(color="#7D8590", lw=1.6, ls=(0, (1, 3))),
    "degrade": dict(color=SARCELLE, lw=2.2, ls=(0, (6, 2, 1.5, 2))),
    "panne": dict(color=ROUGE, lw=2.6, ls="-"),
    "hors_service": dict(color=GRIS, lw=2, ls="--"),
}
LIBELLE_ETAT = {
    "en_service": "En service",
    "consigne": "Consignée",
    "consigne_fictif": "Consignation simulée",
    "perte": "Perte simulée",
    "ouverte": "Ouverte (disjoncteur ou jeu de barres)",
    "inconnu": "État inconnu",
    "degrade": "Dégradée (signalée par un utilisateur)",
    "panne": "Panne",
    "hors_service": "Hors service",
}


def _espacer_libelles(fig, ax, libelles):
    """Place les noms près des postes sans collision avec les noms déjà placés."""
    canvas = FigureCanvasAgg(fig)
    canvas.draw()
    renderer = canvas.get_renderer()
    points = [ax.transData.transform(texte.xy) for texte in libelles]
    reserves = [Bbox.from_bounds(x - 5, y - 5, 10, 10) for x, y in points]
    candidats = [(x, y) for y in (4, -4, 15, -15, 26, -26) for x in (4, -4, 18, -18)]
    for texte in sorted(libelles, key=lambda t: t.get_text()):
        choix = []
        for dx, dy in candidats:
            texte.set_position((dx, dy))
            texte.set_ha("left" if dx > 0 else "right")
            texte.set_va("bottom" if dy > 0 else "top")
            cadre = texte.get_window_extent(renderer).padded(2)
            collisions = sum(cadre.overlaps(autre) for autre in reserves)
            choix.append((collisions, abs(dx) + abs(dy), dx, dy))
        _, _, dx, dy = min(choix)
        texte.set_position((dx, dy))
        texte.set_ha("left" if dx > 0 else "right")
        texte.set_va("bottom" if dy > 0 else "top")
        reserves.append(texte.get_window_extent(renderer).padded(2))
        if abs(dx) + abs(dy) > 20:
            ax.annotate("", texte.xy, xytext=(dx, dy), textcoords="offset points", arrowprops={"arrowstyle": "-", "color": "#9A9A96", "lw": 0.4}, zorder=1)


def carte(situ: dict, format_: str = "svg", *, orientation: str = "portrait") -> bytes:
    """Dessine le réseau ; le paysage tourne les coordonnées, jamais les textes."""
    if orientation not in ("portrait", "paysage"):
        raise ValueError("orientation doit valoir portrait ou paysage")
    paysage = orientation == "paysage"

    def coordonnees(lon, lat):
        # Rotation fixe de 90° vers la droite après correction de la latitude.
        # Le sud reste à gauche, le nord à droite, quelle que soit la situation.
        return (lat, -lon * 0.74) if paysage else (lon, lat)

    postes = {p["nom"]: p for p in situ["postes"]}
    fig = Figure(figsize=(12, 4.4) if paysage else (5.2, 8.2), dpi=150)
    ax = fig.add_axes((0.02, 0.22, 0.96, 0.70)) if paysage else fig.subplots()
    libelles = []
    for l in situ["lignes"]:
        a, b = postes[l["depart"]], postes[l["arrivee"]]
        style = dict(STYLE_LIGNE.get(l["etat"], STYLE_LIGNE["inconnu"]))
        if l["critique"] and l["etat"] == "en_service":
            style.update(color=ORANGE, lw=2.4)
        decal = 0.004 * (
            1 if l["nom"].endswith("_A") else -1 if l["nom"].endswith("_B") else 0
        )
        debut = coordonnees(a["lon"] + decal, a["lat"])
        fin = coordonnees(b["lon"] + decal, b["lat"])
        traits = ax.plot(
            [debut[0], fin[0]],
            [debut[1], fin[1]],
            solid_capstyle="round",
            **style,
            zorder=1,
        )
        traits[0].set_gid(l.get("ouvrage", l["nom"]))
    for p in postes.values():
        if p["statut"] == "inconnu":
            couleur, taille = "#CDD2D8", 40
        elif p["statut"] == "sans_alimentation":
            couleur, taille = ROUGE, 70
        elif p["menace"]:
            couleur, taille = ORANGE, 45
        else:
            couleur, taille = "white", 22
        position = coordonnees(p["lon"], p["lat"])
        ax.scatter(
            *position,
            s=taille,
            c=couleur,
            edgecolors="#3A3A38",
            linewidths=0.8,
            zorder=2,
        )
        libelles.append(ax.annotate(
            p["nom"].replace("Poste", "P"),
            position,
            xytext=(4, 3),
            textcoords="offset points",
            fontsize=8 if paysage else 6,
            color="#3A3A38",
        ))
    ax.set_aspect("equal" if paysage else 1 / 0.74)
    if paysage:
        ax.margins(x=0.035, y=0.06)
    ax.axis("off")
    ax.set_title(
        f"Réseau HTB — {situ['instant']:%d/%m/%Y %H:%M}",
        fontsize=10 if paysage else 9,
        loc="left",
        color="#3A3A38",
    )
    legende = [
        Line2D([], [], **STYLE_LIGNE[e], label=LIBELLE_ETAT[e])
        for e in STYLE_LIGNE
        if e == "en_service" or any(l["etat"] == e for l in situ["lignes"])
    ]
    sans_sources = situ.get("conclusion") == "connectivite"
    legende += [
        Line2D([], [], color=ORANGE, lw=2.4, label="Ligne critique si elle tombe"),
        Line2D(
            [],
            [],
            marker="o",
            ls="",
            markerfacecolor=ORANGE,
            markeredgecolor="#3A3A38",
            label="Poste exposé à une perte de plus",
        ),
        Line2D(
            [],
            [],
            marker="o",
            ls="",
            markerfacecolor=ROUGE,
            markeredgecolor="#3A3A38",
            label="Poste déconnecté de la référence"
            if sans_sources
            else "Poste sans alimentation",
        ),
    ]
    if paysage:
        fig.legend(handles=legende, loc="lower left", bbox_to_anchor=(0.02, 0.09), ncol=3, fontsize=7.5, frameon=False)
        fig.text(0.98, 0.96, "Sud ←   → Nord", ha="right", fontsize=8, color="#5F5E5A")
    else:
        ax.legend(handles=legende, loc="lower left", fontsize=6, frameon=False)
    notes = [situ["donnees"]["libelle"], description_configuration(situ)] + situ.get("avertissements", [])
    notes_texte = "\n".join(textwrap.fill(n, 85) for n in notes)
    fig.text(0.02 if paysage else 0.08, 0.065 if paysage else 0.01, notes_texte, fontsize=6, va="top", color="#5F5E5A")
    if paysage:
        _espacer_libelles(fig, ax, libelles)
    return sous_schemas.en_image(fig, format_)


def schema_poste(detail: dict, format_: str = "svg") -> bytes:
    """Même dessin de poste pour HTML/SVG et Word/PNG ; aucun recalcul métier."""
    return sous_schemas.dessiner(detail, format_)


def _svg_inline(contenu: bytes) -> str:
    texte = contenu.decode("utf-8")
    return texte[texte.index("<svg") :]


def postes_concernes(situ: dict) -> list[str]:
    """Postes touchés par une ouverture, une contrainte active, une coupure ou un risque."""
    noms = {
        p["nom"]
        for p in situ["postes"]
        if p.get("statut") == "sans_alimentation"
        or p.get("menace")
        or p.get("equipements_indisponibles")
    }
    lignes_contraintes = {c["ligne"] for c in situ.get("contraintes_actives", [])}
    for l in situ["lignes"]:
        if (
            l["etat"] not in ("en_service", "degrade", "inconnu")
            or l["nom"] in lignes_contraintes
        ):
            noms.update((l["depart"], l["arrivee"]))
    for o in situ["indisponibles"]:
        if o.get("poste"):
            noms.add(o["poste"])
    noms.update(c["poste"] for c in situ["coupes"])
    noms.update(p["poste"] for r in situ["risques"] for p in r["postes"])
    return sorted(noms & {p["nom"] for p in situ["postes"]})


def _details(situ, details_postes=()):
    fournis = details_postes or situ.get("details_postes", ())
    if isinstance(fournis, dict):
        fournis = list(fournis.values())
    par_nom = {d["nom"]: d for d in fournis}
    noms = sorted(set(postes_concernes(situ)) | set(par_nom))
    return [
        par_nom.get(nom)
        or {
            "nom": nom,
            "couvert": situ["donnees"]["couvert"],
            "lignes": [l for l in situ["lignes"] if nom in (l["depart"], l["arrivee"])],
            "equipements": [
                e for e in situ.get("equipements", []) if e["poste"] == nom
            ],
            "hypothese": "Connexions du snapshot ; architecture interne non décrite.",
            "chemins": {"nombre": None, "chemins": []},
        }
        for nom in noms
    ]


def _contraintes(situ):
    """L'état final fait foi, notamment les lignes ouvertes par un DJ ou un jeu de barres."""
    if not situ["donnees"]["couvert"]:
        return []
    actives = situ.get("contraintes_actives")
    if actives is None:
        actives = [
            {
                "ligne": l["nom"],
                "etat": l["etat"],
                "ouverte_par": l.get("ouverte_par"),
                "textes": l.get("contraintes_actives", l.get("contraintes", [])),
            }
            for l in situ["lignes"]
            if l["etat"] not in ("en_service", "degrade", "inconnu")
        ]
        if not any(c["textes"] for c in actives):
            actives = [
                {
                    "ligne": o["ligne"],
                    "etat": o["etat"],
                    "ouverte_par": None,
                    "textes": o["contraintes"],
                }
                for o in situ["indisponibles"]
                if o.get("ligne")
            ]
    lignes = []
    for c in actives:
        textes = c.get("textes", c.get("contraintes", []))
        if isinstance(textes, str):
            textes = [textes]
        for texte in textes:
            lignes.append(
                [
                    c["ligne"],
                    LIBELLE_ETAT.get(c.get("etat"), c.get("etat") or "Inconnu"),
                    c.get("ouverte_par") or "—",
                    str(texte),
                ]
            )
    for l in situ["lignes"]:
        if l.get("annotation"):
            lignes.append(
                [
                    l["nom"],
                    LIBELLE_ETAT.get(l["etat"], l["etat"]),
                    "Annotation",
                    l["annotation"],
                ]
            )
    return lignes


def _equipements(details):
    lignes = []
    for d in details:
        for e in d.get("equipements", []):
            lignes.append(
                [
                    d["nom"],
                    e["id"],
                    e["type"],
                    LIBELLE_ETAT.get(e["etat"], e["etat"]),
                    e.get("nom", "—"),
                ]
            )
        schema = d.get("schema") or {}
        for j in schema.get("jeux_de_barres", []):
            tension = (
                "sous tension"
                if j.get("sous_tension") is True
                else "hors tension"
                if j.get("sous_tension") is False
                else "tension inconnue"
            )
            lignes.append(
                [
                    d["nom"],
                    j["id"],
                    "Jeu de barres",
                    LIBELLE_ETAT.get(j["etat"], j["etat"]),
                    tension,
                ]
            )
        if schema.get("couplage"):
            c = schema["couplage"]
            lignes.append(
                [
                    d["nom"],
                    c["id"],
                    "Couplage",
                    LIBELLE_ETAT.get(c["etat"], c["etat"]),
                    "Entre jeux de barres",
                ]
            )
        for dep in schema.get("departs", []):
            dj = dep["disjoncteur"]
            lignes.append(
                [
                    d["nom"],
                    dj["id"],
                    "Disjoncteur de ligne",
                    LIBELLE_ETAT.get(dj["etat"], dj["etat"]),
                    f"{dep['ligne']} / {dep['jeu_de_barres']}",
                ]
            )
        for tr in schema.get("transformateurs", []):
            etat = (
                "En service"
                if tr["en_service"] is True
                else "Hors service"
                if tr["en_service"] is False
                else "Inconnu"
            )
            lignes.append(
                [
                    d["nom"],
                    tr["id"],
                    "Transformateur",
                    etat,
                    f"{tr['puissance_mva']} MVA / {tr['jeu_de_barres']}",
                ]
            )
            dj = tr["disjoncteur"]
            lignes.append(
                [
                    d["nom"],
                    dj["id"],
                    "Disjoncteur de transformateur",
                    LIBELLE_ETAT.get(dj["etat"], dj["etat"]),
                    tr["id"],
                ]
            )
    return lignes


def _chemins(details):
    lignes = []
    for d in details:
        chemins = d.get("chemins", {})
        n = chemins.get("nombre")
        texte = " ; ".join(
            " → ".join(
                e.get("poste") or e.get("ligne") or e.get("ouvrage") or "" for e in ch
            )
            for ch in chemins.get("chemins", [])
        )
        lignes.append(
            [
                d["nom"],
                nombre(n),
                texte or ("Aucun chemin" if n == 0 else "Non déterminé"),
            ]
        )
    return lignes


def _options_secours(situ, details):
    # L'ordre fourni est le classement du moteur ; aucun dimensionnement n'est
    # recalculé par les exports. Une option n'apparaît qu'une fois par poste.
    reprises = [dict(d.get("reprise", {}), poste=d["nom"]) for d in details]
    reprises += situ.get("coupes", [])
    reprises += [p for r in situ.get("risques", []) for p in r["postes"]]
    lignes, vues = [], set()
    for reprise in reprises:
        poste = reprise.get("poste", "Inconnu")
        for rang, option in enumerate(reprise.get("options", []), 1):
            cle = (poste, option.get("id", option["libelle"]))
            if cle in vues:
                continue
            vues.add(cle)
            lignes.append(
                [
                    poste,
                    str(rang),
                    option["libelle"],
                    nombre(option.get("reprise_mw"), True),
                    nombre(option.get("deficit_mw"), True),
                ]
            )
    return lignes


# ============================================================================ contenu commun
def nombre(v, decimales=False):
    return "Inconnu" if v is None else f"{v:.1f}" if decimales else str(v)


def _sections(situ: dict, details_postes=()) -> dict:
    """Prépare les tableaux du rapport (mêmes données pour HTML et Word)."""
    futur = (
        situ["donnees"].get("source") != "historique"
        or situ["fictifs"]
        or situ["pertes"]
    )
    indispo = [
        [
            o["libelle"],
            LIBELLE_ETAT.get(o["etat"], o["etat"]),
            o["origine"] or "Inconnue",
            o["fin"].strftime("%d/%m/%Y %H:%M") if o.get("fin") else "—",
            " ; ".join(o["contraintes"]) or "—",
        ]
        for o in situ["indisponibles"]
    ]
    alertes = []
    for r in situ["risques"]:
        postes = ", ".join(f"{p['poste']} ({p['texte']})" for p in r["postes"])
        alertes.append(
            [
                r["court"],
                str(r["nb_postes"]),
                nombre(r["conso_mw"], True),
                nombre(r["deficit_mw"], True),
                postes,
            ]
        )
    coupes = [
        [
            c["poste"],
            nombre(c["conso_mw"], True),
            nombre(c["reprise_mw"], True),
            c["texte"],
        ]
        for c in situ["coupes"]
    ]
    transits = [
        [l["nom"], f"{l['transit_mw']:.1f}"]
        for l in sorted(situ["lignes"], key=lambda l: -(l["transit_mw"] or 0))
        if l["transit_mw"] is not None
    ]
    titre = (
        "Rapport de risques — prévisionnel / simulation"
        if futur
        else "Rapport d'état du réseau — historique"
    )
    if not situ["donnees"]["couvert"]:
        titre = "Rapport de situation — données indisponibles"
    details = _details(situ, details_postes)
    return {
        "titre": titre,
        "indispo": indispo,
        "alertes": alertes,
        "coupes": coupes,
        "transits": transits,
        "contraintes": _contraintes(situ),
        "lignes": [
            [
                l["nom"],
                l["depart"],
                l["arrivee"],
                LIBELLE_ETAT.get(l["etat"], l["etat"]),
                l.get("ouverte_par") or "—",
                nombre(l.get("transit_mw"), True),
            ]
            for l in situ["lignes"]
        ],
        "equipements": _equipements(details),
        "chemins": _chemins(details),
        "details": details,
        "options": _options_secours(situ, details),
    }


ENTETES = {
    "indispo": ["Ouvrage", "État", "Origine", "Fin prévue", "Contraintes associées"],
    "alertes": [
        "Si cet ouvrage tombe…",
        "Postes coupés",
        "Conso. (MW)",
        "Déficit de secours (MW)",
        "Détail par poste",
    ],
    "coupes": ["Poste", "Conso. (MW)", "Reprise possible (MW)", "Secours"],
    "transits": ["Ligne", "Transit (MW)"],
    "contraintes": [
        "Ligne",
        "État final",
        "Ouverture par / contexte",
        "Contrainte effective / annotation",
    ],
    "lignes": [
        "Ligne",
        "Départ",
        "Arrivée",
        "État final",
        "Ouverte par",
        "Transit (MW)",
    ],
    "equipements": ["Poste", "Ouvrage", "Type", "État", "Raccordement / détail"],
    "chemins": ["Poste", "Nombre indépendant", "Chemins de connectivité"],
    "options": [
        "Poste",
        "Rang",
        "Alternative simulée",
        "Reprise théorique (MW)",
        "Déficit résiduel (MW)",
    ],
}
LIMITES = (
    "Prototype pédagogique : origine et qualité des données selon le référentiel chargé. Les alternatives de secours présentées sont simulées et demandent validation. Ne doit pas guider des manœuvres "
    "réelles. Architecture interne simplifiée ou générée : suivre les hypothèses indiquées pour chaque poste. Analyse de perte supplémentaire "
    "topologique : elle ne vérifie pas la capacité thermique des lignes restantes."
)

# Ordre commun à l’aperçu HTML, au PDF imprimé et au document Word.
SECTIONS = {
    "synthese": "Synthèse de la situation",
    "carte": "Carte du réseau",
    "indispo": "Ouvrages indisponibles",
    "coupes": "Postes sans alimentation",
    "alertes": "Perte supplémentaire : ouvrages dont la perte couperait des postes",
    "contraintes": "Contraintes actives et annotations",
    "lignes": "État détaillé des lignes",
    "equipements": "Équipements des postes concernés",
    "chemins": "Chemins restants",
    "options": "Alternatives de secours simulées — à valider",
    "schemas": "Sous-schémas des postes concernés",
    "transits": "Transits à cet instant (historique)",
}
SECTIONS_PAR_DEFAUT = tuple(SECTIONS)
SECTIONS.update(rapport_contexte.SECTIONS)
SECTIONS_AVEC_DETAILS = frozenset(("equipements", "chemins", "options", "schemas"))
LARGEURS = {
    "indispo": (4.1, 2.4, 2.1, 2.5, 5.9),
    "coupes": (3.1, 2.2, 2.4, 9.3),
    "alertes": (3.3, 1.5, 1.8, 2.2, 8.2),
    "contraintes": (3.4, 2.5, 3.2, 7.9),
    "lignes": (3.7, 2.6, 2.6, 2.7, 3.7, 1.7),
    "equipements": (2.4, 3.5, 3.1, 2.5, 5.5),
    "chemins": (2.6, 2.6, 11.8),
    "options": (2.1, 0.9, 6.8, 3.5, 3.7),
    "transits": (12, 5),
}


def normaliser_sections(sections: Sequence[str] | None = None) -> tuple[str, ...]:
    """None conserve le rapport complet ; une séquence vide choisit le dossier vide."""
    if sections is None:
        return SECTIONS_PAR_DEFAUT
    choisies = set(sections)
    inconnues = choisies - SECTIONS.keys()
    if inconnues:
        raise ValueError(f"Rubrique inconnue : {', '.join(sorted(inconnues))}")
    return tuple(cle for cle in SECTIONS if cle in choisies)


def _texte_vide(situ: dict, cle: str) -> str:
    if not situ["donnees"]["couvert"]:
        return "Non déterminé : hors couverture."
    if cle == "transits":
        return "Aucune mesure de transit disponible à cet instant."
    if cle == "schemas":
        return "Aucun poste concerné."
    return "Aucun."


# ============================================================================ HTML (imprimable en PDF)
STYLE_HTML = """
:root { color-scheme: light; --marine: #001a70; --texte: #233143; --muted: #647284; --bord: #d5dce3; }
* { box-sizing: border-box; }
body { margin: 0; background: #fff; color: var(--texte); font: 13px/1.5 Arial, Helvetica, sans-serif; }
.document { max-width: 1040px; margin: auto; padding: 22px 28px 28px; }
a { color: #28485f; text-underline-offset: 3px; }
a:focus-visible, .table-wrap:focus-visible, summary:focus-visible { outline: 2px solid #28485f; outline-offset: 3px; }
.entete { position: relative; padding: 0 100px 16px 0; border-bottom: 1px solid var(--bord); }
.identite { display: flex; align-items: center; gap: 20px; margin-bottom: 20px; color: var(--marine); font-size: 13px; }
.identite img { width: 100px; height: auto; }
.territoire { position: absolute; width: 66px; height: 114px; object-fit: contain; right: 12px; top: 48px; }
.masthead::before { content: ""; display: block; width: 42px; height: 3px; background: #ff5e11; margin-bottom: 14px; }
.masthead { margin: 0 0 6px; font-size: 10px; font-weight: 700; color: var(--marine); letter-spacing: .03em; }
h1 { margin: 0 0 8px; color: var(--marine); font-size: 20px; font-weight: 600; line-height: 1.25; }
.metadata { margin: 0; font-size: 11px; line-height: 1.6; }
.metadata > div { display: flex; flex-wrap: wrap; column-gap: 5px; }
.metadata dt { font-weight: 700; }
.metadata dd { margin: 0; overflow-wrap: break-word; }
.metadata .couverture { margin-left: 9px; }
.renvoi-qualite { margin: 4px 0 0; font-size: 10px; }
.sommaire { margin: 8px 0 12px; font-size: 11px; }
.sommaire summary { cursor: pointer; color: #444; width: fit-content; padding: 2px 0; }
.sommaire ol, .sommaire-impression ol { padding: 0; margin: 5px 0; list-style: none; display: flex; flex-wrap: wrap; gap: 3px 14px; }
.sommaire li { min-width: 0; }
.sommaire a { text-decoration: none; }
.sommaire a:hover { text-decoration: underline; }
.sommaire span, .sommaire-impression span { padding-right: 5px; font-variant-numeric: tabular-nums; }
.sommaire-impression { display: none; }
.rapport-section { margin: 18px 0 0; scroll-margin-top: 12px; }
.section-entete { border-left: 3px solid #ff5e11; padding-left: 9px; display: flex; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.section-numero { color: var(--marine); font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
h2 { color: var(--marine); font-size: 14px; line-height: 1.35; margin: 0; font-weight: 700; }
h3 { color: var(--marine); font-size: 12px; margin: 12px 0 5px; }
.indicateurs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0 0 9px; border-block: 1px solid #999; }
.indicateurs > div { padding: 6px 9px 5px 0; min-width: 0; }
.indicateurs dt { font-size: 10px; line-height: 1.35; color: #444; }
.indicateurs dd { margin: 3px 0 0; font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.message p { margin: 3px 0; font-size: 11px; }
.message strong { color: #222; }
.table-wrap { width: 100%; overflow-x: auto; }
table { width: 100%; min-width: 640px; border-collapse: collapse; table-layout: fixed; font-size: 11px; line-height: 1.45; }
table[data-colonnes="2"] { min-width: 380px; }
caption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
th { padding: 6px 7px; background: #001a70; border-block: 1px solid #001a70; color: #fff; font-weight: 700; text-align: left; vertical-align: top; }
tbody tr:nth-child(even) { background: #f3f5f8; }
td { border-bottom: 1px solid #d5dce3; padding: 6px 7px; vertical-align: top; }
th, td { overflow-wrap: break-word; hyphens: auto; }
.vide { margin: 0; color: #555; font-size: 11px; }
.sous { color: #555; font-size: 10px; margin: 0 0 7px; }
.carte-reseau { max-width: 360px; margin: 0 auto; }
figure { margin: 0; }
figcaption { margin-top: 5px; color: #444; font-size: 10px; line-height: 1.4; }
svg { display: block; width: 100%; height: auto; }
.sous-schema { margin: 12px 0 0; break-inside: avoid; }
.sous-schema h3 { margin-top: 0; }
.qualite { margin-top: 25px; padding-top: 10px; border-top: 1px solid #999; scroll-margin-top: 12px; }
.qualite h2, .limites h2 { font-size: 12px; }
.qualite p, .qualite li { font-size: 10px; line-height: 1.5; }
.qualite p { margin: 6px 0; }
.qualite ul { margin: 6px 0 0; padding-left: 18px; }
.limites { margin-top: 15px; padding-top: 10px; border-top: 1px solid #ccc; }
.limites p { margin: 5px 0 0; color: #555; font-size: 10px; line-height: 1.5; }
@media (max-width: 680px) {
  .document { padding: 16px; }
  .entete { padding-right: 0; }
  .territoire { display: none; }
  h1 { font-size: 18px; }
  .metadata .couverture { margin-left: 0; }
  .indicateurs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .indicateurs > div:nth-child(n+3) { border-top: 1px solid #ccc; }
  h2 { font-size: 13px; }
}
@page { size: A4 portrait; margin: 16mm 17mm; }
@media print {
  body { font-size: 10pt; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .document { max-width: none; padding: 0; }
  .noprint, details.sommaire { display: none; }
  .sommaire-impression { display: block; font-size: 8pt; margin-top: 8px; }
  .sommaire-impression a { color: #222; text-decoration: none; }
  h1 { font-size: 16pt; }
  .rapport-section { margin-top: 16px; }
  .section-entete, h3 { break-after: avoid; }
  h2 { font-size: 11pt; }
  .metadata, .indicateurs, .message { break-inside: avoid; }
  .indicateurs { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .indicateurs > div:nth-child(n+3) { border-top: 0; }
  .table-wrap { overflow: visible; }
  table, table[data-colonnes="2"] { min-width: 0; width: 100%; font-size: 8pt; }
  th, td { overflow-wrap: anywhere; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  .carte-reseau { max-width: 90mm; break-inside: avoid; }
  figure, .sous-schema { break-inside: avoid; }
  .sous-schema svg { max-height: 165mm; }
  .limites { break-inside: avoid; }
}
"""


def en_html(situ: dict, details_postes=(), *, sections: Sequence[str] | None = None, contexte: dict | None = None) -> str:
    selection = normaliser_sections(sections)
    contexte = contexte or {}
    for cle in set(selection) & rapport_contexte.SECTIONS.keys():
        if cle not in contexte.get("rubriques", {}):
            raise ValueError(f"Données manquantes pour la rubrique {cle}.")
    s = _sections(situ, [*(details_postes.values() if isinstance(details_postes, dict) else details_postes), *contexte.get("details_postes", [])])
    e = html.escape
    m, k = situ["message"], situ["kpis"]

    def tableau(cle, lignes, entetes=None, largeurs=None, vide=None):
        if not lignes:
            return f'<p class="vide">{e(vide or _texte_vide(situ, cle))}</p>'
        entetes = entetes if entetes is not None else ENTETES[cle]
        largeurs = largeurs if largeurs is not None else LARGEURS[cle]
        colonnes = "".join(f'<col style="width:{largeur / 17 * 100:.2f}%">' for largeur in largeurs)
        tete = "".join(f'<th scope="col">{e(h)}</th>' for h in entetes)
        corps = "".join(
            "<tr>" + "".join(f"<td>{e(c)}</td>" for c in l) + "</tr>" for l in lignes
        )
        return f'<div class="table-wrap" tabindex="0" role="region" aria-label="Tableau : {e(SECTIONS[cle])}"><table data-colonnes="{len(entetes)}"><caption>{e(SECTIONS[cle])}</caption><colgroup>{colonnes}</colgroup><thead><tr>{tete}</tr></thead><tbody>{corps}</tbody></table></div>'

    def synthese():
        indicateurs = (
            ("Ouvrages indisponibles", k["ouvrages_indisponibles"], False),
            ("Postes sans alimentation", k["postes_sans_alimentation"], True),
            ("Postes nouvellement exposés", k["postes_menaces"], True),
            ("Déficit de secours max (MW)", k["deficit_max_mw"], True),
        )
        kpis = "".join(
            f'<div><dt>{e(titre)}</dt><dd>{e(nombre(valeur))}</dd></div>'
            for titre, valeur, _ in indicateurs
        )
        message = "".join(f'<p><strong>{titre}.</strong> {e(m[cle])}</p>' for titre, cle in (("Situation", "situation"), ("Problème", "probleme"), ("Action", "action")))
        return f'<dl class="indicateurs">{kpis}</dl><div class="message">{message}</div>'

    numero_figure = 0

    def figure(caption, dessin, classe=""):
        nonlocal numero_figure
        numero_figure += 1
        legende = f"Figure {numero_figure} — {caption}"
        return f'<figure class="{classe}" aria-label="{e(legende)}">{dessin}<figcaption>{e(legende)}</figcaption></figure>'

    def contenu(cle):
        if cle in rapport_contexte.SECTIONS:
            rubrique = contexte["rubriques"][cle]
            resultat = "".join(f'<p class="sous">{e(note)}</p>' for note in rubrique.get("notes", []))
            if rubrique.get("graphe") is not None:
                graphe = rubrique["graphe"]
                resultat += figure(graphe["caption"], _svg_inline(rapport_contexte.dessiner_graphique(graphe, "svg")))
            for t in rubrique.get("tableaux", []):
                resultat += tableau(cle, t["lignes"], t["entetes"], t["largeurs"], t.get("vide"))
            return resultat
        if cle == "synthese":
            return synthese()
        if cle == "carte":
            return figure(f"Réseau à la situation du {situ['instant']:%d/%m/%Y à %H:%M} (Europe/Paris).", _svg_inline(carte(situ, "svg")), "carte-reseau")
        if cle == "schemas":
            schemas = "".join(
                '<section class="sous-schema"><h3>' + e(d["nom"]) + '</h3>'
                + (f'<p class="sous">{e(d["hypothese"])}</p>' if d.get("hypothese") else "")
                + figure(f"Sous-schéma du poste {d['nom']}.", _svg_inline(schema_poste(d))) + "</section>"
                for d in s["details"]
            )
            return schemas or f'<p class="vide">{e(_texte_vide(situ, cle))}</p>'
        note = '<p class="sous">Classement fourni par le moteur ; ces alternatives ne constituent pas une procédure de manœuvre.</p>' if cle == "options" else ""
        return note + tableau(cle, s[cle])

    sommaire = "".join(f'<li><a href="#{cle}"><span>{i:02d}</span>{e(SECTIONS[cle])}</a></li>' for i, cle in enumerate(selection, 1))
    navigation = (
        f'<details class="sommaire"><summary>Sommaire · {len(selection)} rubrique(s)</summary><nav aria-label="Sommaire du rapport"><ol>{sommaire}</ol></nav></details>'
        f'<nav class="sommaire-impression" aria-label="Sommaire imprimé"><ol>{sommaire}</ol></nav>'
        if selection else '<p class="vide" style="margin-top:12px">Aucune rubrique sélectionnée. Choisissez les données à inclure dans votre rapport.</p>'
    )
    rubriques = "".join(
        f'<section class="rapport-section" id="{cle}" aria-labelledby="titre-{cle}"><header class="section-entete"><span class="section-numero" aria-hidden="true">{i:02d}</span><h2 id="titre-{cle}">{e(SECTIONS[cle])}</h2></header>{contenu(cle)}</section>'
        for i, cle in enumerate(selection, 1)
    )
    avertissements = "".join(f"<li>{e(t)}</li>" for t in dict.fromkeys([*situ.get("avertissements", []), *contexte.get("avertissements", [])]))
    couvert = situ["donnees"]["couvert"]
    couverture = "Couverture confirmée" if couvert else "Données hors couverture · état non déterminé"
    qualite = (
        '<aside class="qualite" id="qualite" aria-labelledby="titre-qualite"><h2 id="titre-qualite">Hypothèses et qualité des données</h2>'
        f'<p>Source : {e(situ["donnees"]["libelle"])}. {couverture}.</p>'
        + (f'<ul>{avertissements}</ul>' if avertissements else '<p>Aucun avertissement complémentaire fourni par la situation.</p>')
        + '</aside>'
    )
    genere = datetime.now(ZoneInfo("Europe/Paris"))
    return f"""<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{e(s["titre"])}</title>
<style>{STYLE_HTML}</style></head><body><main class="document">
<header class="entete"><div class="identite"><img src="data:image/png;base64,{LOGO_BASE64}" alt="EDF"><span>Corse / Réseau HTB</span></div><img class="territoire" src="data:image/png;base64,{CONTOUR_BASE64}" alt="Contour géographique de la Corse"><p class="masthead">RAPPORT DE SITUATION</p><h1>{e(s["titre"])}</h1>
<dl class="metadata"><div><dt>Situation :</dt><dd>{situ["instant"]:%d/%m/%Y à %H:%M} (Europe/Paris) · semaine {situ["semaine"]} · limites de reprise {e(situ["saison"])}</dd></div>
<div><dt>Configuration des lignes :</dt><dd>{e(description_configuration(situ))}</dd></div>
<div><dt>Source :</dt><dd>{e(situ["donnees"]["libelle"])}</dd><dd class="couverture">{couverture}</dd></div>
<div><dt>Généré le :</dt><dd>{genere:%d/%m/%Y à %H:%M} (Europe/Paris)</dd></div></dl>
<p class="renvoi-qualite"><a href="#qualite">Hypothèses et qualité des données</a></p></header>
{navigation}{rubriques}{qualite}
<footer class="limites"><h2>Périmètre et limites de l’analyse</h2><p>{e(LIMITES)}</p><p class="source-territoire">Contour géographique : <a href="https://www.data.gouv.fr/datasets/contours-administratifs">IGN Admin Express</a>, licence ODbL 1.0.</p></footer>
</main></body></html>"""


# ============================================================================ Word

def en_word(situ: dict, details_postes=(), *, sections: Sequence[str] | None = None, contexte: dict | None = None) -> bytes:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    selection = normaliser_sections(sections)
    contexte = contexte or {}
    for cle in set(selection) & rapport_contexte.SECTIONS.keys():
        if cle not in contexte.get("rubriques", {}):
            raise ValueError(f"Données manquantes pour la rubrique {cle}.")
    s = _sections(situ, [*(details_postes.values() if isinstance(details_postes, dict) else details_postes), *contexte.get("details_postes", [])])
    m, k = situ["message"], situ["kpis"]
    doc = Document()
    page = doc.sections[0]
    page.page_width, page.page_height = Cm(21), Cm(29.7)
    page.top_margin = Cm(2.4)
    page.bottom_margin = Cm(1.7)
    page.left_margin = page.right_margin = Cm(2)
    page.header_distance = page.footer_distance = Cm(0.8)
    normal = doc.styles["Normal"]
    normal.font.name = "Arial"
    normal.font.size = Pt(10)
    normal.font.color.rgb = RGBColor.from_string("222222")
    normal.paragraph_format.space_after = Pt(4)
    normal.paragraph_format.line_spacing = 1.12
    for style, taille in (("Title", 19), ("Heading 1", 14), ("Heading 2", 12), ("Heading 3", 10)):
        h = doc.styles[style]
        h.font.name = "Arial"
        h.font.size = Pt(taille)
        h.font.color.rgb = RGBColor.from_string("001A70")
        h.paragraph_format.keep_with_next = True
        h.paragraph_format.space_before = Pt(11)
        h.paragraph_format.space_after = Pt(5)

    entete = page.header.paragraphs[0]
    bandeau = page.header.add_table(rows=1, cols=2, width=Cm(17))
    bandeau.autofit = False
    bandeau.columns[0].width = Cm(8.5)
    bandeau.columns[1].width = Cm(8.5)
    logo = bandeau.cell(0, 0).paragraphs[0]
    logo.paragraph_format.space_after = Pt(0)
    logo.add_run().add_picture(io.BytesIO(LOGO_PNG), width=Cm(2.3))
    marque = bandeau.cell(0, 1).paragraphs[0]
    marque.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    marque.paragraph_format.space_after = Pt(0)
    texte_marque = marque.add_run("Corse / Réseau HTB")
    texte_marque.font.size = Pt(10)
    texte_marque.font.color.rgb = RGBColor.from_string("001A70")
    entete._p.getparent().remove(entete._p)
    for nom_style in ("Title", "Heading 2"):
        bordures = OxmlElement("w:pBdr")
        bordure = OxmlElement("w:left" if nom_style == "Heading 2" else "w:bottom")
        for cle_, valeur_ in (("val", "single"), ("sz", "12" if nom_style == "Heading 2" else "6"), ("space", "6"), ("color", "FF5E11")):
            bordure.set(qn(f"w:{cle_}"), valeur_)
        bordures.append(bordure)
        doc.styles[nom_style].element.get_or_add_pPr().append(bordures)
    pied = page.footer.paragraphs[0]
    pied.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    pied.add_run(f"Situation du {situ['instant']:%d/%m/%Y %H:%M}  ·  Page ").font.size = Pt(8)
    champ = OxmlElement("w:fldSimple")
    champ.set(qn("w:instr"), "PAGE")
    pied._p.append(champ)
    doc.add_heading(s["titre"], level=0)
    genere = datetime.now(ZoneInfo("Europe/Paris"))
    couverture = "Couverture confirmée" if situ["donnees"]["couvert"] else "Données hors couverture · état non déterminé"
    doc.add_paragraph(f"Situation du {situ['instant']:%d/%m/%Y à %H:%M} (Europe/Paris) · semaine {situ['semaine']} · limites de reprise {situ['saison']}")
    doc.add_paragraph(description_configuration(situ))
    doc.add_paragraph(f"Source : {situ['donnees']['libelle']} · {couverture}\nGénéré le {genere:%d/%m/%Y à %H:%M} (Europe/Paris)")

    def couleur_cellule(cellule, couleur):
        fond = OxmlElement("w:shd")
        fond.set(qn("w:fill"), couleur)
        cellule._tc.get_or_add_tcPr().append(fond)

    def regles_tableau(table):
        table.style = "Normal Table"
        bordures = OxmlElement("w:tblBorders")
        for cote in ("top", "bottom", "insideH"):
            bordure = OxmlElement(f"w:{cote}")
            bordure.set(qn("w:val"), "single")
            bordure.set(qn("w:sz"), "4")
            bordure.set(qn("w:color"), "D5DCE3")
            bordures.append(bordure)
        table._tbl.tblPr.append(bordures)

    def texte_cellule(cellule, texte, entete=False):
        cellule.text = texte
        for paragraphe in cellule.paragraphs:
            paragraphe.paragraph_format.space_after = Pt(3)
            paragraphe.paragraph_format.space_before = Pt(3)
            for run in paragraphe.runs:
                run.font.size = Pt(9)
                run.bold = entete
                if entete:
                    run.font.color.rgb = RGBColor.from_string("FFFFFF")

    def tableau(cle, donnees=None):
        lignes = donnees["lignes"] if donnees is not None else s[cle]
        entetes = donnees["entetes"] if donnees is not None else ENTETES[cle]
        largeurs = donnees["largeurs"] if donnees is not None else LARGEURS[cle]
        if not lignes:
            doc.add_paragraph(donnees.get("vide", "Aucune donnée disponible.") if donnees is not None else _texte_vide(situ, cle))
            return
        tab = doc.add_table(rows=1, cols=len(entetes))
        regles_tableau(tab)
        tab.autofit = False
        for colonne, largeur in zip(tab.columns, largeurs):
            colonne.width = Cm(largeur)
        for i, h in enumerate(entetes):
            cellule = tab.rows[0].cells[i]
            cellule.width = tab.columns[i].width
            texte_cellule(cellule, h, True)
            couleur_cellule(cellule, "001A70")
        tab.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
        for numero_ligne, l in enumerate(lignes):
            ligne = tab.add_row()
            ligne._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
            for i, (cellule, contenu) in enumerate(zip(ligne.cells, l)):
                cellule.width = tab.columns[i].width
                texte_cellule(cellule, contenu)
                if numero_ligne % 2:
                    couleur_cellule(cellule, "F3F5F8")
        doc.add_paragraph().paragraph_format.space_after = Pt(0)

    numero_figure = 0
    for numero, cle in enumerate(selection, 1):
        doc.add_heading(f"{numero:02d}  {SECTIONS[cle]}", level=2)
        if cle in rapport_contexte.SECTIONS:
            rubrique = contexte["rubriques"][cle]
            for note in rubrique.get("notes", []):
                doc.add_paragraph(note)
            if rubrique.get("graphe") is not None:
                graphe = rubrique["graphe"]
                doc.add_picture(io.BytesIO(rapport_contexte.dessiner_graphique(graphe, "png")), width=Cm(16.5))
                doc.paragraphs[-1].paragraph_format.keep_with_next = True
                numero_figure += 1
                doc.add_paragraph(f"Figure {numero_figure} — {graphe['caption']}", style="Caption")
            for donnees_tableau in rubrique.get("tableaux", []):
                tableau(cle, donnees_tableau)
        elif cle == "synthese":
            t = doc.add_table(rows=2, cols=4)
            regles_tableau(t)
            t.autofit = False
            for colonne in t.columns:
                colonne.width = Cm(4.25)
            for i, (titre, valeur) in enumerate((
                ("Ouvrages indisponibles", k["ouvrages_indisponibles"]),
                ("Postes sans alimentation", k["postes_sans_alimentation"]),
                ("Postes nouvellement exposés", k["postes_menaces"]),
                ("Déficit de secours max (MW)", k["deficit_max_mw"]),
            )):
                for ligne in t.rows:
                    ligne.cells[i].width = Cm(4.25)
                texte_cellule(t.cell(0, i), titre, True)
                couleur_cellule(t.cell(0, i), "001A70")
                texte_cellule(t.cell(1, i), nombre(valeur))
            for titre, texte in (("Situation", m["situation"]), ("Problème", m["probleme"]), ("Action", m["action"])):
                p = doc.add_paragraph()
                p.add_run(f"{titre}. ").bold = True
                p.add_run(texte)
        elif cle == "carte":
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.add_run().add_picture(io.BytesIO(carte(situ, "png")), height=Cm(13))
            p.paragraph_format.keep_with_next = True
            numero_figure += 1
            doc.add_paragraph(f"Figure {numero_figure} — Réseau à la situation du {situ['instant']:%d/%m/%Y à %H:%M} (Europe/Paris).", style="Caption")
        elif cle == "schemas":
            for detail in s["details"]:
                doc.add_heading(detail["nom"], level=3)
                if detail.get("hypothese"):
                    doc.add_paragraph(detail["hypothese"]).paragraph_format.keep_with_next = True
                doc.add_picture(io.BytesIO(schema_poste(detail, "png")), width=Cm(16.5))
                doc.paragraphs[-1].paragraph_format.keep_with_next = True
                numero_figure += 1
                doc.add_paragraph(f"Figure {numero_figure} — Sous-schéma du poste {detail['nom']}.", style="Caption")
            if not s["details"]:
                doc.add_paragraph(_texte_vide(situ, cle))
        else:
            if cle == "options":
                doc.add_paragraph("Classement fourni par le moteur ; les alternatives simulées ne constituent pas une procédure de manœuvre.")
            tableau(cle)
    if not selection:
        doc.add_paragraph("Aucune rubrique sélectionnée. Choisissez les données à inclure dans votre rapport.")
    doc.add_heading("Hypothèses et qualité des données", level=2)
    doc.add_paragraph(f"Source : {situ['donnees']['libelle']}. {couverture}.")
    avertissements = list(dict.fromkeys([*situ.get("avertissements", []), *contexte.get("avertissements", [])]))
    for avertissement in avertissements:
        doc.add_paragraph(avertissement)
    if not avertissements:
        doc.add_paragraph("Aucun avertissement complémentaire fourni par la situation.")
    doc.add_heading("Périmètre et limites de l’analyse", level=2)
    p = doc.add_paragraph(LIMITES)
    for run in p.runs:
        run.italic = True
        run.font.size = Pt(8)
    tampon = io.BytesIO()
    doc.save(tampon)
    return tampon.getvalue()
