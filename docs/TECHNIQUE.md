# Documentation technique

## Architecture

```mermaid
flowchart LR
    X[Classeur EDF externe : 8 feuilles] --> I[Ingestion et contrôles]
    D[Jeu fictif JSON] --> S[Script de démonstration]
    I --> P[(PostgreSQL et PostGIS)]
    S --> P
    U[Annotations saisies par les utilisateurs] --> P
    C[config/parametres.json ou HTB_CONFIG] --> M[Modèle de postes et moteur N-1]
    P --> M
    M --> A[situation.py : situation, fiches, frise]
    M --> T[analyse.py + travaux.py : score du planning]
    A --> F[API FastAPI]
    T --> F
    A --> W[rapport.py : HTML, Word, carte SVG/PNG]
    F --> R[React et Leaflet]
```

Un seul moteur : `backend/modele.py` construit le réseau détaillé (postes, jeux de barres,
disjoncteurs, transformateurs générés), `backend/moteur.py` calcule l'alimentation, le N-1,
les secours et les chemins. `backend/situation.py` assemble la situation d'un instant
(consignations réelles, fictives, pertes simulées, annotations) pour l'écran, les fiches,
la frise et les exports (`backend/rapport.py`). `backend/analyse.py` en tire le score de
robustesse du planning (`backend/travaux.py`). `backend/annotations.py` gère les notes des
utilisateurs ; `backend/stats.py` la disponibilité des lignes. `commun/` contient connexion
et configuration ; `ingestion/` prépare le classeur ; `scripts/` initialise la base et la démonstration.

## Tables et conventions

| Table | Contenu et liaison |
| --- | --- |
| postes | Identifiant interne, code/nom unique, point WGS84 EPSG:4326 |
| lignes | Code/nom, deux postes, tension et tracé rectiligne |
| etats_lignes | Intervalles historiques ou prévisionnels, motif, import |
| couvertures | Plages explicitement couvertes par les feuilles horaires |
| evenements_previsionnels | Événements d'origine, durée et fin convertie |
| transits | Clé ligne/instant, puissance historique en MW |
| contraintes | Ligne, numéro, texte fictif |
| consommations | Clé poste/semaine ISO, puissance Q80 en MW |
| reprises | Plafonds de reprise été et hiver par poste |
| imports | Fichier, date, source, erreurs et compte rendu |
| annotations | Ouvrage (`L:<ligne>` ou `P:<poste>`, stable entre imports), texte, dégradée, début/fin facultatifs, auteur, date de création |

Dates en heure civile **Europe/Paris**, sans décalage UTC dans l'API. Les dates
avec suffixe UTC sont refusées sur les endpoints de situation. Les intervalles
stockés et les simulations suivent `[début, fin[`. Le classeur EDF compte l'heure
de fin dans `duration_h` ; l'import ajoute une heure pour obtenir la borne exclusive.
Les séries horaires doivent être continues, sans doublons, avec des valeurs 0/1
pour les disponibilités. Aucune disponibilité n'est déduite hors couverture.
Les transits d'une sélection à 10 h 30 sont ceux de la mesure de 10 h ; aucune
mesure proche d'une autre date n'est substituée. Une absence reste `null`.
La semaine 53 sans consommation n'est pas remplacée par une autre semaine.

L'import relie chaque feuille par les identifiants. Il conserve les noms des circuits
`_A` et `_B`. Les événements doivent décrire exactement les zéros prévisionnels et
leurs durées doivent correspondre. Un planning CSV/XLSX étend la couverture entre ses premières et dernières bornes ; les lignes non citées y sont supposées disponibles, hypothèse signalée dans la situation et le rapport. Les données sont remplacées dans une seule
transaction après validation ; un échec annule l'opération. La confirmation
`--remplacer` protège une base déjà remplie.

## Calcul topologique et simulation

Le réseau est un `networkx.MultiGraph` : chaque circuit est une arête distincte.
Les lignes consignées sont retirées. Un disjoncteur de ligne retire sa ligne ;
un jeu de barres retire les liaisons incidentes au poste. Un disjoncteur de
transformateur rend son transformateur indisponible. Sans transformateur
configuré disponible, la desserte locale est déclarée perdue même si le poste
reste traversant en HTB. Ce modèle à un jeu de barres logique par poste doit être
remplacé par un modèle interne détaillé avant toute utilisation technique.

Le moteur recherche un chemin vers une des sources configurées, puis retire
chaque ouvrage encore disponible, un à un. Une contingence signale les postes
**supplémentaires** perdus. Les postes déjà isolés sont rapportés séparément. Les
postes structurellement en antenne restent visibles. Sans sources, une ancre stable
du composant principal du réseau complet sert à décrire la connectivité ; l'API
retourne `conclusion=connectivite`, avec avertissement. Elle ne prétend pas prouver
l'alimentation. Hors couverture, `conclusion=indeterminee` et aucun risque précis
n'est affirmé. Le score de l'ancienne interface est un indicateur pédagogique :
100 sans vulnérabilité, 75 avec vulnérabilité, 0 avec isolement ou données inconnues.
Il ne mesure pas une probabilité.

Le bilan de secours prend la consommation de la semaine ISO et la limite de la
saison configurée. `déficit=max(0,consommation-capacité)`. Il distingue suffisant,
partiel, insuffisant et inconnu. Les scénarios indiquent la reprise théorique et
le besoin complémentaire à faire valider ; ils ne constituent pas une procédure
de manœuvre et ne modélisent pas les ressources partagées entre postes.

## Configuration sans changement du code

Un seul fichier JSON, relu à chaque requête : `config/parametres.json` par défaut, ou celui
désigné par `HTB_CONFIG` (`config/demo.json` pour le jeu fictif). Chaque bloc porte une note
explicative. Valeurs invalides refusées avec un message clair.

```json
{
  "alimentation": {"sources": ["Poste01"]},
  "analyse_n1": {"types_ouvrages": ["ligne", "disjoncteur_transfo"]},
  "saisons": {"mois_hiver": [11, 12, 1, 2, 3, 4]},
  "modele_postes": {"nb_lignes_pour_double_jeu_de_barres": 3, "transformateurs_par_poste": 2,
                    "puissances_transformateurs_mva": [20, 36, 40]},
  "postes": {"Poste10": {"jeux_de_barres": 1, "transformateurs": 3}}
}
```

Les annotations ne sont plus dans la configuration : elles sont saisies dans l'interface
(ou par `POST /annotations`) et conservées en base. Les compléments de postes acceptent
`alias_de` ou `latitude`/`longitude` dans `config/postes_complements.local.json` (ignoré par
Git) ou le fichier indiqué par `HTB_COMPLEMENTS`. Le fichier versionné ne contient aucun
identifiant réel. Valider ces correspondances métier avant usage.

Variables : `DATABASE_URL` ou `POSTGRES_*`, `HTB_CONFIG`, `CORS_ORIGINS` (origines
séparées par des virgules), `VITE_API_URL` (à la compilation), `POSTGRES_PORT` et
`API_PORT` pour Compose. Un mot de passe contenant des caractères spéciaux est
supporté par la construction SQLAlchemy de l'URL à partir des variables séparées.

## API utile

| Route | Usage |
| --- | --- |
| GET /situation?instant=...&fictifs=...&pertes=... | État complet d'un scénario : lignes, postes, indisponibles, annotations, N-1, secours, indicateurs, message |
| GET /detail/poste et /detail/ligne | Fiches : schéma interne, chemins, menaces, transit, consignations, annotations |
| GET /frise?debut=...&fin=... | Niveau de risque par segment (barre du temps) |
| GET /ouvrages, /parametres, /periode | Ouvrages consignables, hypothèses en vigueur, couverture des données |
| GET/POST /annotations, DELETE /annotations/{id} | Notes des utilisateurs ; `degrade` marque une ligne dégradée |
| GET /lignes/{id}/disponibilite | Disponibilité totale et mensuelle |
| POST /travaux/apercu et /travaux/importer | CSV/XLSX, aperçu puis import |
| GET /imports, /travaux/conflits | Traçabilité et simultanéité |
| POST /travaux/simuler, GET /travaux/meilleures-dates | Robustesse avec/sans chantier, créneaux les plus sûrs |
| GET /rapport?format=html ou docx | Rapport complet (carte, alertes, contraintes, annotations) |
| GET /export/carte?format=svg ou png, /export/etat | Carte de la situation, état des lignes en CSV |
| GET /reseau | Postes et lignes en GeoJSON |
| GET /sante, /docs | Connexion PostgreSQL ; documentation interactive |

`fictifs` et `pertes` sont des listes d'identifiants d'ouvrages séparés par des virgules,
par exemple `L:Poste01-Poste02_B,JDB:Poste03:1`. Un identifiant inconnu est refusé (400).
Les exports reprennent exactement le même scénario que l'écran.

## Exploitation et vérification

Les conteneurs API et base sont distincts. L'API s'exécute sans privilèges root.
La base et l'API sont liées à localhost par défaut ; `.env` et les données
externes sont exclus de Git et du contexte Docker. Les requêtes utilisent des
paramètres SQL ; les textes dans les exports sont échappés. L'import HTTP est
limité à 20 Mo. L'application n'a pas d'authentification ; utiliser un reverse
proxy avec authentification, TLS, sauvegardes et accès restreint pour un serveur.

Exécuter les tests d'intégration sur une base **jetable** :

```bash
docker run --name htb-test -d -e POSTGRES_USER=htb -e POSTGRES_PASSWORD=htb_local_demo -e POSTGRES_DB=htb_test -p 127.0.0.1:55439:5432 postgis/postgis:16-3.4
# Attendre que pg_isready -U htb -d htb_test réussisse dans le conteneur.
export TEST_DATABASE_URL=postgresql+psycopg2://htb:htb_local_demo@localhost:55439/htb_test
DATABASE_URL="$TEST_DATABASE_URL" python -m pytest -q
docker rm -f htb-test
```

Ces tests chargent le jeu fictif dans cette base. Sans `TEST_DATABASE_URL`, les
tests unitaires sont exécutés et les tests PostGIS sont explicitement ignorés.
Le build TypeScript et le lint sont les autres contrôles attendus.
