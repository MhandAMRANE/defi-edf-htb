# Réseau HTB Corse — défi EDF

Application web pédagogique pour visualiser une situation historique ou future,
consigner plusieurs ouvrages, analyser les contingences N-1 et exporter un rapport.
Les données de démonstration sont fictives. Les résultats ne doivent pas guider
une manœuvre réelle.

## Reprendre le réseau déjà importé

Lancer le projet Compose de l’installation existante avec son `.env`, puis
appliquer le schéma sans réimporter les données. Pour cette installation locale :

```bash
docker compose -p htb-dev-demo --env-file .env up -d --build
docker compose -p htb-dev-demo --env-file .env exec api python -m scripts.init_db
```

Ouvrir [le réseau de référence](http://localhost:8020/app/). L’en-tête affiche
le jeu actif et le nombre de postes et de lignes. La carte propose OpenStreetMap,
le contour local ou un fond blanc, un agrandissement plein écran et des fiches au clic.
Sous les cartes, le dossier regroupe la synthèse, la fiche d’ouvrage et les simulations.
La fiche de ligne donne accès à l’historique, à la disponibilité et aux outils de chantier.

## Démarrer avec le jeu fictif

Docker avec Compose suffit pour lancer le prototype et PostgreSQL dans un projet
dédié. Depuis la racine :

```bash
docker compose -p htb-demo --env-file .env.demo.example up -d --build
docker compose -p htb-demo --env-file .env.demo.example exec api python -m scripts.demo
docker compose -p htb-demo --env-file .env.demo.example exec api python -m scripts.verifier_configuration --base
```

Ouvrir [Réseau HTB en démonstration](http://localhost:8026/app/). Suivre le
[parcours de cinq minutes](docs/DEMONSTRATION.md) pour afficher l'incident
historique, comparer deux scénarios et générer un rapport Word. Les données
fictives et leurs références sont décrites dans [Données de démonstration](docs/DONNEES_DEMO.md).

## Utiliser l'espace Réseau

L’application regroupe cinq espaces : **Réseau**, **Comparer**,
**Travaux**, **Rapports** et **Réglages**. Elle conserve le moteur et les outils
de TRK : deux situations A/B, frise des risques, simulations datées, détails
d’ouvrages, annotations et plans de secours. Cliquer sur un ouvrage
pour consulter sa popup. La recherche de ligne ouvre aussi son historique, sa
disponibilité et les outils de préparation de travaux. Le lien de la page
conserve les dates, les ouvrages simulés et les intervalles des deux scénarios.

Les rapports HTML et Word reprennent la carte, les contraintes actives et les
sous-schémas des postes concernés. La carte se télécharge en SVG ou en PNG. Le CSV
est un export de référence de la base à la date sélectionnée.

La configuration et les hypothèses du graphe sont éditables par JSON. Le script
`python -m scripts.verifier_configuration --base` vérifie les fichiers et leurs
références contre le jeu importé. Les mêmes calculs alimentent la carte, les fiches,
les rapports et les anciennes routes d'API.

## Mettre à jour une installation existante

Après récupération de `dev`, reconstruire le service et appliquer la migration
idempotente (les données existantes sont conservées) :

```bash
docker compose -p htb-demo --env-file .env.demo.example up -d --build api
docker compose -p htb-demo --env-file .env.demo.example exec api python -m scripts.init_db
```

Pour rouvrir le réseau de référence déjà importé, utiliser le `.env` et le nom du
projet Compose qui hébergeaient la base lors de l’import. Sur l’installation
locale de référence (`htb-dev-demo`, port 8020) :

```bash
docker compose -p htb-dev-demo --env-file .env up -d --build
docker compose -p htb-dev-demo --env-file .env exec api python -m scripts.init_db
```

Ouvrir [le réseau de référence](http://localhost:8020/app/). L’en-tête indique
quel jeu est chargé. Le port 8026 reste celui du projet de démonstration.

Les préférences cartographiques de **Réglages** sont locales au navigateur. Les
hypothèses serveur sont consultables et exportables en JSON ; leur modification
reste réalisée dans les fichiers de configuration. Le PDF utilise l’impression
du rapport HTML ; Word, SVG, PNG et CSV sont des téléchargements directs.

## Installation locale pour le développement

Prérequis : Python 3.12+, Node.js 24+, Docker avec Compose. Depuis la racine :

```bash
cp .env.example .env
# Modifier POSTGRES_PASSWORD dans .env avant le démarrage.
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm --prefix frontend ci
# Adapter POSTGRES_PORT si le port 5432 est occupé.
docker compose up -d postgres
python -m scripts.init_db
python -m scripts.demo
HTB_CONFIG=config/demo.json uvicorn backend.main:app --reload
```

Dans un autre terminal :

```bash
VITE_API_URL=http://localhost:8000 npm --prefix frontend run dev
```

Ouvrir [l'application](http://localhost:5173/app/) et choisir le **4 janvier 2027 à
10 h**. La documentation interactive est sur [FastAPI](http://localhost:8000/docs).
Les commandes refusent de remplacer une base non vide sans l'option explicite
`--remplacer`. Une simulation n'écrit jamais dans la base.

## Un seul serveur / Linux

```bash
# Après configuration du .env :
docker compose up -d --build
# Créer le schéma et charger la démonstration une seule fois :
docker compose exec api python -m scripts.init_db
docker compose exec api python -m scripts.demo
```

Pour la démonstration, définir `HTB_CONFIG=config/demo.json` dans `.env`, puis
`docker compose up -d api`. Ouvrir [l'application](http://localhost:8000/app/).
Les ports sont liés à `127.0.0.1`. Pour une exposition distante, placer un reverse
proxy HTTPS avec contrôle d'accès devant l'API ; voir [l'exploitation](docs/TECHNIQUE.md).

Sans conteneur pour l'API, construire l'interface et servir le tout avec FastAPI :

```bash
VITE_API_URL= npm --prefix frontend run build
HTB_CONFIG=config/demo.json uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

## Importer le classeur de référence

Le classeur EDF et les documents fournis restent en dehors du dépôt.

```bash
python -m ingestion.importer_edf /chemin/reseau_et_contraintes_reference.xlsx --verifier-seulement
python -m ingestion.importer_edf /chemin/reseau_et_contraintes_reference.xlsx
# Si un jeu est déjà chargé, le remplacement doit être explicite :
python -m ingestion.importer_edf /chemin/reseau_et_contraintes_reference.xlsx --remplacer
```

L'import contrôle les huit feuilles avant toute écriture et se fait dans une
transaction. Revenir à `HTB_CONFIG=config/reseau.json` pour les données de référence.
L’alias privé préexistant a été conservé localement dans
`config/postes_complements.local.json`, exclu de Git. Sur une autre machine,
renseigner ce fichier (ou `HTB_COMPLEMENTS`) pour les identifiants absents du
référentiel. Ces correspondances restent à faire valider.

L'écran **Importer des travaux** accepte CSV/XLSX :

```csv
ligne;debut;fin;motif
Poste01-Poste02_A;2027-01-05 08:00;2027-01-05 18:00;Intervention fictive
```

Les dates de cet import sont en fin exclusive, contrairement aux bornes horaires
inclusives des événements du classeur EDF (converties à l'import).

## Enrichir le réseau (météo réelle, caractéristiques créées)

Après l'import du classeur :

```bash
python -m scripts.meteo_corse --telecharger   # météo Météo-France de Corse (≈ 35 Mo dans data/)
python -m scripts.enrichir_reseau             # type de pose, grandeurs électriques, HTA, fragilité climatique
```

Les résultats restent en base et dans `data/` (hors Git). Ce qui est réel et ce qui
est créé : [données enrichies](docs/DONNEES_ENRICHIES.md).

## Documentation et vérification

- [Données de démonstration et sources](docs/DONNEES_DEMO.md)
- [Données enrichies : réelles ou créées](docs/DONNEES_ENRICHIES.md)
- [Solutions de secours : algorithme et physique](docs/SECOURS.md)
- [Constats de réunion : retrouver une situation déjà analysée](docs/CONSTATS.md)
- [Modes d'affichage de la carte : charge, courant, tension, production…](docs/MODES_CARTE.md)
- [Analyse causale : pourquoi une situation est à risque, que changer](docs/CAUSALITE.md)
- [Les 89 exigences et leur réalisation](docs/EXIGENCES.md)
- [Audit de la webapp et comparaison avec les versions précédentes](docs/AUDIT_WEBAPP.md)
- [Architecture, données, API et configuration](docs/TECHNIQUE.md)
- [Limites explicites du prototype](docs/LIMITES.md)
- [Démonstration fonctionnelle de cinq minutes](docs/DEMONSTRATION.md)
- [Plan d'implémentation](docs/PLAN.md)
- [Résultats des vérifications](docs/VERIFICATION.md)

```bash
pip install -r requirements-dev.txt
python -m pytest -q tests demo/test_donnees_demo.py
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run lint
```

Les tests PostGIS ne s'exécutent que si `TEST_DATABASE_URL` **et** `DATABASE_URL`
désignent la même base de test dédiée. Ils remplacent son contenu par le jeu fictif.
Voir les commandes isolées dans [la documentation technique](docs/TECHNIQUE.md).
