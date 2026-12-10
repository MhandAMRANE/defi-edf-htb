"""Exports autonomes : SVG et rapport HTML imprimable en PDF, sans ressource externe."""

from html import escape
from math import hypot

COULEURS = {
    "en_service": "#16836a",
    "travaux": "#cb7c12",
    "panne": "#c43c40",
    "hors_service": "#777",
    "inconnu": "#9aa3b0",
    "degrade": "#8d49a1",
}


def schema(s, poste=None):
    postes = {p["id"]: p for p in s["postes"]}
    lignes = s["lignes"]
    if poste:
        pid = next(p["id"] for p in postes.values() if p["nom"] == poste)
        lignes = [
            l for l in lignes if pid in (l["poste_depart_id"], l["poste_arrivee_id"])
        ]
        garder = {pid} | {
            l[k] for l in lignes for k in ("poste_depart_id", "poste_arrivee_id")
        }
        postes = {i: p for i, p in postes.items() if i in garder}
    if not postes:
        return '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="780"><text x="20" y="40">Réseau vide</text></svg>'
    xs = [p["longitude"] for p in postes.values()]
    ys = [p["latitude"] for p in postes.values()]
    # Projection locale équirectangulaire, cadrage à rapport d'aspect conservé.
    echelle = min(
        920 / max((max(xs) - min(xs)) * 0.74, 0.02), 590 / max(max(ys) - min(ys), 0.02)
    )
    largeur = (max(xs) - min(xs)) * 0.74 * echelle
    hauteur = (max(ys) - min(ys)) * echelle
    origine_x = (1100 - largeur) / 2
    origine_y = 90 + (590 - hauteur) / 2 + hauteur
    coords = {
        i: (
            origine_x + (p["longitude"] - min(xs)) * 0.74 * echelle,
            origine_y - (p["latitude"] - min(ys)) * echelle,
        )
        for i, p in postes.items()
    }
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="780" viewBox="0 0 1100 780" role="img" aria-label="Schéma du réseau HTB">',
        '<rect width="1100" height="780" fill="#f7fafb"/>',
        f'<text x="30" y="32" font-family="sans-serif" font-size="20">Réseau HTB — {escape(str(s["instant"]))}</text>',
        '<text x="30" y="56" font-family="sans-serif" font-size="12">Schéma de connectivité — tracés simplifiés — prototype pédagogique</text>',
    ]
    for l in lignes:
        x, y = coords[l["poste_depart_id"]]
        a, b = coords[l["poste_arrivee_id"]]
        sens = 1 if l["nom"].endswith("_A") else -1 if l["nom"].endswith("_B") else 0
        longueur = hypot(a - x, b - y) or 1
        dx, dy = -(b - y) / longueur * 5 * sens, (a - x) / longueur * 5 * sens
        couleur = COULEURS.get(l["etat"], "#777")
        out.append(
            f'<path d="M{x + dx:.1f},{y + dy:.1f} L{a + dx:.1f},{b + dy:.1f}" stroke="{couleur}" stroke-width="3" fill="none"'
            + (
                ' stroke-dasharray="7 5"'
                if l["etat"] == "travaux" or not l.get("connectee", True)
                else ""
            )
            + f"><title>{escape(l['nom'])}</title></path>"
        )
        transit = "" if l.get("transit_mw") is None else f" · {l['transit_mw']:g} MW"
        out.append(
            f'<text x="{(x + a) / 2 + dx:.1f}" y="{(y + b) / 2 + dy - 5 + sens * 12:.1f}" font-family="sans-serif" font-size="9" fill="#334155">{escape(l["nom"] + transit)}</text>'
        )
    for i, p in postes.items():
        x, y = coords[i]
        color = (
            "#c43c40"
            if p["nom"] in s["analyse"]["postes_isoles"]
            else "#cb7c12"
            if p["nom"] in s["analyse"]["postes_a_risque"]
            else "#163853"
        )
        out.extend(
            [
                f'<circle cx="{x:.1f}" cy="{y:.1f}" r="7" fill="{color}" stroke="white" stroke-width="2"/>',
                f'<text x="{x + 10:.1f}" y="{y - 8:.1f}" font-family="sans-serif" font-size="12">{escape(p["nom"])}</text>',
            ]
        )
    out.append(
        '<text x="30" y="750" font-family="sans-serif" font-size="12">Vert : disponible · Orange pointillé : consigné/déconnecté · Rouge : panne/isolé · Violet : dégradé · Gris : inconnu</text></svg>'
    )
    return "".join(out)


def rapport(s):
    def h(v):
        return escape(str(v)) if v is not None else "Non disponible"

    def tableau(entetes, lignes):
        return (
            "<table><thead><tr>"
            + "".join("<th>" + h(e) + "</th>" for e in entetes)
            + "</tr></thead><tbody>"
            + "".join(
                "<tr>" + "".join("<td>" + h(c) + "</td>" for c in r) + "</tr>"
                for r in lignes
            )
            + "</tbody></table>"
        )

    titre = "Simulation de consignation" if s["simulation"] else "Situation du réseau"
    out = [
        '<!doctype html><html lang="fr"><meta charset="utf-8"><title>Rapport HTB</title><style>body{font:14px system-ui;max-width:1100px;margin:32px auto;color:#18324b;padding:16px}svg{width:100%;height:auto}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #ccd5dc;text-align:left;padding:7px}h2{margin-top:30px}li{margin:8px 0}@media print{body{margin:0}.sous-schema{break-inside:avoid}button{display:none}}</style>',
        f"<h1>{titre}</h1><p>Instant : {h(s['instant'])} — semaine ISO {s['semaine']} — saison {h(s['saison'])}</p>",
        "<p>Prototype pédagogique. Données anonymisées ou fictives selon la base chargée. Ne pas utiliser pour des manœuvres réelles.</p>",
        schema(s),
        "<h2>Qualité et limites des données</h2><ul>"
        + "".join("<li>" + h(x) + "</li>" for x in s["avertissements"] + s["limites"])
        + "</ul>",
        "<h2>Consignations simulées</h2>",
        tableau(
            ["Type", "Ouvrage", "Début", "Fin", "Motif"],
            [
                [c["type"], c["id"], c.get("debut"), c.get("fin"), c.get("motif")]
                for c in s["consignations"]
            ],
        ),
        "<h2>État du réseau et transits horaires</h2>",
        tableau(
            ["Ligne", "État", "Connectée", "Source", "Transit (MW)", "Motif"],
            [
                [
                    l["nom"],
                    l["etat"],
                    l["connectee"],
                    l.get("source"),
                    l.get("transit_mw"),
                    l.get("motif"),
                ]
                for l in s["lignes"]
            ],
        ),
        "<h2>Équipements configurés</h2>",
        tableau(
            ["Ouvrage", "Type", "Poste", "État"],
            [[e["nom"], e["type"], e["poste"], e["etat"]] for e in s["equipements"]],
        ),
        "<h2>Contraintes actives et annotations</h2><ul>",
    ]
    for l in s["lignes"]:
        for c in l["contraintes_actives"] + (
            [l["annotation"]] if l.get("annotation") else []
        ):
            out.append("<li><strong>" + h(l["nom"]) + "</strong> : " + h(c) + "</li>")
    out.extend(
        [
            "</ul><h2>Alertes et contingences N-1</h2><p>"
            + h(s["analyse"]["message"])
            + "</p><ul>",
            *[
                "<li>" + h(c["description"]) + "</li>"
                for c in s["analyse"]["contingences"]
            ],
            "</ul>",
            "<h2>Chemins restants</h2>",
            tableau(
                ["Poste", "Desservi", "Chemin", "Circuits"],
                [
                    [
                        p["poste"],
                        p["alimente"],
                        " → ".join(p["postes"]),
                        ", ".join(map(str, p["lignes"])),
                    ]
                    for p in s["chemins"]
                ],
            ),
            "<h2>Consommation et secours</h2>",
            tableau(
                [
                    "Poste",
                    "Consommation MW",
                    "Reprise MW",
                    "Déficit MW",
                    "Statut",
                    "Scénario à valider",
                ],
                [
                    [
                        r["poste"],
                        r["consommation_mw"],
                        r["capacite_mw"],
                        r["deficit_mw"],
                        r["statut"],
                        r["scenario"],
                    ]
                    for r in s["secours"]
                ],
            ),
        ]
    )
    concernes = set(s["analyse"]["postes_isoles"] + s["analyse"]["postes_a_risque"])
    for l in s["lignes"]:
        if l["contraintes_actives"]:
            concernes.update(
                p["nom"]
                for p in s["postes"]
                if p["id"] in (l["poste_depart_id"], l["poste_arrivee_id"])
            )
    out.append("<h2>Sous-schémas des postes concernés</h2>")
    for p in sorted(concernes):
        out.append(
            '<section class="sous-schema"><h3>'
            + h(p)
            + "</h3>"
            + schema(s, p)
            + "</section>"
        )
    out.append("</html>")
    return "".join(out)
