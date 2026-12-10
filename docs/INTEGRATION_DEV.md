# Intégration de la nouvelle interface de `origin/dev`

Source : `fe0d9a5` (habillage EDF, espace de comparaison A/B, frise, détails et
schémas internes). Base locale : `5bbb93a` (import EDF, couverture explicite,
simulations datées, Docker et fenêtres au clic).

## Plan

1. [x] Fusionner l'historique distant et retenir la nouvelle interface. Garder
   l'API historique de simulation/import et le déploiement `/app/`. Les nouvelles
   vues utilisent `/visualisation` pour éviter de casser `/situation` et
   `POST /simulation`. Preuve : build TypeScript et tests API des deux contrats.
2. [x] Intégrer le moteur de postes détaillés, en corrigeant la couverture,
   l'ancrage des sources et les données de secours inconnues. Afficher explicitement
   les hypothèses des schémas générés. Preuve : tests unitaires et PostGIS isolé.
3. [x] Vérifier les fenêtres au clic, les détails, les scénarios partageables,
   la comparaison, les exports et l'import dans la nouvelle interface. Preuve :
   `npm --prefix frontend run build`, `npm --prefix frontend run lint` et parcours
   navigateur après reconstruction Docker. Aucune réinitialisation de la base EDF.
4. [x] Relire la fusion, enregistrer les changements, vérifier l'absence de données
   privées dans Git, puis pousser sur `origin/dev` sans réécrire l'historique.

Vérifications automatiques entre les étapes ; aucun arrêt pour validation humaine
n'est nécessaire dans le périmètre explicitement demandé. Les schémas internes
générés sont des hypothèses, pas des données supplémentaires fournies par EDF.

## Préservation des fonctions initiales

L'audit contre `5bbb93a` a relevé des fonctions conservées par les API mais non
réexposées dans la nouvelle vue. Elles sont rétablies sous `/outils` : lecture
animée et raccourcis temporels, consignations datées et équipements configurés,
comparaison détaillée, recherche de ligne, courbe de disponibilité mensuelle,
historique complet, simulation de chantier et meilleures dates, rapports initiaux
avec sous-schémas. Le CSV de référence de la version initiale est aussi accessible.
L'import des travaux et son journal restent sur `/importer`.

## Vérifications d'intégration

`pytest -q` : 56 tests réussis sur PostGIS jetable. Build TypeScript/Vite et lint
réussis sans avertissement. Docker reconstruit avec les dépendances Word/PNG.
Sur la base EDF conservée : 36 postes, 48 lignes ; situations, frise et détails
répondent via HTTP. Dans le navigateur : fenêtre au clic, conservation de la date,
comparaison A/B, simulation partageable et téléchargement Word vérifiés.
Les écrans initiaux sont rétablis par chargement différé sous `/outils`.

Fiche initiale vérifiée dans le navigateur : disponibilité mensuelle, historique complet, simulation datée et meilleures dates accessibles sous `/outils/ligne/1`.

## Unification (décembre 2026)

Les deux moteurs ont été fusionnés : il n'en reste qu'un (`backend/moteur.py`, via
`backend/situation.py`), utilisé par la carte, le planning (`backend/analyse.py`) et les rapports.
L'ancien moteur, `backend/rapports.py`, les écrans `/outils` et les adresses `/etat`,
`/comparaison`, `/analyse`, `/robustesse`, `/chemin`, `/evenements`, `/lignes`, `/statistiques`,
`/resume`, `POST /simulation`, `POST /export/rapport` et `/postes/{id}/schema` ont été retirés.
L'adresse de l'écran principal s'appelle désormais `/situation`. Les fonctions utiles des
outils ont été reprises dans la vue Réseau : lecture automatique (▶ de la frise),
disponibilité mensuelle, simulation de chantier et meilleures dates (fiche ligne).
La configuration tient dans un seul fichier, `config/parametres.json` ; les annotations
sont saisies dans l'interface et stockées en base (table `annotations`).
