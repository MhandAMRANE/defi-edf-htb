# Réseau HTB Corse — défi EDF

Application web pédagogique pour visualiser une situation historique ou future,
consigner plusieurs ouvrages, analyser les contingences N-1 et exporter un rapport.
Les données de démonstration sont fictives. Les résultats ne doivent pas guider
une manœuvre réelle.

## Démarrer ou mettre à jour la webapp

Depuis la racine du dépôt, Docker Compose utilise le projet `htb-dev-demo` et
le fichier `.env` de l’installation. À la première installation, créer ce
fichier avec `cp -n .env.example .env` et choisir un mot de passe PostgreSQL.

```bash
docker compose up -d --build
docker compose exec api python -m scripts.init_db
```

Ouvrir [la webapp locale](http://localhost:8020/app/). La base de référence
déjà importée contient 36 postes et 48 lignes. Sur une installation vierge,
suivre la section [Importer le classeur de référence](#importer-le-classeur-de-référence).
L’en-tête indique le jeu actif et ses effectifs. Les schémas des postes
s’ouvrent directement dans la carte de Corse. Le dossier sous la carte
regroupe synthèse, historique et simulations.

Les fichiers fictifs de `demo/` servent aux tests reproductibles. Ils peuvent
être [vérifiés hors base](docs/DONNEES_DEMO.md).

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

Les préférences cartographiques de **Réglages** sont locales au navigateur.
Les hypothèses serveur se consultent et s’exportent en JSON. Le PDF utilise
l’impression du rapport HTML. Word, SVG, PNG et CSV se téléchargent directement.

## Développement et hébergement Linux

La même commande Docker Compose sert React et FastAPI, en local comme sur
Linux. La [documentation interactive de l’API](http://localhost:8020/docs)
utilise le même port que la webapp. Les ports sont liés à `127.0.0.1`.
Pour une exposition distante, placer un reverse proxy HTTPS avec contrôle
d’accès devant l’API. Voir le [guide d’exploitation](docs/TECHNIQUE.md).

Pour exécuter les scripts et les tests depuis la machine hôte, installer
Python 3.12+ et Node.js 24+, puis exécuter les commandes suivantes.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
npm --prefix frontend ci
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
