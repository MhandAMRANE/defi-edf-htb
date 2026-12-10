# Réseau HTB Corse : visualisation dynamique et temporelle

Prototype réalisé pendant le **hackathon 2026 de l'Université de Corse** (défi EDF n° 2).

L'application affiche le réseau électrique haute tension (HTB, 90 kV) de la Corse sur une carte, **à n'importe quelle date et heure** :
le passé vient de l'historique des consignations, le futur du programme de travaux prévisionnel.
Elle compare deux instants et, surtout, **détecte les risques N-1** : les postes qui perdraient leur alimentation si une ligne de plus tombait pendant des travaux.

> ⚠️ **Prototype pédagogique.** Les données sont anonymisées et les textes de contraintes sont fictifs.
> L'application ne doit pas servir à guider des manœuvres réelles sur le réseau.

---

## Sommaire

1. [Fonctionnalités](#1-fonctionnalités)
2. [Architecture](#2-architecture)
3. [Installation (une seule fois)](#3-installation-une-seule-fois)
4. [Lancer l'application (à chaque fois)](#4-lancer-lapplication-à-chaque-fois)
5. [Les données EDF](#5-les-données-edf)
6. [Paramétrage sans toucher au code](#6-paramétrage-sans-toucher-au-code)
7. [Organisation du code](#7-organisation-du-code)
8. [L'API](#8-lapi)
9. [Travailler en équipe avec Git](#9-travailler-en-équipe-avec-git)
10. [Problèmes fréquents](#10-problèmes-fréquents)
11. [Limites du prototype](#11-limites-du-prototype)

---

## 1. Fonctionnalités

| Écran | Ce qu'il permet |
|---|---|
| **Vue réseau** | Carte des postes et des lignes, colorées selon leur état à l'instant choisi. Curseur du temps (2025 → 2027), événement précédent / suivant, lecture animée. Indicateurs : lignes en service, lignes consignées, score de robustesse, postes isolés. Export de l'état en CSV. |
| **Comparer** | Deux cartes synchronisées côte à côte, la liste des lignes qui changent d'état, et une phrase de résumé (« 3 lignes changent, Poste28 devient isolé »). |
| **Détail d'une ligne** | Disponibilité sur l'année et mois par mois (graphique), historique et chantiers prévus, **simulateur « et si je consigne cette ligne ? »**, recherche des **meilleures dates** pour un chantier. |
| **Importer des travaux** | Import d'un programme de travaux (CSV ou Excel) en deux temps : vérification **sans rien enregistrer**, puis import. Liste des **moments où le planning crée un risque N-1**. Journal des imports. |

**Le risque N-1, en une phrase :** on consigne une ligne pour travaux ; si une deuxième ligne tombe en panne, certains postes peuvent perdre leur alimentation. L'application calcule ces postes à chaque instant et les signale.

Score de robustesse :

| Couleur | Score | Signification |
|---|---|---|
| 🟢 Vert | 100 | Aucun risque N-1 créé par les consignations |
| 🟠 Orange | 50 à 89 | Des postes ne tiennent plus qu'à une seule ligne |
| 🔴 Rouge | 0 à 49 | Des postes sont déjà coupés du réseau |

---

## 2. Architecture

```mermaid
flowchart TB
    A["1. Sources<br/>Fichier Excel EDF (8 feuilles)<br/>Programme de travaux (CSV / Excel)"]
    B["2. Ingestion — Python, pandas<br/>ingestion/importer_edf.py : le « traducteur »<br/>backend/travaux.py : import depuis l'écran"]
    C["3. Base de données — PostgreSQL + PostGIS (Docker)<br/>postes, lignes, etats_lignes, transits,<br/>contraintes, consommations, reprises<br/>fonction SQL etat_reseau(instant)"]
    D["4. API — FastAPI (Python)<br/>une adresse par question (/etat, /analyse…)<br/>analyse du graphe avec networkx"]
    E["5. Site web — React + Vite (TypeScript)<br/>carte Leaflet, graphiques Chart.js,<br/>4 écrans (react-router)"]
    A -->|fichiers| B -->|écriture SQL| C -->|lecture SQL| D -->|JSON sur http://localhost:8000| E
```

**L'idée centrale :** la table `etats_lignes` ne stocke pas une photo du réseau à chaque heure, mais des **périodes**
(« la ligne X est consignée du 1er mars 08:00 au 5 mars 18:00 »). Le passé (`source = historique`) et le futur
(`source = prevision`) sont dans la même table. La fonction SQL `etat_reseau(instant)` donne l'état de chaque ligne à
n'importe quel instant : une ligne sans période en cours est en service.

**Le calcul N-1 :** le réseau est vu comme un graphe (postes = nœuds, lignes en service = liens). La bibliothèque
`networkx` trouve les **ponts**, c'est-à-dire les lignes dont la perte couperait le réseau en deux. Les postes en
**antenne** (au bout d'une seule ligne, même sur le réseau complet) sont fragiles par construction : ils ne déclenchent
pas d'alerte, car EDF les couvre par des capacités de reprise.

| Technologie | Rôle | Pourquoi |
|---|---|---|
| PostgreSQL 16 + PostGIS 3.4 | Base de données | Gère les positions et les tracés géographiques |
| Docker | Lance la base | Même installation sur tous les ordinateurs |
| Python 3.12, pandas | Import des fichiers | Lit Excel et CSV en quelques lignes |
| FastAPI | API | Documentation automatique sur `/docs` |
| networkx | Analyse du réseau | Calcul des ponts et des composantes du graphe |
| React + Vite, TypeScript | Site web | Écrans réutilisables, typage des données |
| Leaflet + OpenStreetMap | Carte | Carte interactive libre |
| Chart.js | Graphiques | Simple pour les courbes et les barres |

---

## 3. Installation (une seule fois)

### Prérequis

- [Git](https://git-scm.com/)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Python 3.12](https://www.python.org/downloads/)
- [Node.js](https://nodejs.org/) (version LTS)

> **Sous Windows, utilisez l'Invite de commandes (cmd), pas PowerShell.**
> Dans VS Code : Terminal → flèche à côté du `+` → *Command Prompt*.

### Étapes

```
cd C:\projets
git clone https://github.com/MhandAMRANE/defi-edf-htb.git defi-edf-htb
cd defi-edf-htb
```

**1. Le fichier `.env`** (mots de passe, jamais envoyé sur GitHub) :
```
copy .env.example .env
```
Ouvrez `.env` et remplacez `a_remplacer` par un mot de passe de votre choix.

**2. Python et ses bibliothèques :**
```
py -3.12 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```
`(.venv)` doit apparaître au début de la ligne : Python utilise alors les bibliothèques du projet.

**3. Le site et ses bibliothèques :**
```
cd frontend
npm install
cd ..
```

**4. Les données EDF :** placez le fichier `reseau_et_contraintes_reference.xlsx` dans le dossier **`data\`**
(il n'est pas sur GitHub, voir [section 5](#5-les-données-edf)).

**5. La base de données et l'import :** ouvrez Docker Desktop et attendez qu'il soit prêt, puis :
```
docker compose up -d
python -m ingestion.importer_edf
```
Résultat attendu (10 à 30 secondes) :
```
Import terminé :
  postes                     36
  lignes                     48
  consignations_2025         160
  chantiers_2027             66
  transits                   420480
  contraintes                125
  postes_avec_consommation   28
```

---

## 4. Lancer l'application (à chaque fois)

| | Où | Commande |
|---|---|---|
| 1. Base de données | Docker Desktop ouvert, dossier principal | `docker compose up -d` |
| 2. API (terminal 1) | Dossier principal | `.venv\Scripts\activate` puis `uvicorn backend.main:app --reload` |
| 3. Site (terminal 2) | Dossier `frontend` | `npm run dev` |

Ouvrez ensuite :
- le site : **http://localhost:5173** ;
- la documentation de l'API : **http://localhost:8000/docs**.

Laissez les deux terminaux ouverts. Pour tout arrêter : `Ctrl + C` dans chaque terminal, puis `docker compose down`.

> **Règle à retenir :** les commandes `python`, `uvicorn`, `git` et `docker` se lancent dans le **dossier principal** ;
> les commandes `npm` dans le dossier **`frontend`**.

---

## 5. Les données EDF

Le fichier `reseau_et_contraintes_reference.xlsx` est fourni par EDF. **Il n'est pas versionné** (le dossier `data/`
est exclu par le `.gitignore`) : il se transmet directement à l'équipe.
**On ne le modifie jamais** : les corrections se font dans `config/` (voir section 6).

| Feuille EDF | Contenu | Devient dans la base |
|---|---|---|
| `postes` | 36 postes et leurs coordonnées | `postes` |
| `lignes` | 48 lignes ; les deux postes sont dans le nom (`Poste10-Poste24`), `_A` / `_B` = deux circuits | `lignes` (tracé = trait droit entre les postes) |
| `lignes_dispo_histo` | Disponibilité heure par heure en 2025 (1 = disponible, 0 = consignée) | `etats_lignes`, source `historique` (160 périodes) |
| `lignes_dispo_prev` | Disponibilité heure par heure en 2027 | `etats_lignes`, source `prevision` (66 périodes) |
| `evenements_prev` | Les 66 chantiers prévus | Contrôle : 66/66 cohérents avec `lignes_dispo_prev` |
| `lignes_puissance_histo` | Transit en MW, heure par heure, en 2025 | `transits` (420 480 mesures) |
| `contraintes_texte` | Contraintes liées à la consignation d'une ligne (textes fictifs) | `contraintes` |
| `contrainte_postes_antenne` | Consommation de pointe par poste et par semaine, limites de reprise hiver / été | `consommations` et `reprises` |

Pour recharger les données (par exemple avec une nouvelle version du fichier) :
```
python -m ingestion.importer_edf
```
L'import se fait en une seule transaction : en cas d'erreur, la base reste comme avant.

---

## 6. Paramétrage sans toucher au code

| Fichier | À quoi il sert |
|---|---|
| `.env` | Connexion à la base (utilisateur, mot de passe, port) |
| `config/postes_complements.json` | Postes cités dans un nom de ligne mais absents de la feuille `postes` |

Exemple : la ligne `LORETO-Poste34` cite le poste **LORETO**, absent de la liste des postes. Il s'agit du **Poste24**
(un poste d'Ajaccio resté non anonymisé). La correspondance est déclarée dans la configuration :

```json
"LORETO": { "alias_de": "Poste24", "note": "LORETO correspond au Poste24" }
```

Un poste totalement nouveau peut aussi être placé à la main avec `"latitude"` et `"longitude"`.
Après une modification, relancez `python -m ingestion.importer_edf`.

---

## 7. Organisation du code

```
defi-edf-htb/
├── backend/                 L'API (FastAPI)
│   ├── main.py              Toutes les adresses de l'API
│   ├── analyse.py           Graphe du réseau, risque N-1, score de robustesse
│   ├── stats.py             Disponibilité des lignes, statistiques
│   └── travaux.py           Import, vérification et simulation de chantiers
├── commun/db.py             Connexion à la base (lit le .env)
├── config/                  Paramétrage sans toucher au code
├── data/                    Fichiers de données (non versionnés)
├── docker/
│   ├── init.sql             Tables de base + fonction etat_reseau(instant)
│   └── schema_edf.sql       Tables ajoutées pour les données EDF
├── frontend/src/            Le site (React + TypeScript)
│   ├── api.ts               Adresse de l'API, types, couleurs, dates
│   ├── composants/          CarteReseau (la carte), CurseurTemps (le temps)
│   └── pages/               Les 4 écrans
├── ingestion/
│   └── importer_edf.py      Le « traducteur » : fichier Excel EDF → base
├── docker-compose.yml       Lance PostgreSQL + PostGIS
├── requirements.txt         Bibliothèques Python
└── .env.example             Modèle du fichier .env
```

---

## 8. L'API

Documentation interactive : **http://localhost:8000/docs** (on peut tester chaque adresse depuis le navigateur).

| Adresse | Rôle |
|---|---|
| `GET /reseau` | Postes et lignes en GeoJSON |
| `GET /periode` | Dates couvertes par l'historique et le prévisionnel |
| `GET /etat?instant=` | État de chaque ligne à un instant |
| `GET /analyse?instant=` | Score de robustesse, postes isolés, lignes critiques (N-1) |
| `GET /comparaison?t1=&t2=` | Lignes qui changent d'état entre deux instants |
| `GET /evenements?debut=&fin=` | Consignations sur une période |
| `GET /evenements/suivant?instant=&sens=` | Prochain (ou précédent) changement d'état |
| `GET /robustesse?debut=&fin=` | Score minimum et alertes sur une période |
| `GET /chemin?instant=&depart=&arrivee=` | Chemin d'alimentation entre deux postes |
| `GET /lignes?q=` | Recherche d'une ligne |
| `GET /lignes/{id}/historique` | Historique et prévisions d'une ligne |
| `GET /lignes/{id}/disponibilite` | Disponibilité totale et mois par mois |
| `GET /statistiques` | Disponibilité de toutes les lignes |
| `POST /travaux/apercu` | Vérifie un fichier de travaux **sans l'enregistrer** |
| `POST /travaux/importer` | Enregistre les chantiers valides |
| `GET /imports` | Journal des imports |
| `GET /travaux/conflits?debut=&fin=` | Moments où le planning crée un risque N-1 |
| `POST /travaux/simuler` | Effet d'une consignation imaginaire sur le réseau |
| `GET /travaux/meilleures-dates` | Créneaux les plus sûrs pour un chantier |
| `GET /export/etat?instant=` | État du réseau en CSV |
| `GET /resume` | Résumé en français d'une période |

---

## 9. Travailler en équipe avec Git

```
git pull                         ← avant de commencer à travailler
(vous codez, vous testez)
git add -A
git commit -m "ce que j'ai fait"
git pull --rebase                ← récupère le travail des autres
git push
```

- Faites de **petits commits** dès qu'une tâche marche.
- Ne versionnez **jamais** `.env` ni les fichiers de `data/`.
- En cas de `CONFLICT`, ne forcez rien (`--force` interdit) : demandez de l'aide au groupe.
- Après un `git pull`, si `requirements.txt` ou `frontend/package.json` ont changé, relancez
  `pip install -r requirements.txt` ou `npm install` (dans `frontend`).

---

## 10. Problèmes fréquents

| Message | Cause | Solution |
|---|---|---|
| `No module named 'ingestion'` | La commande est lancée depuis `frontend` | `cd ..` puis relancer |
| `Missing script: "dev"` | `npm run dev` lancé hors de `frontend` | `cd frontend` |
| `uvicorn n'est pas reconnu` | L'environnement Python n'est pas activé | `.venv\Scripts\activate` |
| `connection refused` (port 5432) | La base n'est pas démarrée | Ouvrir Docker Desktop, puis `docker compose up -d` |
| « Impossible de joindre l'API » sur le site | L'API n'est pas lancée | Lancer `uvicorn backend.main:app --reload` |
| `FileNotFoundError ... .xlsx` | Le fichier EDF n'est pas dans `data\` | Le copier dans `data\` avec son nom exact |
| « colonnes ignorées (lignes inconnues) » à l'import | Le fichier Excel a été modifié | Reprendre le fichier d'origine d'EDF |
| La commande `pip install` s'interrompt | VS Code utilise PowerShell | Choisir *Command Prompt* comme terminal |

---

## 11. Limites du prototype

- **Données anonymisées** : les noms de postes et de lignes sont des identifiants (`Poste10`…) ; les textes de contraintes sont fictifs.
- **Tracé des lignes** : EDF ne fournit pas le tracé réel ; chaque ligne est un trait droit entre ses deux postes.
- **Origine de l'électricité** : les centrales et l'interconnexion ne sont pas dans les données. Un poste est considéré comme
  « isolé » s'il n'est plus relié au **plus grand morceau** du réseau. Si le réseau se coupe en deux parties de taille proche,
  la plus petite est signalée, même si elle contient une centrale.
- **Capacités des lignes** : l'analyse N-1 est topologique (« existe-t-il encore un chemin ? »). Elle ne vérifie pas si les lignes
  restantes peuvent supporter le transit reporté.
- **Postes en antenne** : ils ne déclenchent pas d'alerte N-1, car ils sont fragiles par construction et couverts par la reprise.
- **Périodes couvertes** : historique 2025 et prévisionnel 2027 uniquement ; 2026 n'est pas dans les données.
- **Convention horaire** : une valeur à 0 à 09:00 vaut pour toute l'heure 09:00–10:00 ; `duration_h` d'EDF compte l'heure de début et l'heure de fin.
- **LORETO** est traité comme le Poste24 (voir `config/postes_complements.json`).
- **Pas d'authentification** : l'application est prévue pour un usage local ou sur un réseau interne.
- **En cours de développement** : affichage des transits et des contraintes sur la carte, calcul du déficit de secours,
  génération de rapports Word / PDF, export de la carte en SVG.

---

## Équipe

Projet réalisé par l'équipe du Master Data Engineering de l'Université de Corse :
M'hand Amrane (données et API), [développeur] (interface), [IA] (analyse), [licence] (tests et documentation).

Coach EDF : Maxime Besson.
