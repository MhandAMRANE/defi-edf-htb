# Architecture et structure du code

## Les composants

```mermaid
flowchart LR
    U[Utilisateur sur PC] --> B[Navigateur : React et Leaflet]
    B -->|HTTP et JSON| A[API FastAPI]
    A --> V[Construction de la situation]
    V --> M[Modèle du réseau et calculs]
    V --> P[(PostgreSQL et PostGIS)]
    C[Fichiers JSON] --> M
    X[Classeur externe ou planning] --> I[Contrôle et import]
    D[Jeu de démonstration] --> I
    I --> P
    A --> R[Rapports et images]
    R --> E[HTML, Word, SVG et PNG]
    A --> J[Manifeste de présentation]
    J --> B
    B --> W[PowerPoint]
```

L’API et la base tournent dans deux conteneurs. Les fichiers React sont compilés
pendant la construction de l’image, puis servis par FastAPI sous `/app/`.
Le navigateur utilise le même serveur pour la page et les données.

## Une requête de situation

1. Le navigateur envoie une date et les simulations du scénario A ou B.
2. Le serveur lit la couverture, les états enregistrés et les paramètres JSON.
3. Le modèle relie les postes, les lignes et les équipements internes.
4. Le moteur retire les ouvrages indisponibles et calcule les postes alimentés.
5. Il teste la perte d’un ouvrage supplémentaire et calcule les bilans de secours.
6. L’API renvoie un même état aux cartes, fiches et exports.

Une simulation reste dans la requête et dans l’URL. Elle ne modifie pas les
événements de la base. Un import de travaux, une annotation ou un constat écrit
en base après une action explicite.

## Dossiers

| Dossier ou fichier | Rôle |
| --- | --- |
| `backend/main.py` | Routes HTTP et validation des paramètres. |
| `backend/visualisation.py` | Assemblage de la situation affichée. |
| `backend/modele.py`, `moteur.py` | Graphe, équipements et connectivité. |
| `backend/contingences.py` | Compteur des lignes indisponibles : N, N−1, N−k. |
| `backend/travaux.py` | Lecture de planning, validation, import et vigilance. |
| `backend/rapport.py`, `sous_schemas.py` | Rapports et dessins communs aux exports. |
| `backend/presentation*.py` | Validation et contenu des diapositives. |
| `backend/secours.py`, `hta.py`, `electrique.py` | Recherche de secours et calculs électriques indicatifs. |
| `backend/causal.py` | Explication des effets des indisponibilités. |
| `backend/annotations.py`, `constats.py` | Notes et comptes rendus enregistrés. |
| `backend/situation.py`, `analyse.py`, `stats.py` | Routes historiques et statistiques. |
| `commun/` | Connexion PostgreSQL et lecture de la configuration. |
| `ingestion/` | Import du classeur à huit feuilles. |
| `frontend/src/pages/` | Réseau, Travaux, Rapports et Réglages. |
| `frontend/src/composants/` | Cartes, fiches, schémas et dialogues. |
| `frontend/src/reseau/` | Dossier, recherche et état de navigation. |
| `frontend/public/` | Contour local, icônes et logo. |
| `config/` | Hypothèses et modèles modifiables sans changer le code. |
| `demo/` | Réseau de démonstration et planning d’exemple. |
| `docker/` | Création et évolution du schéma SQL. |
| `scripts/` | Configuration, initialisation, chargement et contrôles. |
| `tests/`, `frontend/tests/` | Tests du serveur et du navigateur. |
| `docs/` | Guides à jour ; les anciennes notes sont dans `historique/`. |

## Tables principales

```mermaid
erDiagram
    POSTES ||--o{ LIGNES : relie
    LIGNES ||--o{ ETATS_LIGNES : possede
    IMPORTS ||--o{ ETATS_LIGNES : origine
    LIGNES ||--o{ TRANSITS : mesure
    LIGNES ||--o{ CONTRAINTES : porte
    POSTES ||--o{ CONSOMMATIONS : consomme
    POSTES ||--o{ REPRISES : secours
```

Une ligne référence deux postes : départ et arrivée. Le schéma ci-dessus simplifie
ces deux liaisons pour rester lisible.

| Table | Contenu |
| --- | --- |
| `postes`, `lignes` | Référentiel et géométrie WGS84. |
| `etats_lignes` | État, début, fin, motif et source de chaque événement. |
| `couvertures` | Intervalles où les disponibilités sont connues. |
| `evenements_previsionnels` | Événements et durées du classeur d’origine. |
| `transits` | Puissance historique par ligne et par heure. |
| `consommations`, `reprises` | Demande hebdomadaire et limites de secours saisonnières. |
| `contraintes` | Textes liés aux lignes. |
| `imports` | Journal des fichiers chargés. |
| `annotations` | Notes libres avec dates et auteur déclaré. |
| `constats` | Conclusions de réunion et compte rendu joint. |

Les positions et tracés utilisent PostGIS. Les dates sont des heures civiles
Europe/Paris, sans décalage UTC dans l’API. Les intervalles utilisent une fin
exclue : un événement de 8 h à 18 h n’est plus actif à 18 h.
