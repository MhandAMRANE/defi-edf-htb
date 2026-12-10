# Documentation technique

## Architecture

```mermaid
flowchart LR
    X[Classeur EDF externe ou planning CSV/XLSX] --> I[Ingestion et contrôles]
    D[Jeu de démonstration fictif] --> S[Script demo]
    I --> P[(PostgreSQL et PostGIS)]
    S --> P
    P --> V[Assemblage de la situation]
    C[Configuration JSON] --> V
    V --> M[Modèle de postes et moteur MultiGraph]
    M --> V
    V --> F[API FastAPI]
    F --> R[Espace Réseau React et Leaflet]
    F --> W[Rapports HTML et Word et cartes SVG et PNG]
    F --> A[Contrats historiques et préparation des travaux]
```

`backend/modele.py` construit le graphe de référence. `backend/moteur.py` calcule
la connectivité, les contingences et les reprises. `backend/visualisation.py`
assemble ces résultats avec les états datés, les mesures et les textes.
`backend/situation.py` adapte les contrats historiques à ce même moteur.
`backend/rapport.py` partage les données des tableaux entre HTML et Word, ainsi
que la géométrie des schémas entre SVG et PNG.

`backend/travaux.py` contrôle les imports, conserve leur journal et exploite les
changements de situation pour évaluer un créneau. `backend/stats.py` traite les
statistiques de disponibilité. `commun/` contient connexion et configuration.
`ingestion/` valide le classeur de référence. `scripts/` initialise la base,
charge les données synthétiques et vérifie la configuration.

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
| annotations | Notes des utilisateurs : ouvrage (`L:<ligne>` ou `P:<poste>`, stable entre imports), texte, dégradée, début/fin facultatifs, auteur, date de création |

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
un jeu de barres retire ses liaisons incidentes. Le couplage relie les deux
barres lorsqu'il est disponible. L'ouverture du disjoncteur d'un transformateur
supprime sa contribution à la desserte locale, même si le poste reste traversant
en HTB. Les identifiants configurés sont des alias d'ouvrages du même graphe.
Les schémas générés restent des hypothèses à valider avant tout usage technique.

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
le besoin complémentaire à faire valider. Lorsque des alternatives sont
renseignées, le moteur les classe par déficit résiduel. Chaque alternative est
évaluée séparément. Le modèle ignore la disponibilité simultanée de ressources
communes.

## Configuration sans changement du code

`HTB_CONFIG` choisit un fichier JSON, relu à chaque requête. Défaut :
`config/reseau.json` (aucun équipement fictif ajouté au réseau EDF).
`config/demo.json` contient des sources et équipements expressément fictifs.

```json
{
  "sources": ["Poste01"],
  "mois_ete": [5, 6, 7, 8, 9, 10],
  "equipements": [
    {"id":"TR1","nom":"TR fictif","type":"transformateur","poste":"Poste02"},
    {"id":"DJ1","nom":"DJ fictif","type":"disjoncteur_transformateur","poste":"Poste02","transformateur":"TR1"},
    {"id":"DJL1","nom":"DJ ligne fictif","type":"disjoncteur_ligne","poste":"Poste01","ligne_id":1},
    {"id":"JB1","nom":"Barres fictives","type":"jeu_barres","poste":"Poste02"}
  ],
  "annotations": [{"ligne_id":1,"texte":"Observation fictive","degrade":true,"debut":"2027-01-01T00:00","fin":"2027-02-01T00:00"}]
}
```

Les équipements peuvent recevoir `periodes`, liste de `{debut,fin,etat,motif}`.
Les états sont `en_service`, `travaux`, `panne`, `hors_service` ou `degrade`.
Chaque DJ transformateur référence un transformateur du même poste. Les
barres et les transformateurs explicites sont associés aux positions du modèle
dans l'ordre du fichier. Les disjoncteurs de ligne ciblent la ligne via son ID
interne de `/lignes`. Une association ambiguë ou inconnue est rejetée.
`secours` associe à chaque poste une liste d'alternatives `{id,libelle,hiver,ete}`
avec des capacités saisonnières en MW. Les annotations restent visibles pendant
l'intervalle déclaré. Ces références se valident avec
`python -m scripts.verifier_configuration --config config/demo.json --base`.
Les règles de génération se configurent avec `HTB_PARAMETRES`, dont le défaut
est `config/parametres.json`. Les compléments de postes
acceptent `alias_de` ou `latitude`/`longitude` dans
`config/postes_complements.local.json` (ignoré par Git) ou le fichier indiqué par `HTB_COMPLEMENTS`. Le fichier versionné ne contient aucun identifiant réel. Valider ces correspondances métier avant usage.

Variables : `DATABASE_URL` ou `POSTGRES_*`, `HTB_CONFIG`, `CORS_ORIGINS` (origines
séparées par des virgules), `VITE_API_URL` (à la compilation), `POSTGRES_PORT` et
`API_PORT` pour Compose. Un mot de passe contenant des caractères spéciaux est
supporté par la construction SQLAlchemy de l'URL à partir des variables séparées.

## API utile

| Route | Usage |
| --- | --- |
| GET /reseau | Postes/lignes GeoJSON |
| GET /periode | Couverture historique et future |
| GET /visualisation?instant=... | Nouvelle interface A/B, scénarios `fictifs`, `pertes` et `consignations` |
| GET /causalite?instant=... | Analyse causale : part de chaque ouvrage indisponible (Shapley), cumuls, causes réelles, plus petit décalage de chantiers ; avec `instant_ref` (et `fictifs_ref`…) : pourquoi la situation diffère de la référence |
| GET /causalite/periode?debut=...&fin=... | Responsabilité de chaque ouvrage dans le risque d'une période (parts de Shapley × durée, gain si décalé) |
| GET /grandeurs?instant=... | Grandeurs calculées pour les modes de la carte : transit, courant, charge et pose des lignes ; tension, consommation, production et équipement des postes (mêmes paramètres de simulation) |
| GET /detail/poste et /detail/ligne | Détails, schémas hypothétiques et historiques |
| GET /frise | Segments temporels de disponibilité et risque |
| GET /rapport et /export/carte | Rapports HTML/DOCX et carte SVG/PNG de la nouvelle interface |
| GET /situation?instant=... | État, équipements, contraintes, N-1, secours, chemins, transits |
| POST /simulation | Même résultat avec consignations éphémères |
| GET /comparaison?t1=...&t2=... | Différences de lignes et d'équipements |
| GET /postes/{id}/schema?instant=... | Sous-schéma SVG de référence |
| POST /export/rapport?format=html ou svg | Situation et simulations exportées |
| POST /travaux/apercu et /travaux/importer | CSV/XLSX, aperçu puis import |
| GET /imports, /travaux/conflits | Traçabilité et simultanéité |
| GET/POST /annotations, DELETE /annotations/{id} | Notes des utilisateurs ; `degrade` marque une ligne dégradée (elle reste en service). Cumulées avec les annotations de `HTB_CONFIG` |
| GET /secours | Solutions de secours : ouvrages en travaux à restituer, délai, reprise 20 kV, flux AC, tensions et tenue N-1 des transits ; options `tempete`, `bloques`, `delais`, `equipes`. Voir [SECOURS.md](SECOURS.md) |
| GET /constats | Constats de réunion enregistrés (sans le contenu des fichiers) ; `signature` = ceux d'une situation. Voir [CONSTATS.md](CONSTATS.md) |
| POST /constats | Enregistre un constat (formulaire : instant et simulation, titre, texte, auteur, date de réunion, fichier joint facultatif) |
| GET /constats/{id}/fichier | Télécharge le compte rendu joint |
| PUT /constats/{id} | Modifie un constat (titre, texte, auteur, date de réunion, compte rendu remplacé ou retiré) |
| GET /constats/{id}/export | Le constat en Markdown, à enregistrer |
| DELETE /constats/{id} | Supprime un constat |
| GET /sante | Test de connexion à PostgreSQL |
| GET /docs | Schémas complets et essais interactifs |

Exemple de corps de simulation ou d'export :

```json
{"instant":"2027-01-04T10:00","consignations":[
  {"type":"ligne","id":"2","debut":"2027-01-04T08:00","fin":"2027-01-04T18:00"},
  {"type":"equipement","id":"DJTR03"}
]}
```

Sans dates, la consignation s'applique à toute la navigation de la simulation.
Avec dates, elle s'applique uniquement dans cet intervalle. Les identifiants et
intervalles invalides sont refusés. Les exports reprennent exactement le même
corps. Pour les GET de l'espace Réseau, passer `consignations` comme tableau JSON
encodé dans la query string. Chaque entrée comporte `id` (par exemple
`L:Poste01-Poste02_B`), `debut` et `fin`. Le serveur génère le SVG et le PNG
depuis le même schéma autonome. Les rapports HTML et DOCX incluent les
contraintes, alertes, chemins, secours, équipements et sous-schémas pertinents.
L'impression du HTML permet de générer un PDF.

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


## Interface issue des maquettes

La coque React comporte cinq routes principales sous `/app/` : `/`, `/comparaison`,
`/travaux`, `/rapports` et `/parametres`. Les anciennes routes `/comparer`, `/ligne/:id`,
`/outils/*` et `/importer` restent redirigées avec leurs paramètres utiles.

Les pages sont chargées à la demande. `scenario-url.ts` relit les mêmes scénarios
pour la carte et les rapports ; la navigation transporte leurs paramètres.
`preferences.ts` et `PreferencesProvider` partagent les options cartographiques,
enregistrées localement avec validation et repli si le stockage est indisponible.
Le dossier et la carte réutilisent les composants métier de TRK ; `api.ts` reste
l’unique accès commun aux situations et paramètres. Les imports annulent un aperçu
obsolète et empêchent une seconde soumission pendant l’enregistrement.

Travaux lit `/evenements` et `/travaux/conflits`. Rapports prévisualise le HTML
produit par `/rapport` dans une iframe isolée ; les liens d’export emploient les
mêmes paramètres de scénario, dont les restitutions. Réglages lit `/parametres`
et `/periode`, et n’écrit pas de configuration métier sur le serveur.
