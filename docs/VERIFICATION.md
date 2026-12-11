# Tests et vérifications

## Installer les outils sur l’hôte

Python 3.12+ et Node.js 24+ sont nécessaires pour ces commandes.
Docker est nécessaire pour les tests PostgreSQL.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
npm --prefix frontend ci
```

## Vérifier sans base

```bash
python3 scripts/verifier_livraison.py
python -m scripts.demo --verifier-seulement
python -m scripts.verifier_configuration --config config/demo.json
python -m pytest -q tests demo/test_donnees_demo.py
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

Sans `TEST_DATABASE_URL`, les tests d’intégration PostgreSQL sont ignorés.
Ce résultat suffit pour les tests sans base, pas pour valider l’import.

## Vérifier avec une base neuve

```bash
python scripts/tester_postgres.py
```

Ce script crée un conteneur PostGIS avec un nom unique et un port libre sur
localhost. Il fixe `DATABASE_URL` et `TEST_DATABASE_URL` vers cette base,
attend que la base réponde sur TCP, lance la suite, puis supprime le conteneur. Il ne réutilise ni la connexion
ni le volume de l’application. Les dépendances Python doivent être installées.

Pour lancer une partie précise :

```bash
python scripts/tester_postgres.py -q tests/test_api.py tests/test_travaux_audit.py
```

On peut aussi fournir une base de test existante avec les deux variables.
Elles doivent désigner la même base. Les tests y remplacent les données par le
jeu de démonstration ; ne jamais utiliser une base à conserver.

## Ce qui est vérifié

| Partie | Vérifications |
| --- | --- |
| Jeu de démonstration | Identifiants, dates, volumes et résultats chiffrés de la démo. |
| Imports | Fichiers invalides, dates, références, doublons, remplacement et transactions. |
| Modèle | Circuits parallèles, équipements, alimentation et perte supplémentaire. |
| Situations | Date choisie, couverture, simulations, mesures manquantes et secours. |
| Travaux | Plages non évaluées, pannes conservées et contrôle de semaine. |
| Exports | Rubriques, contraintes, schémas, HTML/Word et manifeste PowerPoint. |
| Navigateur | Scénarios A/B, dates, lecture temporelle, configuration N−k et paramètres d’export. |
| Configuration locale | Fichier privé créé sans écrasement, droits et validation des ports. |

## Contrôle manuel de la remise

Suivre [Démonstration](DEMONSTRATION.md) sur une installation neuve.
Vérifier aussi :

- une date hors couverture ;
- le retour depuis un événement de Travaux ;
- l’aperçu d’un planning avec une erreur, sans l’importer ;
- les fichiers SVG, PNG et Word téléchargés ;
- l’ouverture d’un PowerPoint et la lisibilité de ses figures ;
- les liens de documentation depuis le README.

Les tests ne prouvent pas la validité métier des hypothèses électriques.
Les limites restent dans [LIMITES.md](LIMITES.md).

## Résultats de la livraison du 11 décembre 2026

| Contrôle exécuté | Résultat |
| --- | --- |
| `python scripts/tester_postgres.py` | 265 tests réussis, avec PostgreSQL/PostGIS et le jeu de démonstration ; aucun test ignoré. |
| `npm --prefix frontend test` | 120 tests réussis. |
| `npm --prefix frontend run lint` | Aucune erreur. |
| `npm --prefix frontend run build` | Compilation TypeScript et Vite réussie. |
| `python3 scripts/verifier_livraison.py` | Liens locaux présents ; aucun fichier interdit trouvé par les règles du script. |
| Construction et démarrage Docker sur un volume neuf | Base créée, jeu de démonstration chargé et configuration validée : 5 postes, 6 lignes, 43 ouvrages du modèle. |
| Scénario de démonstration par API | N−1, N−2 et quatre postes coupés, retour N, déficit de 5 MW, transit historique de 13 MW, date hors couverture et exports vérifiés. |

Ces résultats concernent la copie de livraison. Relancer les commandes après
une modification du code ou des dépendances.

L’[audit final](AUDIT_FINAL.md) ajoute les parcours navigateur, les imports CSV/XLSX
et la relecture visuelle des exports à ces contrôles automatiques.

Après ajout de la météo : grille de températures, heures, cache, valeurs absentes,
interpolation, palette et préférence locale sont aussi testés. Voir [Météo](METEO.md).
