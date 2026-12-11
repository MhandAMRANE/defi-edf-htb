"""Rendu SVG/PNG commun des sous-schémas, sans lecture de base ni recalcul réseau."""

import io
import textwrap
from threading import Lock

import matplotlib
from matplotlib.figure import Figure
from matplotlib.font_manager import FontProperties
from matplotlib.textpath import TextToPath
from matplotlib.patches import Circle, Rectangle

COULEURS = {
    "en_service": "#393936",
    "degrade": "#00908A",
    "inconnu": "#8492A1",
    "hors_tension": "#9A9A96",
    "consigne": "#1F5FBF",
    "consigne_fictif": "#1F5FBF",
    "ouverte": "#1F5FBF",
    "perte": "#C62828",
}
VERROU_IMAGE = Lock()


def en_image(fig, format_="svg"):
    if format_ not in ("svg", "png"):
        raise ValueError("format doit valoir svg ou png")
    tampon = io.BytesIO()
    # Les identifiants et libellés restent consultables dans le XML SVG autonome.
    with VERROU_IMAGE:
        with matplotlib.rc_context(
            {"svg.fonttype": "none", "svg.hashsalt": "reseau-htb"}
        ):
            fig.savefig(tampon, format=format_, dpi=150, bbox_inches="tight")
    return tampon.getvalue()


def dessiner(detail, format_="svg"):
    schema = detail.get("schema")
    if not schema or not schema.get("jeux_de_barres"):
        return connectivite(detail, format_)
    departs, trs, barres = (
        schema["departs"],
        schema["transformateurs"],
        schema["jeux_de_barres"],
    )
    colonnes = max(len(departs), len(trs), 2)
    largeur = max(8, colonnes * 1.65 + 1.5)
    fig = Figure(figsize=(largeur, 5.2 + max(0, len(barres) - 2) * 0.6))
    ax = fig.subplots()
    y_barres = {j["id"]: 3.2 - i * 0.65 for i, j in enumerate(barres)}
    bas = min(y_barres.values())
    x_fin = colonnes + 1.0
    ax.set_xlim(-0.15, x_fin + 0.7)
    # Une colonne doit contenir son libellé, même si plusieurs transformateurs
    # partagent un poste avec beaucoup de départs.
    pas_points = largeur * 72 * ax.get_position().width / (x_fin + 0.85)
    mesure = TextToPath()

    def libelle(texte, taille, fraction=0.85):
        police = FontProperties(size=taille)
        largeur_max = pas_points * fraction
        resultat = []
        for paragraphe in str(texte).splitlines():
            largeur_caracteres = max(1, int(largeur_max / (taille * 0.5)))
            while True:
                morceaux = textwrap.wrap(paragraphe, largeur_caracteres)
                if largeur_caracteres == 1 or all(
                    mesure.get_text_width_height_descent(mot, police, False)[0] <= largeur_max
                    for mot in morceaux
                ):
                    resultat.extend(morceaux)
                    break
                largeur_caracteres -= 1
        return "\n".join(resultat)

    def trait(xs, ys, etat="en_service", epaisseur=1.5):
        couleur = COULEURS.get(etat, COULEURS["inconnu"])
        ax.plot(
            xs,
            ys,
            color=couleur,
            lw=epaisseur,
            ls="-" if etat in ("en_service", "degrade") else "--",
        )

    def dj(objet, x, y):
        etat = objet["etat"]
        couleur = COULEURS.get(etat, COULEURS["inconnu"])
        ax.add_patch(
            Rectangle(
                (x - 0.065, y - 0.09),
                0.13,
                0.18,
                lw=1.4,
                edgecolor=couleur,
                facecolor=couleur if etat == "en_service" else "white",
                linestyle=":" if etat == "inconnu" else "-",
                zorder=5,
            )
        )
        ax.text(x + 0.1, y, libelle(objet["id"], 6, 0.8), fontsize=6, va="center")

    for i, d in enumerate(departs):
        x, y = i + 1.35, y_barres[d["jeu_de_barres"]]
        trait([x, x], [y, 4.35], d["etat_ligne"])
        dj(d["disjoncteur"], x, 3.85)
        ax.text(
            x,
            4.47,
            libelle(f"{d['ligne']} → {d['vers']}", 7),
            fontsize=7,
            ha="center",
            va="bottom",
        )
    for j in barres:
        y = y_barres[j["id"]]
        etat = j["etat"]
        if etat == "en_service" and not j.get("sous_tension"):
            etat = "inconnu" if j.get("sous_tension") is None else "hors_tension"
        trait([0.9, x_fin], [y, y], etat, 4)
        ax.text(0.8, y, textwrap.fill(j["id"], 18), fontsize=7, ha="right", va="center")
    couplage = schema.get("couplage")
    if couplage and len(barres) >= 2:
        y1, y2 = y_barres[barres[0]["id"]], y_barres[barres[1]["id"]]
        trait([0.9, 0.65, 0.65, 0.9], [y1, y1, y2, y2], couplage["etat"])
        dj(couplage, 0.65, (y1 + y2) / 2)
    for i, t in enumerate(trs):
        x, y = i + 1.35, y_barres[t["jeu_de_barres"]]
        etat = (
            "en_service"
            if t["en_service"] is True
            else "inconnu"
            if t["en_service"] is None
            else "hors_tension"
        )
        trait([x, x], [y, bas - 1.3], etat)
        dj(t["disjoncteur"], x, bas - 0.45)
        couleur = COULEURS[etat]
        for cy in [bas - 1.02, bas - 1.22]:
            ax.add_patch(
                Circle(
                    (x, cy),
                    0.14,
                    edgecolor=couleur,
                    facecolor="white",
                    lw=1.5,
                    zorder=3,
                )
            )
        ax.text(
            x,
            bas - 1.5,
            libelle(f"{t['id']}\n{t['puissance_mva']} MVA", 7),
            fontsize=7,
            ha="center",
            va="top",
        )
    ax.set_xlim(-0.15, x_fin + 0.7)
    ax.set_ylim(bas - 2.0, 5.05)
    ax.axis("off")
    ax.set_title(f"Sous-schéma — {detail['nom']}", loc="left", fontsize=11)
    note = detail.get("hypothese") or ""
    legende = "Carré plein : fermé ; carré vide : ouvert ; gris : hors tension ; pointillé gris : état inconnu."
    fig.text(
        0.08,
        0.015,
        f"{textwrap.fill(note, 110)}\n{legende}" if note else legende,
        fontsize=7,
        va="top",
    )
    return en_image(fig, format_)


def connectivite(detail, format_="svg"):
    """Repli fidèle aux connexions présentes, sans inventer d'intérieur de poste."""
    lignes = detail.get("lignes", [])
    fig = Figure(figsize=(8, max(2.8, len(lignes) * 0.58 + 1.4)))
    ax = fig.subplots()
    milieu = max(1, len(lignes) - 1) / 2
    ax.scatter([0], [milieu], s=100, facecolor="white", edgecolor="#393936", zorder=3)
    ax.text(-0.1, milieu, detail["nom"], ha="right", va="center", fontsize=10)
    for i, l in enumerate(lignes):
        vers = l["arrivee"] if l["depart"] == detail["nom"] else l["depart"]
        etat = l["etat"]
        ax.plot(
            [0, 1],
            [milieu, i],
            color=COULEURS.get(etat, "#8492A1"),
            ls="-" if etat in ("en_service", "degrade") else "--",
        )
        ax.text(1.05, i, f"{l['nom']} → {vers} ({etat})", fontsize=8, va="center")
    if not lignes:
        ax.text(0.15, milieu, "Aucune liaison décrite dans le snapshot", fontsize=8)
    ax.set_xlim(-0.6, 2.8)
    ax.set_ylim(-0.6, max(1, len(lignes) - 1) + 0.6)
    ax.axis("off")
    ax.set_title(
        f"Sous-schéma de connectivité — {detail['nom']}", loc="left", fontsize=10
    )
    fig.text(
        0.08,
        0.015,
        "Connexions du snapshot ; architecture interne non décrite.",
        fontsize=7,
        va="top",
    )
    return en_image(fig, format_)
