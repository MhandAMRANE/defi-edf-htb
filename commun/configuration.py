"""Configuration JSON rechargeable sans modification du code."""

import json
import os
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
TYPES = {
    "transformateur",
    "disjoncteur_transformateur",
    "disjoncteur_ligne",
    "jeu_barres",
}


def configuration():
    chemin = Path(os.getenv("HTB_CONFIG", str(RACINE / "config/reseau.json")))
    cfg = json.loads(chemin.read_text(encoding="utf-8"))
    cfg.setdefault("equipements", [])
    cfg.setdefault("sources", [])
    cfg.setdefault("annotations", [])
    cfg.setdefault("mois_ete", [5, 6, 7, 8, 9, 10])
    ids = [str(e["id"]) for e in cfg["equipements"]]
    if len(ids) != len(set(ids)):
        raise ValueError("Identifiants d'équipement dupliqués")
    if any(e["type"] not in TYPES for e in cfg["equipements"]):
        raise ValueError("Type d'équipement inconnu")
    if any(m not in range(1, 13) for m in cfg["mois_ete"]):
        raise ValueError("Mois de saison invalide")
    for e in cfg["equipements"]:
        if e["type"] == "disjoncteur_transformateur" and not any(
            t["id"] == e.get("transformateur")
            and t["type"] == "transformateur"
            and t["poste"] == e["poste"]
            for t in cfg["equipements"]
        ):
            raise ValueError(f"Transformateur inconnu pour {e['id']}")
    return cfg
