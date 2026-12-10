# Exigences du défi EDF et réalisation

La liste ci-dessous reprend les 89 points fournis. Le cahier des charges et la notice sont des sources fonctionnelles ; leurs demandes administratives ou de communication ne sont pas des actions autorisées dans ce travail.

Le terme « réalisé » désigne la fonctionnalité du prototype avec les données disponibles ou le jeu fictif. Les limites métier et les données manquantes sont explicitement décrites ; aucun résultat n’est certifié pour une exploitation réelle.

## Points 1 à 11

Carte Leaflet, postes WGS84, segments, circuits A/B, étiquettes, couches, équipements, annotations et sélection.

Implémentation : `frontend/src/composants/CarteReseau.tsx ; frontend/src/pages/EspaceReseau.tsx ; frontend/src/composants/Details.tsx`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 1 | Afficher le réseau HTB corse sur une carte. | Réalisé dans le prototype. |
| 2 | Positionner les postes avec leurs coordonnées géographiques. | Réalisé dans le prototype. |
| 3 | Représenter les lignes reliant les postes. | Réalisé dans le prototype. |
| 4 | Afficher les noms des postes et des lignes. | Réalisé dans le prototype. |
| 5 | Conserver la distinction entre circuits parallèles _A et _B. | Réalisé dans le prototype. |
| 6 | Proposer plusieurs couches d’affichage. | Réalisé dans le prototype. |
| 7 | Afficher ou masquer la couche des transformateurs. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 8 | Distinguer visuellement les équipements disponibles, consignés et indisponibles. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 9 | Représenter les états particuliers : dégradations et annotations. | Réalisé : annotations saisies par les utilisateurs (table `annotations`, `/annotations`), ligne dégradée en sarcelle tiret-point, bulle 💬, fiches, rapports et CSV. |
| 10 | Permettre la sélection d’un ouvrage. | Réalisé dans le prototype. |
| 11 | Consulter les informations de l’ouvrage sélectionné. | Réalisé dans le prototype. |

## Points 12 à 19

Sélecteur date/heure, périodes couvertes, navigation et comparaison ; lignes ouvertes et N-1 sur la situation simultanée.

Implémentation : `backend/main.py ; backend/situation.py ; frontend/src/composants/Frise.tsx`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 12 | Choisir une date et une heure. | Réalisé dans le prototype. |
| 13 | Reconstituer l’état passé du réseau depuis la base historique. | Réalisé dans le prototype. |
| 14 | Afficher les lignes ouvertes à l’instant sélectionné. | Réalisé dans le prototype. |
| 15 | Afficher une situation future depuis le planning des travaux. | Réalisé dans le prototype. |
| 16 | Naviguer entre situations historiques et prévisionnelles. | Réalisé dans le prototype. |
| 17 | Prendre en compte les dates de début et de fin des indisponibilités. | Réalisé dans le prototype. |
| 18 | Identifier les travaux simultanés. | Réalisé dans le prototype. |
| 19 | Identifier les risques associés aux indisponibilités simultanées. | Réalisé dans le prototype. |

## Points 20 à 27

Consignations multiples datées de lignes et équipements configurés ; recalcul éphémère immédiat.

Implémentation : `GET /situation?fictifs=…&pertes=… ; frontend/src/composants/Details.tsx ; tests/test_situation.py`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 20 | Consigner virtuellement une ligne HTB. | Réalisé dans le prototype. |
| 21 | Consigner virtuellement plusieurs lignes. | Réalisé dans le prototype. |
| 22 | Simuler l’indisponibilité d’un disjoncteur de transformateur. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 23 | Simuler l’indisponibilité d’un disjoncteur de ligne. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 24 | Simuler l’indisponibilité d’un jeu de barres 90 kV. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 25 | Ajouter une consignation fictive à une situation datée. | Réalisé dans le prototype. |
| 26 | Actualiser la représentation du réseau après modification. | Réalisé dans le prototype. |
| 27 | Recalculer les conséquences de la configuration simulée. | Réalisé dans le prototype. |

## Points 28 à 34

Chemins restants et perte de chaque ouvrage disponible ; postes isolés/menacés et contingences détaillées. Capacités de secours exploitées lorsqu’elles sont fournies.

Implémentation : `backend/moteur.py ; backend/situation.py ; tests/test_moteur.py ; tests/test_situation.py`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 28 | Identifier les chemins d’alimentation restant disponibles après consignation. | Réalisé en connectivité ; sources configurables, pas de calcul de flux. |
| 29 | Simuler la perte supplémentaire d’un autre ouvrage. | Réalisé dans le prototype. |
| 30 | Détecter les postes susceptibles de perdre leur alimentation. | Réalisé en connectivité ; sources configurables, pas de calcul de flux. |
| 31 | Identifier les équipements concernés. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 32 | Afficher les alertes sur la carte. | Réalisé dans le prototype. |
| 33 | Mettre visuellement en évidence les postes menacés. | Réalisé dans le prototype. |
| 34 | Prendre en compte les capacités et possibilités de secours lorsque les données nécessaires sont disponibles. | Réalisé en connectivité ; sources configurables, pas de calcul de flux. |

## Points 35 à 41

Contraintes associées aux lignes, activation dynamique, popups, sous-schémas et descriptions des alertes.

Implémentation : `backend/situation.py ; backend/rapport.py ; frontend/src/pages/EspaceReseau.tsx ; frontend/src/composants/Details.tsx`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 35 | Associer les contraintes textuelles à chaque ligne. | Réalisé dans le prototype. |
| 36 | Afficher les contraintes correspondant à une ligne ouverte ou consignée. | Réalisé dans le prototype. |
| 37 | Actualiser dynamiquement les contraintes selon la configuration. | Réalisé dans le prototype. |
| 38 | Présenter les limitations et autres impacts sur le réseau. | Réalisé dans le prototype. |
| 39 | Afficher les contraintes dans des fenêtres contextuelles. | Réalisé dans le prototype. |
| 40 | Compléter les explications par des sous-schémas des postes concernés. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 41 | Afficher les descriptions des alertes. | Réalisé dans le prototype. |

## Points 42 à 49

Semaine ISO et saison configurable, comparaison consommation/reprise, statut et déficit, bilan de secours complémentaire à valider.

Implémentation : `backend/situation.py ; tests/test_situation.py`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 42 | Exploiter les consommations prévisionnelles des postes sources. | Réalisé dans le prototype. |
| 43 | Sélectionner la consommation correspondant à la semaine de la consignation. | Réalisé dans le prototype. |
| 44 | Exploiter les capacités de reprise en secours. | Réalisé à partir des limites disponibles ; bilan théorique, ressources partagées non modélisées. |
| 45 | Prendre en compte les limites saisonnières été/hiver. | Réalisé à partir des limites disponibles ; bilan théorique, ressources partagées non modélisées. |
| 46 | Comparer la consommation du poste menacé à sa capacité de reprise. | Réalisé à partir des limites disponibles ; bilan théorique, ressources partagées non modélisées. |
| 47 | Signaler un secours insuffisant ou partiel. | Réalisé à partir des limites disponibles ; bilan théorique, ressources partagées non modélisées. |
| 48 | Calculer le déficit de reprise. | Réalisé à partir des limites disponibles ; bilan théorique, ressources partagées non modélisées. |
| 49 | Proposer des scénarios de secours — bonus explicitement cité dans la notice. | Réalisé à partir des limites disponibles ; bilan théorique, ressources partagées non modélisées. |

## Points 50 à 54

Transits historiques à l’heure sélectionnée sans extrapolation ; comparaison des états et surlignage des différences.

Implémentation : `backend/situation.py ; backend/main.py ; frontend/src/pages/EspaceReseau.tsx`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 50 | Exploiter l’historique des puissances transitant sur les lignes. | Réalisé dans le prototype. |
| 51 | Afficher les transits dans une couche complémentaire. | Réalisé dans le prototype. |
| 52 | Afficher les valeurs correspondant à la date et à l’heure choisies. | Réalisé dans le prototype. |
| 53 | Comparer rapidement deux états du réseau. | Réalisé dans le prototype. |
| 54 | Rendre visibles les différences de disponibilité et de configuration entre ces états. | Réalisé dans le prototype. |

## Points 55 à 63

Schéma SVG, conversion PNG dans le navigateur et rapport HTML autonome imprimable en PDF pour passé, futur et simulations ; contraintes, sous-schémas, états, mesures et alertes.

Implémentation : `backend/rapport.py ; GET /rapport ; GET /export/carte ; tests/test_api.py`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 55 | Exporter le schéma dans un format graphique vectoriel. | Réalisé dans le prototype. |
| 56 | Exporter le schéma dans un format graphique non vectoriel. | Réalisé dans le prototype. |
| 57 | Générer un document contenant le schéma du réseau pour une date donnée. | Réalisé en HTML autonome, imprimable en PDF ; Word disponible via la nouvelle interface ; PPTX non généré. |
| 58 | Inclure les contraintes affichées dans ce document. | Réalisé dans le prototype. |
| 59 | Inclure les sous-schémas associés. | Réalisé pour les équipements configurés ; topologie interne simplifiée, démonstration fictive. |
| 60 | Générer un rapport historique contenant l’état du réseau, les lignes ouvertes et les transits. | Réalisé en HTML autonome, imprimable en PDF ; Word disponible via la nouvelle interface ; PPTX non généré. |
| 61 | Générer un rapport pour une situation future de travaux. | Réalisé en HTML autonome, imprimable en PDF ; Word disponible via la nouvelle interface ; PPTX non généré. |
| 62 | Générer un rapport pour une simulation de consignation. | Réalisé en HTML autonome, imprimable en PDF ; Word disponible via la nouvelle interface ; PPTX non généré. |
| 63 | Inclure les alertes et leur description dans les rapports futurs ou simulés. | Réalisé en HTML autonome, imprimable en PDF ; Word disponible via la nouvelle interface ; PPTX non généré. |

## Points 64 à 74

Import transactionnel des huit feuilles : référentiels, intervalles, événements validés, mesures et matrice hebdomadaire.

Implémentation : `ingestion/importer_edf.py ; docker/schema_edf.sql ; tests/test_import.py`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 64 | Importer le référentiel des postes et leurs coordonnées. | Réalisé dans le prototype. |
| 65 | Importer le référentiel des lignes. | Réalisé dans le prototype. |
| 66 | Construire les connexions entre les postes à partir des noms de lignes. | Réalisé dans le prototype. |
| 67 | Importer les disponibilités historiques horaires. | Réalisé dans le prototype. |
| 68 | Importer les disponibilités prévisionnelles horaires. | Réalisé dans le prototype. |
| 69 | Importer les événements prévisionnels : ouvrage, début, fin et durée. | Réalisé dans le prototype. |
| 70 | Vérifier la cohérence entre événements, durées et disponibilités horaires. | Réalisé dans le prototype. |
| 71 | Importer les historiques de puissance. | Réalisé dans le prototype. |
| 72 | Importer les contraintes textuelles liées aux lignes. | Réalisé dans le prototype. |
| 73 | Restructurer la matrice des consommations hebdomadaires et limites de reprise. | Réalisé dans le prototype. |
| 74 | Relier les huit feuilles avec les identifiants des postes et des lignes. | Réalisé dans le prototype. |

## Points 75 à 89

React/FastAPI, exécution locale et Linux, paramètres JSON/env, scripts, jeu fictif, installation, architecture, limites et démonstration de cinq minutes.

Implémentation : `README.md ; docs/TECHNIQUE.md ; docs/LIMITES.md ; docs/DEMONSTRATION.md ; scripts/ ; Dockerfile`.

| N° | Exigence | Couverture et réserves |
| --- | --- | --- |
| 75 | Fournir une application web légère pour écran PC. | Réalisé dans le prototype. |
| 76 | Permettre une utilisation locale ou un déploiement sur serveur Linux. | Réalisé dans le prototype. |
| 77 | Fournir un paramétrage personnalisable et évolutif sans modifier le code source. | Réalisé dans le prototype. |
| 78 | Livrer un code structuré, clair et réutilisable. | Réalisé dans le prototype. |
| 79 | Déposer le code dans Git. | Dépôt Git existant ; modifications sur la branche dev. Aucun push demandé. |
| 80 | Fournir une documentation technique complète. | Réalisé dans le prototype. |
| 81 | Fournir les scripts de paramétrage. | Réalisé dans le prototype. |
| 82 | Fournir les scripts de création de la base. | Réalisé dans le prototype. |
| 83 | Fournir les scripts d’import des données. | Réalisé dans le prototype. |
| 84 | Fournir un jeu de démonstration anonymisé. | Réalisé dans le prototype. |
| 85 | N’inclure que des données anonymisées et des contraintes fictives dans le dépôt livré. | Nouveaux jeux et contraintes fictifs uniquement. Classeur externe exclu ; alias privé conservé hors Git, à valider. |
| 86 | Fournir un README d’installation. | Réalisé dans le prototype. |
| 87 | Fournir un schéma d’architecture. | Réalisé dans le prototype. |
| 88 | Fournir une liste explicite des limites du prototype. | Réalisé dans le prototype. |
| 89 | Préparer une démonstration fonctionnelle de cinq minutes. | Réalisé dans le prototype. |

## Critères complémentaires

Interface PC adaptative, sélection et comparaison sans rechargement complet, simulation sans écriture, exports autonomes, paramètres hors code. Fond cartographique OpenStreetMap avec attribution ; aucune autre donnée open data ajoutée. Pas de connexion à un SI d’exploitation ni d’application mobile native, conformément au périmètre du prototype.
