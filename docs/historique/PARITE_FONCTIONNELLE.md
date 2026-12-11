> Note de version précédente. Pour installer et utiliser la version livrée, lire le [guide actuel](../README.md).

# Fonctions reprises des versions précédentes

L’audit compare les interfaces `9720c3d` / `5bbb93a`, la version TRK `7b1857a`
et les parcours React actuels. La reprise complémentaire de TRK `ad4035d` est détaillée ci-dessous. La matrice des 89 exigences reste disponible dans
[EXIGENCES.md](../EXIGENCES.md).

## Parcours et points d’entrée actuels

| Fonction retrouvée dans les sources | Référence ancienne | Accès actuel |
| --- | --- | --- |
| Carte géographique, sélection au clic et circuits parallèles A/B | `9720c3d`, `VueReseau.tsx`, `CarteReseau.tsx` | Réseau, poste déployé au clic, popup de ligne, couches et fond de carte, agrandissement de la carte |
| Date et heure, états historiques et prévisionnels, navigation entre événements | `9720c3d`, `CurseurTemps.tsx` ; `7b1857a`, `Frise.tsx` | Frise sous chaque carte, lecture temporelle, boutons Historique et Prévisionnel |
| Robustesse, pertes supplémentaires et bilan consommation/reprise | `9720c3d`, `VueReseau.tsx:359` et `VueReseau.tsx:496` | Indicateurs du scénario, Synthèse et contraintes, bilan des postes et bouton « Simuler cette perte supplémentaire » sur chaque risque |
| Consignations multiples, dates de début/fin, perte et annulation | `9720c3d`, `VueReseau.tsx` ; `7b1857a`, `SimulationOuvrages.tsx` | Onglet Simulations et actions depuis les schémas et fiches |
| Coordonnées et tension d’un poste | `9720c3d`, `VueReseau.tsx:325` | Fiche du poste, valeurs issues du référentiel importé |
| Tension et code d’une ligne | `9720c3d`, `DetailLigne.tsx:143` | Fiche de ligne, métadonnées affichées dans chacune de ses sections |
| Schémas des deux postes d’une ligne | `9720c3d`, `VueReseau.tsx:319` | Fiche de ligne, « Schémas des postes aux extrémités », avec sélection des équipements |
| Schéma interne du poste, chemins et consommation annuelle | `7b1857a`, `Details.tsx` | Fiche d’ouvrage sur toute la largeur du dossier, schéma et courbes |
| Historique complet, disponibilités mensuelles, dernier événement et prochain chantier | `9720c3d`, `DetailLigne.tsx` | Fiche de ligne, « Historique et disponibilité » |
| Simulation de chantier et recherche des meilleurs créneaux | `9720c3d`, `DetailLigne.tsx:315` | Fiche de ligne, « Préparer un chantier » |
| Comparaison de situations et de simulations | `9720c3d`, `Comparer.tsx` ; `7b1857a`, `EspaceReseau.tsx` | Comparer, scénarios A/B, permutation, synchronisation et écarts |
| Annotations et état dégradé | `7b1857a`, `Annotations.tsx` | Popup et fiche d’ouvrage, création et suppression dans la fiche |
| Plans de secours, origine, déroulé, météo et calcul électrique indicatif | `7b1857a`, `PanneauSecours.tsx` | Commandes du poste coupé déployé ou fiche du poste, « Chercher un plan de secours » |
| Import CSV/XLSX, aperçu, conflits et journal | `9720c3d`, `Importer.tsx` | Travaux, « Imports et contrôles » |
| Export de la situation et des contraintes | `9720c3d`, `VueReseau.tsx:535` ; `7b1857a`, `PanneauCarte.tsx` | Rapports et exports rapides de chaque scénario, Word, HTML, SVG, PNG et CSV de référence |
| Liens historiques de ligne, import et comparaison | `9720c3d`, `App.tsx` | Conversion des routes dans `navigation.ts`, avec conservation des identifiants, dates et simulations |

## Nouveautés de TRK reprises après comparaison avec dev

La comparaison porte sur `dev 8d9d6a2` et `trk ad4035d` (10 décembre 2026).
Les fonctions de TRK jusqu'à `7b1857a` étaient déjà intégrées. Les cinq commits
supplémentaires ajoutent les quatre ensembles suivants :

| Ensemble | Fonctions ajoutées | Accès |
| --- | --- | --- |
| Reprise par le réseau 20 kV | Partage des capacités des voisins alimentés, contrôle électrique, reprise par paliers, déficit, délestage et groupes mobiles ; carte des liaisons de reprise | Secours d'un poste, onglet HTA ; [SECOURS.md](../SECOURS.md) |
| Constats de réunion | Création, modification, suppression, compte rendu joint, export Markdown, visualisation et comparaison du scénario sauvegardé ; reconnaissance d'une même indisponibilité à plusieurs dates | Sous chaque carte et repères dans la frise ; [CONSTATS.md](../CONSTATS.md) |
| Modes électriques de la carte | Charge, transit calculé, courant et pose des lignes ; tension, consommation et production des postes ; filtres et bilan électrique | Menu d'affichage commun aux cartes A/B ; [MODES_CARTE.md](../MODES_CARTE.md) |
| Analyse causale dans le modèle | Attribution de Shapley, interactions, ensembles suffisants, décalages minimaux, application d'un recours en simulation, recherche d'un autre créneau, contraste A/B et attribution sur une période | Dossier « Pourquoi ? » et boutons des situations à risque ; [CAUSALITE.md](../CAUSALITE.md) |

Les rapports personnalisables et leurs exports contextuels, la heatmap, les noms
d'ouvrages, le dossier et la lecture temporelle préchargée de dev sont conservés.
Le transit historique reste une mesure importée distincte du transit calculé.
Un recours causal change uniquement le scénario affiché ; il ne déplace aucun
chantier dans la base.

## Interaction demandée sur le plan

Les sources anciennes ouvraient une fenêtre contextuelle puis présentaient les
schémas et actions dans la fiche située sous la carte. La demande précise de
voir et sélectionner immédiatement les disjoncteurs, jeux de barres et
transformateurs directement sur le plan correspond à une interaction ajoutée
avec `DeploiementPoste.tsx`, `PosteSurCarte.tsx` et `SchemaPoste.tsx`. Les circuits
externes sont raccordés aux bornes du schéma par une géométrie partagée ; le
poste se réduit avec sa croix de fermeture et sa commande dédiée. Le marqueur
SVG garde sa taille en pixels pendant les zooms ; les raccords sont recalculés
dans la projection courante, y compris les circuits parallèles A/B. Les commandes sont placées sous la
carte pour laisser les équipements visibles. La vue est limitée à la Corse,
avec un dézoom minimal adapté à la taille de l’écran et les mêmes limites en
plein écran et en comparaison. Elle utilise les mêmes identifiants
d’ouvrages et les mêmes scénarios que les fiches et les rapports.

## Données et limites visibles

Le réseau de référence chargé contient 36 postes et 48 lignes. Le jeu pédagogique
à 5 postes est identifié dans l’en-tête de son instance. Les métadonnées
coordonnées/tension/code proviennent du référentiel. La date d’accueil conseillée
provient du premier chantier prévisionnel situé dans une couverture importée.
La semaine 53 sans consommation et les valeurs absentes restent signalées.

Les sources électriques, équipements internes générés et caractéristiques
techniques sont des hypothèses configurables. Les réglages du modèle serveur
se consultent et s’exportent depuis Réglages, puis se modifient dans les JSON du
projet. Les préférences cartographiques se modifient dans l’interface.

Le PDF passe par l’impression du rapport HTML. Word, SVG, PNG et CSV se
téléchargent directement. Les détails et limites du modèle figurent dans
[LIMITES.md](../LIMITES.md), [DONNEES_ENRICHIES.md](../DONNEES_ENRICHIES.md) et
[SECOURS.md](../SECOURS.md).

## Vérification ciblée de cette reprise

Le test de métadonnées a d’abord échoué sur l’absence de `tension_kv`, puis valide
le passage des codes, tensions et coordonnées importées jusqu’aux contrats de
fiche. `pytest -q tests/test_visualisation.py tests/test_moteur.py`, le build
TypeScript/Vite, le lint et `git diff --check` contrôlent la compilation et les
contrats. Le contrôle navigateur porte sur les clics d’équipements, les pertes
simulées, les schémas des extrémités et les métadonnées de la version déployée.
