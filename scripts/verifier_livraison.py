"""Contrôle les liens Markdown et les fichiers candidats à une publication Git."""

from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote

RACINE = Path(__file__).resolve().parent.parent


def fichiers_publication(racine):
    reponse = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=racine, capture_output=True)
    if reponse.returncode:
        raise ValueError("Exécuter ce contrôle dans une copie Git du projet")
    return sorted(set(p for p in reponse.stdout.decode().split("\0") if p and (racine / p).is_file()))


def verifier(racine):
    erreurs = []
    fichiers = fichiers_publication(racine)
    for nom in fichiers:
        p = Path(nom)
        if (p.name == '.env' or p.name.startswith('.env.')) and p.name != '.env.example':
            erreurs.append(f"Configuration privée : {nom}")
        if p.name.endswith('.local.json') or p.parts[0] in {'outputs', 'sauvegardes', '.venv', 'node_modules'} or ('node_modules' in p.parts):
            erreurs.append(f"Fichier local : {nom}")
        if p.parts[0] == 'data' and p.name != '.gitkeep':
            erreurs.append(f"Donnée externe : {nom}")
        if p.suffix.lower() in {'.xlsx', '.xls', '.docx', '.pptx', '.pdf', '.dump', '.backup'}:
            erreurs.append(f"Document ou export à garder hors Git : {nom}")
        if p.suffix.lower() == '.csv' and p.parts[0] != 'demo':
            erreurs.append(f"CSV hors jeu de démonstration à examiner : {nom}")
        if p.suffix.lower() == '.sql' and p.parts[0] != 'docker':
            erreurs.append(f"Fichier SQL hors schéma prévu : {nom}")
        chemin = racine / p
        if chemin.stat().st_size > 5 * 1024 * 1024:
            erreurs.append(f"Fichier de plus de 5 Mo à examiner : {nom}")
        try:
            contenu = chemin.read_text(encoding='utf-8')
        except (UnicodeDecodeError, OSError):
            continue
        if re.search(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', contenu):
            erreurs.append(f"Clé privée : {nom}")
        if re.search(r'\bgh[pousr]_[A-Za-z0-9]{30,}\b', contenu):
            erreurs.append(f"Jeton GitHub possible : {nom}")
        if p.suffix.lower() != '.md':
            continue
        for cible in re.findall(r'\[[^\]]*\]\(([^)]+)\)', contenu):
            cible = cible.strip().strip('<>')
            if re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', cible) or cible.startswith(('#', '/')):
                continue
            fichier = unquote(cible.split('#', 1)[0].split('?', 1)[0])
            if fichier and not (chemin.parent / fichier).exists():
                erreurs.append(f"Lien local absent : {nom} → {fichier}")
    for requis in ['README.md', 'docs/README.md', 'docs/INSTALLATION.md', 'docs/ARCHITECTURE.md', 'docs/CONFIGURATION.md', 'docs/DONNEES.md', 'docs/UTILISATION.md', 'docs/DEMONSTRATION.md', 'docs/LIMITES.md', 'docs/LIVRAISON.md', 'demo/reseau.json', 'demo/travaux_fictifs.csv']:
        if not (racine / requis).is_file():
            erreurs.append(f"Livrable absent : {requis}")
    return erreurs, len(fichiers)


def main():
    try:
        erreurs, nombre = verifier(RACINE)
    except ValueError as erreur:
        print(erreur, file=sys.stderr)
        return 1
    if erreurs:
        print('\n'.join(erreurs), file=sys.stderr)
        return 1
    print(f"Livraison vérifiée : {nombre} fichiers, liens locaux présents, aucun fichier privé détecté par les règles du script.")
    print("Relire aussi les textes libres et les données : ce contrôle ne garantit pas leur anonymisation.")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
