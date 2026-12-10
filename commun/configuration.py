"""Les paramètres de modélisation : un seul fichier JSON, modifiable sans toucher au code.

Par défaut : config/parametres.json. La variable d'environnement HTB_CONFIG en désigne un autre
(ex. config/demo.json pour le jeu de démonstration). Le fichier est relu à chaque appel : une
modification est prise en compte sans redémarrer l'API.
"""

import json
import os
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
PAR_DEFAUT = RACINE / "config" / "parametres.json"
TYPES_N1 = {"ligne", "disjoncteur_transfo", "jeu_de_barres", "disjoncteur_couplage"}


def chemin_parametres() -> Path:
    chemin = Path(os.getenv("HTB_CONFIG") or PAR_DEFAUT)
    return chemin if chemin.is_absolute() else RACINE / chemin


def parametres() -> dict:
    """Lit et vérifie les paramètres. Une valeur invalide est refusée avec un message clair."""
    p = json.loads(chemin_parametres().read_text(encoding="utf-8"))
    sources = p.setdefault("alimentation", {}).setdefault("sources", [])
    if not isinstance(sources, list) or not all(isinstance(s, str) for s in sources):
        raise ValueError("alimentation.sources doit être une liste de noms de postes")
    mois = p.setdefault("saisons", {}).setdefault("mois_hiver", [11, 12, 1, 2, 3])
    if any(m not in range(1, 13) for m in mois):
        raise ValueError("saisons.mois_hiver : mois attendus entre 1 et 12")
    types = p.setdefault("analyse_n1", {}).setdefault("types_ouvrages", ["ligne", "disjoncteur_transfo"])
    if not set(types) <= TYPES_N1:
        raise ValueError(f"analyse_n1.types_ouvrages : types possibles {sorted(TYPES_N1)}")
    p.setdefault("modele_postes", {})
    p.setdefault("postes", {})
    return p
