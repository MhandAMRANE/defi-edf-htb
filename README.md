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

Un écran principal **Réseau**, lu de haut en bas (pyramide inversée) : les chiffres clés, la carte, puis le détail.

| Partie de l'écran | Ce qu'elle permet | Fonctions du cahier des charges |
|---|---|---|
| **Barre du temps** | Choisir une date et une heure (historique 2025, prévisionnel 2027). L'année est colorée selon le risque (gris = rien, orange = risque N-1, rouge = postes coupés) : un clic s'y rend. Boutons ±1 h, changement d'état précédent / suivant, alerte suivante. | F5 |
| **Simulation** | Consigner fictivement **n'importe quel ouvrage** (ligne, disjoncteur de ligne ou de transformateur, jeu de barres 90 kV, couplage) ou **simuler sa perte**. Les ajouts apparaissent en puces, retirables. | F2, F3, F5 |
| **4 indicateurs** | Ouvrages indisponibles · postes sans alimentation · postes menacés (N-1) · pire déficit de secours. Gris à zéro, colorés seulement en cas de problème. | F3, F4 |
| **Phrase de synthèse** | Le problème principal et l'action conseillée (« Si Poste20-Poste27 tombe, 18 postes perdent leur alimentation… »). | F3 |
| **Carte** | Lignes en service (gris), critiques N-1 (orange), consignées (bleu tirets), fictives (bleu pointillés), pertes simulées (rouge pointillés). Postes menacés (orange) ou coupés (rouge), plus gros et nommés. Option : épaisseur selon le transit. | F1, F2, F3 |
| **+ Comparer** | Fait venir une 2e carte (la 1re se décale à gauche) avec sa propre date et sa propre simulation. Cartes synchronisées ; **ce qui est identique sur les deux est estompé**, seules les différences ressortent ; écart des indicateurs ; tableau « seulement en A / seulement en B ». | F5 |
| **Détail (sous les cartes)** | Sans sélection : ouvrages indisponibles avec leurs **contraintes**, classement des ouvrages critiques par déficit. Clic sur un **poste** : schéma interne cliquable (jeux de barres, disjoncteurs, transformateurs), consommation de la semaine face au **secours** (total / partiel, déficit), chemins d'alimentation indépendants, consommation de l'année. Clic sur une **ligne** : état, transit, contraintes, conséquences de sa perte, consignations précédente / suivante, transit ± 3 jours. En comparaison : une colonne A et une colonne B. | F1, F2, F4 |
| **Exports** | Rapport HTML (imprimable en PDF), rapport **Word**, carte en **SVG**. Date passée : état et transits ; date future ou simulation : alertes et leur description. | F6 |

Un second écran, **Planning des travaux**, importe un programme de travaux (CSV ou Excel) après vérification et liste
les moments où le planning crée un risque N-1.

**Le risque N-1, en une phrase :** des ouvrages sont consignés pour travaux ; si un ouvrage de plus tombe en panne,
certains postes peuvent perdre leur alimentation. L'application calcule ces postes à chaque instant, chiffre ce que les
secours peuvent reprendre (feuille `matrice_antenne`), et les signale.

Toute la vue est dans l'adresse de la page (`?a=2027-03-01T10:00&fa=L:Poste17-Poste20&b=…&sel=poste:Poste20`) :
on peut la partager ou y revenir.

---

## 2. Architecture

```mermaid
flowchart TB
    A["1. Sources<br/>Fichier Excel EDF (8 feuilles)<br/>Programme de travaux (CSV / Excel)"]
    B["2. Ingestion — Python, pandas<br/>ingestion/importer_edf.py : le « traducteur »<br/>backend/travaux.py : import depuis l'écran"]
    C["3. Base de données — PostgreSQL + PostGIS (Docker)<br/>postes, lignes, etats_lignes, transits,<br/>contraintes, consommations, reprises<br/>fonction SQL etat_reseau(instant)"]
    D["4. API — FastAPI (Python)<br/>modele.py : postes complétés (JdB, DJ, TR)<br/>moteur.py : N-1 sur multigraphe, secours<br/>situation.py : état + simulation · rapport.py"]
    E["5. Site web — React + Vite (TypeScript)<br/>carte Leaflet, comparaison A / B,<br/>panneau de détail, graphiques SVG"]
    A -->|fichiers| B -->|écriture SQL| C -->|lecture SQL| D -->|JSON sur http://localhost:8000| E
```

**L'idée centrale :** la table `etats_lignes` ne stocke pas une photo du réseau à chaque heure, mais des **périodes**
(« la ligne X est consignée du 1er mars 08:00 au 5 mars 18:00 »). Le passé (`source = historique`) et le futur
(`source = prevision`) sont dans la même table. La fonction SQL `etat_reseau(instant)` donne l'état de chaque ligne à
n'importe quel instant : une ligne sans période en cours est en service.

**Le modèle des postes (`backend/modele.py`) :** EDF ne fournit que les lignes. Chaque poste est complété selon des
règles réglables (`config/parametres.json`) : 2 jeux de barres 90 kV reliés par un disjoncteur de couplage s'il a au
moins 3 lignes (sinon 1), un disjoncteur par départ de ligne, et 2 transformateurs (avec leur disjoncteur) pour les
postes qui ont une consommation. Les deux circuits d'une ligne double (`_A`, `_B`) arrivent sur des jeux de barres différents.

**Le calcul N-1 (`backend/moteur.py`) :** le réseau est un **multigraphe** (jeux de barres = nœuds, lignes et couplages
= liens). Les circuits `_A` et `_B` restent deux liens distincts : consigner l'un rend l'autre critique. Un poste est
alimenté s'il est relié au morceau principal du réseau (ou à une source déclarée) par au moins un transformateur en
service. Pour chaque ouvrage encore en service, on simule sa perte et on liste les postes coupés ; seules les lignes qui
sont des **ponts** du graphe ont besoin d'un recalcul complet. On distingue :
- les **fragilités permanentes** (postes en antenne sur le réseau complet), couvertes par EDF par la reprise : pas d'alerte ;
- les **risques nouveaux**, créés par les indisponibilités du moment : alertes orange.

Le **secours** d'un poste coupé compare sa pointe de consommation de la semaine (Q80 hebdomadaire) à sa limite de reprise
de la saison (hiver de novembre à mars, été sinon) : total, partiel (avec le déficit en MW) ou aucun.
Les **chemins d'alimentation indépendants** sont comptés par un calcul de flot maximal (chaque ouvrage ne sert qu'une fois).

| Technologie | Rôle | Pourquoi |
|---|---|---|
| PostgreSQL 16 + PostGIS 3.4 | Base de données | Gère les positions et les tracés géographiques |
| Docker | Lance la base | Même installation sur tous les ordinateurs |
| Python 3.12, pandas | Import des fichiers | Lit Excel et CSV en quelques lignes |
| FastAPI | API | Documentation automatique sur `/docs` |
| networkx | Analyse du réseau | Multigraphe, ponts, composantes, flot maximal |
| matplotlib, python-docx | Rapports | Carte SVG / PNG et rapport Word générés côté serveur |
| pytest | Tests | Le moteur est testé sur de petits réseaux inventés |
| React + Vite, TypeScript | Site web | Écrans réutilisables, typage des données |
| Leaflet + OpenStreetMap | Carte | Carte interactive libre |
| SVG fait main | Graphiques | Barres et courbes légères, codage visuel maîtrisé |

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
| `config/parametres.json` | Hypothèses de modélisation : sources d'alimentation, ouvrages testés en N-1, mois d'hiver, règles des postes (jeux de barres, transformateurs, puissances), exceptions poste par poste |

Exemple : un nom de ligne du fichier EDF cite un poste resté non anonymisé et absent de la liste des postes. La
correspondance avec le poste anonymisé est déclarée dans `config/postes_complements.json` (`"alias_de": "Poste24"`).
Un poste totalement nouveau peut aussi être placé à la main avec `"latitude"` et `"longitude"`.
Après une modification, relancez `python -m ingestion.importer_edf`.

Dans `config/parametres.json` (relancer l'API après modification) :
- `alimentation.sources` : postes reliés aux centrales ou à l'interconnexion. Vide = le plus grand morceau du réseau est considéré comme alimenté ;
- `analyse_n1.types_ouvrages` : ouvrages dont on simule la perte (par défaut lignes et disjoncteurs de transformateur) ;
- `modele_postes` et `postes` : nombre de jeux de barres et de transformateurs, par défaut et poste par poste.

---

## 7. Organisation du code

```
defi-edf-htb/
├── backend/                 L'API (FastAPI)
│   ├── main.py              Toutes les adresses de l'API
│   ├── modele.py            Le modèle : postes complétés (jeux de barres, disjoncteurs, transformateurs)
│   ├── moteur.py            Calculs purs (sans base) : alimentation, N-1, secours, chemins
│   ├── situation.py         Une situation = date + consignations fictives + pertes simulées ; détails, frise
│   ├── rapport.py           Carte SVG / PNG, rapport HTML (PDF) et Word
│   ├── analyse.py           Score de robustesse utilisé par le planning (s'appuie sur moteur.py)
│   ├── stats.py             Disponibilité des lignes, statistiques
│   └── travaux.py           Import, vérification et simulation de chantiers
├── commun/db.py             Connexion à la base (lit le .env)
├── config/                  Paramétrage sans toucher au code
├── data/                    Fichiers de données (non versionnés)
├── docker/                  Schéma de la base + fonction etat_reseau(instant)
├── frontend/src/
│   ├── api.ts               Adresse de l'API, types, couleurs, dates
│   ├── composants/          CarteReseau, Frise, PanneauCarte, Details, SchemaPoste, Graphiques
│   └── pages/               EspaceReseau (écran principal), Importer (planning des travaux)
├── ingestion/importer_edf.py  Le « traducteur » : fichier Excel EDF → base
├── tests/test_moteur.py     Tests du moteur sur de petits réseaux inventés (.venv/bin/pytest -q)
├── docker-compose.yml       Lance PostgreSQL + PostGIS
└── requirements.txt         Bibliothèques Python
```

---

## 8. L'API

Documentation interactive : **http://localhost:8000/docs** (on peut tester chaque adresse depuis le navigateur).

| Adresse | Rôle |
|---|---|
| `GET /situation?instant=&fictifs=&pertes=` | **Tout l'écran principal** : état des lignes et postes, indisponibilités et contraintes, risques N-1, secours, indicateurs, synthèse |
| `GET /detail/poste?nom=&instant=…` | Schéma interne, chemins d'alimentation, consommation de l'année, menaces |
| `GET /detail/ligne?nom=&instant=…` | État, transit, contraintes, consignations, conséquences de sa perte |
| `GET /frise?debut=&fin=…` | Niveau de risque par période (colore la barre du temps) |
| `GET /ouvrages` | Ouvrages consignables (identifiants `L:`, `DJL:`, `JDB:`, `DJC:`, `DJT:`) |
| `GET /parametres` | Hypothèses de modélisation en vigueur |
| `GET /rapport?instant=…&format=html\|docx` | Rapport complet (HTML imprimable en PDF, ou Word) |
| `GET /export/carte?instant=…&format=svg\|png` | Carte de la situation en image |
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
- **Architecture interne des postes inventée** : jeux de barres, disjoncteurs, couplages, transformateurs et leurs puissances
  sont générés par des règles (`config/parametres.json`), faute de données EDF. Le schéma de poste l'indique.
- **Tracé des lignes** : EDF ne fournit pas le tracé réel ; chaque ligne est un trait droit entre ses deux postes (longueur à vol d'oiseau).
- **Origine de l'électricité** : les centrales et l'interconnexion ne sont pas dans les données. Sans source déclarée, un poste est
  alimenté s'il est relié au **plus grand morceau** du réseau. Si le réseau se coupe en deux parties de taille proche,
  la plus petite est signalée, même si elle contient une centrale. Les sources peuvent être déclarées dans la configuration.
- **Capacités des lignes** : l'analyse N-1 est topologique (« existe-t-il encore un chemin ? »). Elle ne vérifie pas si les lignes
  restantes peuvent supporter le transit reporté.
- **Secours** : la consommation est la pointe hebdomadaire (Q80) de la feuille `matrice_antenne`, connue pour 28 postes ;
  les autres sont des postes de transit (« pas de consommation connue »).
- **Transits** : fournis seulement pour l'historique 2025.
- **Périodes couvertes** : historique 2025 et prévisionnel 2027 ; une autre date est affichée avec toutes les lignes en service.
- **Convention horaire** : une valeur à 0 à 09:00 vaut pour toute l'heure 09:00–10:00.
- **Rapports** : HTML (PDF par l'impression du navigateur) et Word ; pas de PowerPoint.
- **Pas d'authentification** : l'application est prévue pour un usage local ou sur un réseau interne.

---

## Équipe

Projet réalisé par l'équipe du Master Data Engineering de l'Université de Corse :
M'hand Amrane (données et API), [développeur] (interface), [IA] (analyse), [licence] (tests et documentation).

Coach EDF : Maxime Besson.
