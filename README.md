# Réseau HTB Corse — défi EDF

Application web pédagogique pour visualiser une situation historique ou future,
consigner plusieurs ouvrages, analyser les contingences N-1 et exporter un rapport.
Les données de démonstration sont fictives. Les résultats ne doivent pas guider
une manœuvre réelle.

## Ce que fait l'application

Une seule vue **Réseau** : carte à une date donnée (historique 2025 ou prévisionnel 2027),
comparaison A/B dans la même page, frise des risques de l'année avec lecture automatique (▶),
fiches des lignes et des postes (schéma interne, secours, consommation, chemins d'alimentation).
Cliquer sur un ouvrage ouvre son détail ; les noms ne sont pas superposés en permanence sur la carte.

- **Simulation** : consigner fictivement ou simuler la perte de n'importe quel ouvrage
  (ligne, disjoncteur, jeu de barres, couplage, transformateur). Rien n'est écrit en base.
- **Annotations** : chaque utilisateur peut ajouter une note sur une ligne ou un poste, limitée
  dans le temps ou non. Une ligne peut être déclarée **dégradée** : elle reste en service
  (et compte dans l'analyse N-1) mais s'affiche en sarcelle tiret-point ; une bulle 💬 signale
  toute annotation. Les annotations apparaissent dans les fiches, les rapports et l'export CSV.
- **Préparer un chantier** (fiche ligne) : disponibilité mensuelle, robustesse du réseau
  avec/sans le chantier, meilleurs créneaux sur 60 jours.
- **Planning des travaux** : import CSV/XLSX vérifié, journal des imports, conflits.
- **Exports** : rapport HTML (imprimable en PDF) ou Word, carte SVG/PNG, état CSV.

Un seul moteur de calcul (`backend/moteur.py`) sert la carte, le planning et les rapports :
ils donnent toujours le même diagnostic. Les schémas internes des postes sont générés
(EDF ne les fournit pas) et présentés comme des hypothèses. Toutes les hypothèses sont dans
**un seul fichier**, `config/parametres.json` (sources, saisons, types d'ouvrages de l'analyse N-1,
règles des schémas) ; `HTB_CONFIG` permet d'en choisir un autre (`config/demo.json` pour la
démonstration). Sans source renseignée, les résultats décrivent la connectivité.

## Installation locale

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
transaction. Pour les données de référence, ne pas définir `HTB_CONFIG` (défaut : `config/parametres.json`).
L’alias privé préexistant a été conservé localement dans
`config/postes_complements.local.json`, exclu de Git. **Sur une autre machine**,
créer ce fichier puis lancer `python -m scripts.init_db` avant l'import ; renseigner ce fichier (ou `HTB_COMPLEMENTS`) pour les identifiants absents du
référentiel. Ces correspondances restent à faire valider.

L'écran **Importer des travaux** accepte CSV/XLSX :

```csv
ligne;debut;fin;motif
Poste01-Poste02_A;2027-01-05 08:00;2027-01-05 18:00;Intervention fictive
```

Les dates de cet import sont en fin exclusive, contrairement aux bornes horaires
inclusives des événements du classeur EDF (converties à l'import).

## Documentation et vérification

- [Les 89 exigences et leur réalisation](docs/EXIGENCES.md)
- [Architecture, données, API et configuration](docs/TECHNIQUE.md)
- [Limites explicites du prototype](docs/LIMITES.md)
- [Démonstration fonctionnelle de cinq minutes](docs/DEMONSTRATION.md)
- [Plan d'implémentation](docs/PLAN.md)
- [Résultats des vérifications](docs/VERIFICATION.md)

```bash
pip install -r requirements-dev.txt
python -m pytest -q
npm --prefix frontend run build
npm --prefix frontend run lint
```

Les tests PostGIS ne s'exécutent que si `TEST_DATABASE_URL` **et** `DATABASE_URL`
désignent la même base de test dédiée. Ils remplacent son contenu par le jeu fictif.
Voir les commandes isolées dans [la documentation technique](docs/TECHNIQUE.md).
