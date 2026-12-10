"""Rapports : la carte du réseau (SVG / PNG) et un rapport complet en HTML (imprimable en PDF) ou en Word.

Le même rapport sert pour :
  - une date passée : état du réseau, lignes ouvertes, transits ;
  - une date future ou une simulation : alertes N-1 et leur description, capacités de secours.
"""

import html
import io
import textwrap
from datetime import datetime

from matplotlib.figure import Figure
from matplotlib.lines import Line2D

from backend import sous_schemas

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
    "consigne_fictif": "Consignation fictive",
    "perte": "Perte simulée",
    "ouverte": "Ouverte (disjoncteur ou jeu de barres)",
    "inconnu": "État inconnu",
    "degrade": "Dégradée (signalée par un utilisateur)",
    "panne": "Panne",
    "hors_service": "Hors service",
}


def carte(situ: dict, format_: str = "svg") -> bytes:
    """Dessine le réseau dans l'état de la situation. format_ = svg | png."""
    postes = {p["nom"]: p for p in situ["postes"]}
    fig = Figure(figsize=(5.2, 8.2), dpi=150)
    ax = fig.subplots()
    for l in situ["lignes"]:
        a, b = postes[l["depart"]], postes[l["arrivee"]]
        style = dict(STYLE_LIGNE.get(l["etat"], STYLE_LIGNE["inconnu"]))
        if l["critique"] and l["etat"] == "en_service":
            style.update(color=ORANGE, lw=2.4)
        decal = 0.004 * (
            1 if l["nom"].endswith("_A") else -1 if l["nom"].endswith("_B") else 0
        )
        traits = ax.plot(
            [a["lon"] + decal, b["lon"] + decal],
            [a["lat"], b["lat"]],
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
        ax.scatter(
            p["lon"],
            p["lat"],
            s=taille,
            c=couleur,
            edgecolors="#3A3A38",
            linewidths=0.8,
            zorder=2,
        )
        ax.annotate(
            p["nom"].replace("Poste", "P"),
            (p["lon"], p["lat"]),
            xytext=(4, 3),
            textcoords="offset points",
            fontsize=6,
            color="#3A3A38",
        )
    ax.set_aspect(1 / 0.74)  # correction de la latitude (~42° N)
    ax.axis("off")
    ax.set_title(
        f"Réseau HTB — {situ['instant']:%d/%m/%Y %H:%M}",
        fontsize=9,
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
        Line2D([], [], color=ORANGE, lw=2.4, label="Ligne critique (N-1)"),
        Line2D(
            [],
            [],
            marker="o",
            ls="",
            markerfacecolor=ORANGE,
            markeredgecolor="#3A3A38",
            label="Poste menacé (N-1)",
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
    ax.legend(handles=legende, loc="lower left", fontsize=6, frameon=False)
    notes = [situ["donnees"]["libelle"]] + situ.get("avertissements", [])
    notes_texte = "\n".join(textwrap.fill(n, 85) for n in notes)
    fig.text(0.08, 0.01, notes_texte, fontsize=6, va="top", color="#5F5E5A")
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
        "Alternative fictive",
        "Reprise théorique (MW)",
        "Déficit résiduel (MW)",
    ],
}
LIMITES = (
    "Prototype pédagogique : origine et qualité des données selon le référentiel chargé. Les alternatives de secours présentées sont fictives et demandent validation. Ne doit pas guider des manœuvres "
    "réelles. Architecture interne simplifiée ou générée : suivre les hypothèses indiquées pour chaque poste. Analyse N-1 "
    "topologique : elle ne vérifie pas la capacité thermique des lignes restantes."
)


# ============================================================================ HTML (imprimable en PDF)
def en_html(situ: dict, details_postes=()) -> str:
    s = _sections(situ, details_postes)
    e = html.escape
    m, k = situ["message"], situ["kpis"]

    def tableau(cle, lignes):
        if not lignes:
            texte = (
                "Aucun."
                if situ["donnees"]["couvert"]
                else "Non déterminé : hors couverture."
            )
            return f"<p class='vide'>{texte}</p>"
        tete = "".join(f"<th>{e(h)}</th>" for h in ENTETES[cle])
        corps = "".join(
            "<tr>" + "".join(f"<td>{e(c)}</td>" for c in l) + "</tr>" for l in lignes
        )
        return f"<table><thead><tr>{tete}</tr></thead><tbody>{corps}</tbody></table>"

    svg = carte(situ, "svg").decode("utf-8")
    svg = svg[svg.find("<svg") :]
    kpi = lambda titre, v, alerte: (
        f"<div class='kpi{' alerte' if alerte else ''}'><span>{e(titre)}</span><strong>{e(nombre(v))}</strong></div>"
    )
    alerte = lambda v: v is not None and v > 0
    qualite = "".join(f"<li>{e(t)}</li>" for t in situ.get("avertissements", []))
    schemas = "".join(
        '<section class="sous-schema"><h3>'
        + e(d["nom"])
        + "</h3><p class='sous'>"
        + e(d.get("hypothese", ""))
        + "</p>"
        + _svg_inline(schema_poste(d))
        + "</section>"
        for d in s["details"]
    )
    vide_schemas = (
        "Aucun poste concerné."
        if situ["donnees"]["couvert"]
        else "Non déterminé : hors couverture."
    )
    return f"""<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>{e(s["titre"])}</title>
<style>
body{{font-family:system-ui,sans-serif;color:#2b2b2a;max-width:1000px;margin:24px auto;padding:0 16px;font-size:13px}}
h1{{font-size:20px;margin:0}} h2{{font-size:15px;margin:22px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}}
.sous{{color:#6b6b68}} .grille{{display:grid;grid-template-columns:360px 1fr;gap:18px;align-items:start}}
.kpis{{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0}}
.kpi{{border-left:3px solid #ccc;padding:4px 10px}} .kpi span{{display:block;color:#6b6b68;font-size:11px}}
.kpi strong{{font-size:22px}} .kpi.alerte{{border-color:#C62828}} .kpi.alerte strong{{color:#C62828}}
.message{{background:#f6f6f4;padding:10px 12px;border-left:4px solid {"#C62828" if m["niveau"] == "rouge" else "#D9822B" if m["niveau"] == "orange" else "#9A9A96"}}}
table{{width:100%;border-collapse:collapse;margin-bottom:6px}} th{{text-align:left;color:#6b6b68;font-weight:500;border-bottom:2px solid #ddd;padding:4px}}
td{{border-bottom:1px solid #eee;padding:4px;vertical-align:top}} .vide{{color:#6b6b68}} svg{{width:100%;height:auto}}
.limites{{color:#6b6b68;font-size:11px;margin-top:24px}} .sous-schema{{break-inside:avoid}} @media print{{body{{margin:0}} .noprint{{display:none}}}}
</style></head><body>
<p class="noprint sous">Pour obtenir un PDF : Ctrl + P → « Enregistrer au format PDF ».</p>
<h1>{e(s["titre"])}</h1>
<p class="sous">Situation du {situ["instant"]:%d/%m/%Y à %H:%M} · semaine {situ["semaine"]} · limites de reprise {situ["saison"]} ·
données : {e(situ["donnees"]["libelle"])} · généré le {datetime.now():%d/%m/%Y %H:%M}</p>
<ul class="sous">{qualite}</ul>
<div class="kpis">{kpi("Ouvrages indisponibles", k["ouvrages_indisponibles"], False)}{kpi("Postes sans alimentation", k["postes_sans_alimentation"], alerte(k["postes_sans_alimentation"]))}
{kpi("Postes menacés (N-1)", k["postes_menaces"], alerte(k["postes_menaces"]))}{kpi("Déficit de secours max (MW)", k["deficit_max_mw"], alerte(k["deficit_max_mw"]))}</div>
<div class="message"><strong>Situation.</strong> {e(m["situation"])}<br><strong>Problème.</strong> {e(m["probleme"])}<br><strong>Action.</strong> {e(m["action"])}</div>
<div class="grille"><div>{svg}</div><div>
<h2>Ouvrages indisponibles</h2>{tableau("indispo", s["indispo"])}
<h2>Postes sans alimentation</h2>{tableau("coupes", s["coupes"])}
</div></div>
<h2>Alertes N-1 : ouvrages dont la perte couperait des postes</h2>{tableau("alertes", s["alertes"])}
<h2>Contraintes actives et annotations</h2>{tableau("contraintes", s["contraintes"])}
<h2>État détaillé des lignes</h2>{tableau("lignes", s["lignes"])}
<h2>Équipements des postes concernés</h2>{tableau("equipements", s["equipements"])}
<h2>Chemins restants</h2>{tableau("chemins", s["chemins"])}
<h2>Alternatives de secours fictives — à valider</h2><p class="sous">Classement fourni par le moteur ; ces alternatives ne constituent pas une procédure de manœuvre.</p>{tableau("options", s["options"])}
<h2>Sous-schémas des postes concernés</h2>{schemas or '<p class="vide">' + vide_schemas + "</p>"}
{"<h2>Transits à cet instant (historique)</h2>" + tableau("transits", s["transits"]) if s["transits"] else ""}
<p class="limites">{e(LIMITES)}</p></body></html>"""


# ============================================================================ Word
def en_word(situ: dict, details_postes=()) -> bytes:
    from docx import Document
    from docx.oxml import OxmlElement
    from docx.shared import Cm, Pt

    s = _sections(situ, details_postes)
    m, k = situ["message"], situ["kpis"]
    doc = Document()
    page = doc.sections[0]
    page.page_width, page.page_height = Cm(21), Cm(29.7)
    page.top_margin = page.bottom_margin = Cm(1.7)
    page.left_margin = page.right_margin = Cm(2)
    normal = doc.styles["Normal"]
    normal.font.size = Pt(10)
    normal.paragraph_format.space_after = Pt(4)
    doc.add_heading(s["titre"], level=1)
    doc.add_paragraph(
        f"Situation du {situ['instant']:%d/%m/%Y à %H:%M} — semaine {situ['semaine']} — "
        f"limites de reprise {situ['saison']} — données : {situ['donnees']['libelle']}"
    )
    for avertissement in situ.get("avertissements", []):
        doc.add_paragraph(avertissement)
    for titre, texte in (
        ("Situation", m["situation"]),
        ("Problème", m["probleme"]),
        ("Action", m["action"]),
    ):
        p = doc.add_paragraph()
        p.add_run(f"{titre}. ").bold = True
        p.add_run(texte)
    t = doc.add_table(rows=2, cols=4)
    t.style = "Light Grid Accent 1"
    for i, (titre, v) in enumerate(
        (
            ("Ouvrages indisponibles", k["ouvrages_indisponibles"]),
            ("Postes sans alimentation", k["postes_sans_alimentation"]),
            ("Postes menacés (N-1)", k["postes_menaces"]),
            ("Déficit de secours max (MW)", k["deficit_max_mw"]),
        )
    ):
        t.cell(0, i).text, t.cell(1, i).text = titre, nombre(v)
    doc.add_picture(io.BytesIO(carte(situ, "png")), height=Cm(12))

    def tableau(titre, cle, lignes, largeurs=None):
        doc.add_heading(titre, level=2)
        if not lignes:
            doc.add_paragraph(
                "Aucun."
                if situ["donnees"]["couvert"]
                else "Non déterminé : hors couverture."
            )
            return
        tab = doc.add_table(rows=1, cols=len(ENTETES[cle]))
        tab.style = "Light List Accent 1"
        tab.autofit = False
        if largeurs:
            for colonne, largeur in zip(tab.columns, largeurs):
                colonne.width = Cm(largeur)
        for i, h in enumerate(ENTETES[cle]):
            tab.rows[0].cells[i].text = h
            tab.rows[0].cells[i].width = tab.columns[i].width
        tab.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
        for l in lignes:
            ligne = tab.add_row()
            ligne._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
            for i, (cellule, contenu) in enumerate(zip(ligne.cells, l)):
                cellule.width = tab.columns[i].width
                cellule.text = contenu

    tableau("Ouvrages indisponibles", "indispo", s["indispo"], (4, 3, 2, 3, 5))
    tableau("Postes sans alimentation", "coupes", s["coupes"])
    tableau(
        "Alertes N-1 : ouvrages dont la perte couperait des postes",
        "alertes",
        s["alertes"],
    )
    if s["transits"]:
        tableau("Transits à cet instant (historique)", "transits", s["transits"])
    tableau(
        "Contraintes actives et annotations",
        "contraintes",
        s["contraintes"],
        (3.4, 2.8, 3, 7.8),
    )
    tableau("État détaillé des lignes", "lignes", s["lignes"], (4, 2, 2, 3, 4, 2))
    tableau(
        "Équipements des postes concernés",
        "equipements",
        s["equipements"],
        (2, 4, 3, 2.7, 5.3),
    )
    tableau("Chemins restants", "chemins", s["chemins"])
    doc.add_paragraph(
        "Classement fourni par le moteur ; les alternatives fictives ne constituent pas une procédure de manœuvre."
    )
    tableau("Alternatives de secours fictives — à valider", "options", s["options"])
    doc.add_heading("Sous-schémas des postes concernés", level=2)
    for detail in s["details"]:
        doc.add_heading(detail["nom"], level=3)
        doc.add_picture(io.BytesIO(schema_poste(detail, "png")), width=Cm(13))
    if not s["details"]:
        doc.add_paragraph(
            "Aucun poste concerné."
            if situ["donnees"]["couvert"]
            else "Non déterminé : hors couverture."
        )
    doc.add_paragraph(LIMITES).runs[0].italic = True
    tampon = io.BytesIO()
    doc.save(tampon)
    return tampon.getvalue()
