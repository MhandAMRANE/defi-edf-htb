"""Configuration JSON rechargeable sans modification du code."""

import json
import os
from datetime import datetime
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
TYPES = {
    "transformateur",
    "disjoncteur_transformateur",
    "disjoncteur_ligne",
    "jeu_barres",
}
ETATS = {"en_service", "travaux", "panne", "hors_service", "degrade"}


def lire_json(defaut: Path, variable: str) -> dict:
    chemin = Path(os.getenv(variable, str(defaut)))
    valeur = json.loads(chemin.read_text(encoding="utf-8"))
    if not isinstance(valeur, dict):
        raise ValueError(f"{chemin} doit contenir un objet JSON")
    return valeur


def configuration():
    cfg = lire_json(RACINE / "config/reseau.json", "HTB_CONFIG")
    cfg.setdefault("equipements", [])
    cfg.setdefault("sources", [])
    cfg.setdefault("annotations", [])
    cfg.setdefault("mois_ete", [5, 6, 7, 8, 9, 10])
    cfg.setdefault("secours", {})
    for poste, options in cfg["secours"].items():
        ids_secours = set()
        for option in options:
            capacites = [option.get(saison) for saison in ("hiver", "ete")]
            if (
                not option.get("id")
                or not option.get("libelle")
                or option["id"] in ids_secours
                or any(
                    not isinstance(v, (int, float)) or not 0 <= v < float("inf")
                    for v in capacites
                )
            ):
                raise ValueError(
                    f"Option de secours invalide ou dupliquée pour {poste}"
                )
            ids_secours.add(option["id"])
    ids = [str(e["id"]) for e in cfg["equipements"]]
    if len(ids) != len(set(ids)):
        raise ValueError("Identifiants d'équipement dupliqués")
    if any(e["type"] not in TYPES for e in cfg["equipements"]):
        raise ValueError("Type d'équipement inconnu")
    if any(m not in range(1, 13) for m in cfg["mois_ete"]):
        raise ValueError("Mois de saison invalide")
    for e in cfg["equipements"]:
        for periode in e.get("periodes", []):
            verifier_periode(periode)
            if periode.get("etat") not in ETATS:
                raise ValueError(f"État inconnu pour {e['id']}")
        if e["type"] == "disjoncteur_transformateur" and not any(
            t["id"] == e.get("transformateur")
            and t["type"] == "transformateur"
            and t["poste"] == e["poste"]
            for t in cfg["equipements"]
        ):
            raise ValueError(f"Transformateur inconnu pour {e['id']}")
    for annotation in cfg["annotations"]:
        verifier_periode(annotation)
    return cfg


def verifier_periode(periode):
    debut, fin = [
        datetime.fromisoformat(periode[cle]) if periode.get(cle) else None
        for cle in ("debut", "fin")
    ]
    if any(t and t.tzinfo for t in (debut, fin)):
        raise ValueError(
            "Les périodes de la configuration utilisent l'heure civile sans décalage UTC"
        )
    if debut and fin and fin <= debut:
        raise ValueError(
            "La fin d'une période de configuration doit être postérieure au début"
        )
