> Note de version précédente. Pour installer et utiliser la version livrée, lire le [guide actuel](../README.md).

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

## Unification de l'espace Réseau

1. Fusionner dans l'interface TRK les consignations datées, la lecture temporelle,
   l'historique de ligne, la comparaison détaillée, les outils de chantier et le CSV.
   Les anciens liens redirigent vers cet espace. Vérifier le build, le lint et le
   parcours dans le navigateur.
2. Partager le multigraphe entre la vue principale, les contrats historiques, les
   créneaux de travaux et les exports. Vérifier les bornes, le N-1 et la présence
   de contraintes et de sous-schémas dans les rapports avec les tests PostGIS.
3. Charger le jeu de démonstration dans un projet Compose indépendant. Vérifier les sources
   et les références d'équipements, puis suivre le parcours de cinq minutes.
4. Reconstruire Docker, vérifier le rendu Word et relire le contenu de la branche
   destinée au jury. Les données de référence restent sur leur instance locale.

L'import et son journal restent sur `/importer`. Les chemins historiques
`/outils`, `/outils/ligne/:id` et `/outils/comparer` redirigent vers l'espace
intégré. Les contrats HTTP historiques gardent leurs identifiants et s'appuient
sur le moteur commun.
