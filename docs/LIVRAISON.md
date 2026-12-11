# Rendus attendus

Cette liste suit les demandes de la page « Rendus attendus » de l’énoncé.
Les numéros servent à la vérification du dépôt ; ils ne changent pas le périmètre du sujet.

| Demande | Livrable et vérification |
| --- | --- |
| Web app pour PC, utilisable en local ou sur Linux | React servi par FastAPI, avec PostgreSQL/PostGIS. [Installation](INSTALLATION.md), `Dockerfile` et `docker-compose.yml`. |
| Sorties graphiques et document Word | SVG, PNG et Word avec carte datée, contraintes et sous-schémas. [Utilisation](UTILISATION.md). HTML/PDF, CSV et PowerPoint sont aussi disponibles. |
| Paramétrage personnalisable sans changement du code | JSON dans `config/`, variables d’environnement et script de contrôle. [Configuration](CONFIGURATION.md). |
| Code sur Git, documentation technique et données anonymisées | [Architecture](ARCHITECTURE.md), [Technique](TECHNIQUE.md), [API](API.md). Classeurs et fichiers locaux exclus. |
| Scripts de paramétrage, création de base et import, jeu de démonstration | `scripts/configurer.py`, `scripts/init_db.py`, `scripts/verifier_configuration.py`, `ingestion/importer_edf.py`, `scripts/demo.py`, `demo/reseau.json` et `demo/travaux_fictifs.csv`. |
| Démonstration de 5 minutes, README, architecture et limites | [Démonstration](DEMONSTRATION.md), [README](../README.md), [Architecture](ARCHITECTURE.md), [Limites](LIMITES.md). |

## Contrôles avant remise

```bash
python3 scripts/verifier_livraison.py
python -m scripts.demo --verifier-seulement
python -m scripts.verifier_configuration --config config/demo.json
python -m pytest -q tests demo/test_donnees_demo.py
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

Les tests PostGIS demandent une base dédiée. [Vérification](VERIFICATION.md) donne
les commandes. Une exécution avec des tests ignorés doit le signaler ; elle ne vaut
pas une validation de l’import en base.

## Publication dev puis main

Publier d’abord le commit testé sur `dev`. Vérifier le résultat, puis publier
le même commit sur `main` si l’historique permet une avance simple. En cas de
modification distante entre-temps, récupérer et vérifier les changements avant de
reprendre. Ne pas utiliser de push forcé.

Le dépôt contient le code et la documentation. Les bases locales, les mots de passe,
les classeurs externes et les exports utilisateurs ne font pas partie de la remise.
