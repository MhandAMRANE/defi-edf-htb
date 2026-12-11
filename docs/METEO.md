# Carte météo des températures

Dans **Réseau → Couches → Cartographie**, activer **Météo · températures**.
La Corse est alors colorée par plages de température, avec une légende en degrés
Celsius et l’heure des données. Les ouvrages restent cliquables au-dessus de la carte.

## Données et couleurs

La source est [Open-Meteo](https://open-meteo.com/en/docs), avec les températures
actuelles de l’air à 2 m issues de modèles météorologiques. La grille comporte
96 points répartis sur la Corse et ses abords. Aucune valeur fictive n’est ajoutée.

Les valeurs sont interpolées entre les quatre points voisins, puis affichées en
plages de 2 °C, découpées au contour de l’île. Les zones ne sont donc pas des mesures
prises en chaque endroit. Une cellule avec une donnée manquante reste sans couleur.

L’échelle reste fixe : bleu pour les températures basses, jaune pour les températures
douces, orange et rouge pour les températures élevées. La légende va de −10 à 40 °C.
Les températures actuelles peuvent n’occuper qu’une partie de cette échelle.

La météo garde sa propre heure, affichée en Europe/Paris avec l’année. Elle est
indépendante de la date historique ou prévisionnelle du réseau. Les couleurs météo
ne modifient pas les calculs de risque électrique.

## Fonctionnement

`GET /meteo/actuelle` retourne les axes de la grille, les températures et leur heure.
Le service ne lit pas la base du réseau. Seules les coordonnées d’une grille publique
fixe sont envoyées au fournisseur ; aucun poste ni état du réseau n’est transmis.

Le cache et l’actualisation de la page durent trente minutes. Les deux cartes A/B
partagent le cache serveur. En cas d’échec, un message remplace la couche ; le réseau
reste utilisable. Une nouvelle tentative est limitée par un cache d’erreur de cinq minutes.

Les grilles tronquées, les heures incohérentes et les données trop anciennes sont
refusées. Zéro degré reste une valeur connue ; une donnée absente ne devient pas zéro.

## Limites

Une connexion Internet est nécessaire. Le rendu reste une interpolation d’une grille,
pas une mesure locale sur chaque poste. Les exports du réseau ne capturent pas la
couche météo. Les [conditions Open-Meteo](https://open-meteo.com/en/terms) prévoient
un service gratuit pour les usages non commerciaux, dont les projets pédagogiques.

Les tests sont dans `tests/test_meteo.py` et `frontend/tests/meteo.test.mjs`.
