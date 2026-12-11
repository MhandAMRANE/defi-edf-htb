# Couche météo synchronisée — plan

Objectif : étendre la carte de température existante avec des données horaires Open-Meteo alignées sur chaque scénario et sa relecture. Périmètre : températures, couches cartographiques, archives et prévisions disponibles ; aucune modification des états électriques ni de la météo métier importée.

1. Ajouter un service journalier horaire et une route /meteo/horaire. Réutiliser la grille géographique existante, choisir archives ou prévisions selon le jour, valider les valeurs, mettre les jours en cache et signaler les dates indisponibles. Preuve : pytest tests/test_meteo_horaire.py. Vérification du code avant intégration.
2. Adapter CarteTemperature à la date du scénario ; charger une journée et sélectionner son heure sans requête par pas de relecture. Masquer toute image d’une ancienne date et afficher heure/source/indisponibilité. Garder fond OSM et clics sur le réseau. Preuve : tests de sélection horaire et npm --prefix frontend run build/lint/test. Vérification visuelle avant livraison.
3. Vérifier archives réelles, changement d’heure et de jour, comparaison A/B, lecture, zoom et absence de données futures. Documenter le fournisseur, attribution, quotas et limites. Preuve : requête réelle et parcours Chrome dans la prévisualisation locale.

État : étapes 1 à 3 terminées et vérifiées. Archives réelles, changements d’heure, relecture et A/B validés ; clics sur postes et lignes, ouverture des bonnes fiches, popup au-dessus de la légende et mobile vérifiés dans Chrome.

Révision issue de la demande visuelle : modèle ICON-EU pour les archives disponibles, grille de 252 points étendue en mer, palette complète, isothermes chiffrées, villes officielles et pied de carte. Le tracé HTB est facultatif ; les clics restent actifs. Les gros traits blancs de bordure et le déploiement des schémas sont exclus de la vue météo.
