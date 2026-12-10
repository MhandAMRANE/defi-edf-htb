"""Rapports : la carte du réseau (SVG / PNG) et un rapport complet en HTML (imprimable en PDF) ou en Word.

Le même rapport sert pour :
  - une date passée : état du réseau, lignes ouvertes, transits ;
  - une date future ou une simulation : alertes N-1 et leur description, capacités de secours.
"""

import html
import io
import textwrap
from datetime import datetime

import matplotlib

matplotlib.use("Agg")  # dessin sans écran (serveur)
import matplotlib.pyplot as plt  # noqa: E402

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
}
LIBELLE_ETAT = {
    "en_service": "En service",
    "consigne": "Consignée",
    "consigne_fictif": "Consignation fictive",
    "perte": "Perte simulée",
    "ouverte": "Ouverte (disjoncteur ou jeu de barres)",
    "inconnu": "État inconnu",
    "degrade": "Dégradée (signalée par un utilisateur)",
}


def carte(situ: dict, format_: str = "svg") -> bytes:
    """Dessine le réseau dans l'état de la situation. format_ = svg | png."""
    postes = {p["nom"]: p for p in situ["postes"]}
    fig, ax = plt.subplots(figsize=(5.2, 8.2), dpi=150)
    for l in situ["lignes"]:
        a, b = postes[l["depart"]], postes[l["arrivee"]]
        style = dict(STYLE_LIGNE.get(l["etat"], STYLE_LIGNE["inconnu"]))
        if l["critique"] and l["etat"] == "en_service":
            style.update(color=ORANGE, lw=2.4)
        decal = 0.004 * (
            1 if l["nom"].endswith("_A") else -1 if l["nom"].endswith("_B") else 0
        )
        ax.plot(
            [a["lon"] + decal, b["lon"] + decal],
            [a["lat"], b["lat"]],
            solid_capstyle="round",
            **style,
            zorder=1,
        )
        if l.get("annotations"):  # losange blanc au milieu de la ligne : elle porte une annotation
            ax.scatter((a["lon"] + b["lon"]) / 2 + decal, (a["lat"] + b["lat"]) / 2, marker="D", s=16,
                       c="white", edgecolors="#3A3A38", linewidths=0.8, zorder=3)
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
        plt.Line2D([], [], **STYLE_LIGNE[e], label=LIBELLE_ETAT[e])
        for e in ("en_service", "degrade", "consigne", "consigne_fictif", "perte", "inconnu")
    ]
    sans_sources = situ.get("conclusion") == "connectivite"
    legende += [
        plt.Line2D([], [], color=ORANGE, lw=2.4, label="Ligne critique (N-1)"),
        plt.Line2D(
            [],
            [],
            marker="o",
            ls="",
            markerfacecolor=ORANGE,
            markeredgecolor="#3A3A38",
            label="Poste menacé (N-1)",
        ),
        plt.Line2D(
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
        plt.Line2D([], [], marker="D", ls="", markersize=4, markerfacecolor="white",
                   markeredgecolor="#3A3A38", label="Ligne annotée"),
    ]
    ax.legend(handles=legende, loc="lower left", fontsize=6, frameon=False)
    notes = [situ["donnees"]["libelle"]] + situ.get("avertissements", [])
    notes_texte = "\n".join(textwrap.fill(n, 85) for n in notes)
    fig.text(0.08, 0.01, notes_texte, fontsize=6, va="top", color="#5F5E5A")
    tampon = io.BytesIO()
    fig.savefig(tampon, format=format_, bbox_inches="tight")
    plt.close(fig)
    return tampon.getvalue()


# ============================================================================ contenu commun
def nombre(v, decimales=False):
    return "Inconnu" if v is None else f"{v:.1f}" if decimales else str(v)


def _sections(situ: dict) -> dict:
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
    annotations = [
        [
            a["ouvrage"][2:] + (" (poste)" if a["ouvrage"].startswith("P:") else ""),
            a["texte"],
            "oui" if a["degrade"] else "—",
            a["auteur"],
            (f"{a['debut']:%d/%m/%Y %H:%M}" if a.get("debut") else "…") + " → "
            + (f"{a['fin']:%d/%m/%Y %H:%M}" if a.get("fin") else "…"),
        ]
        for a in situ.get("annotations", [])
    ]
    titre = (
        "Rapport de risques — prévisionnel / simulation"
        if futur
        else "Rapport d'état du réseau — historique"
    )
    if not situ["donnees"]["couvert"]:
        titre = "Rapport de situation — données indisponibles"
    return {
        "titre": titre,
        "indispo": indispo,
        "alertes": alertes,
        "coupes": coupes,
        "transits": transits,
        "annotations": annotations,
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
    "annotations": ["Ouvrage", "Note", "Dégradée", "Auteur", "Période"],
}
LIMITES = (
    "Prototype pédagogique, données anonymisées, textes de contraintes fictifs. Ne doit pas guider des manœuvres "
    "réelles. Architecture interne des postes générée par hypothèse (config/parametres.json). Analyse N-1 "
    "topologique : elle ne vérifie pas la capacité thermique des lignes restantes."
)


# ============================================================================ HTML (imprimable en PDF)
def en_html(situ: dict) -> str:
    s = _sections(situ)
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
.limites{{color:#6b6b68;font-size:11px;margin-top:24px}} @media print{{body{{margin:0}} .noprint{{display:none}}}}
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
{"<h2>Annotations des utilisateurs</h2>" + tableau("annotations", s["annotations"]) if s["annotations"] else ""}
{"<h2>Transits à cet instant (historique)</h2>" + tableau("transits", s["transits"]) if s["transits"] else ""}
<p class="limites">{e(LIMITES)}</p></body></html>"""


# ============================================================================ Word
def en_word(situ: dict) -> bytes:
    from docx import Document
    from docx.shared import Cm, Pt

    s = _sections(situ)
    m, k = situ["message"], situ["kpis"]
    doc = Document()
    doc.styles["Normal"].font.size = Pt(10)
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
    doc.add_picture(io.BytesIO(carte(situ, "png")), width=Cm(11))

    def tableau(titre, cle, lignes):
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
        for i, h in enumerate(ENTETES[cle]):
            tab.rows[0].cells[i].text = h
        for l in lignes:
            cellules = tab.add_row().cells
            for i, c in enumerate(l):
                cellules[i].text = c

    tableau("Ouvrages indisponibles", "indispo", s["indispo"])
    tableau("Postes sans alimentation", "coupes", s["coupes"])
    tableau(
        "Alertes N-1 : ouvrages dont la perte couperait des postes",
        "alertes",
        s["alertes"],
    )
    if s["annotations"]:
        tableau("Annotations des utilisateurs", "annotations", s["annotations"])
    if s["transits"]:
        tableau("Transits à cet instant (historique)", "transits", s["transits"])
    doc.add_paragraph(LIMITES).runs[0].italic = True
    tampon = io.BytesIO()
    doc.save(tampon)
    return tampon.getvalue()
