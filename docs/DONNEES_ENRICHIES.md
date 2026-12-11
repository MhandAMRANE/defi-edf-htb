# Données enrichies : ce qui est réel, ce qui est créé

Le classeur EDF fournit le graphe, les disponibilités, les transits, les consommations et les limites de reprise.
Il ne fournit pas le type de pose, les grandeurs électriques, le réseau HTA ni la météo. Ce document dit, pour chaque
donnée ajoutée, si elle est **trouvée** (source réelle) ou **créée** (hypothèse), et où elle se trouve.

Les résultats décrivent le réseau réel. Ils restent **en base et dans `data/` (hors Git)**. Git ne contient que
les scripts et les hypothèses.

```bash
python -m scripts.meteo_corse --telecharger   # météo réelle (≈ 35 Mo, une fois)
python -m scripts.enrichir_reseau             # caractéristiques, HTA, fragilité climatique
```

Les tables Météo-France et les probabilités mensuelles décrites ci-dessous
restent des données d’enrichissement. Les [secours](SECOURS.md) utilisent désormais
le [service horaire Open-Meteo de la carte](METEO.md), avec la même grille, la même
heure et le même modèle ; ces tables ne servent plus de repli à leur risque météo.

## Trouvé (données réelles)

| Donnée | Source | Licence | Où |
|---|---|---|---|
| Météo quotidienne 2025-2026 des stations de Corse : rafale max, Tx, Tn, pluie, orage, éclair, neige, grêle, verglas | Météo-France, [Données climatologiques de base quotidiennes](https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes), département 20 | Licence Ouverte 2.0 | table `meteo_quotidien` |
| Climatologie mensuelle 2005-2024 par station : jours de rafales ≥ 80/100/130 km/h, Tx ≥ 35 °C, pluie ≥ 50 mm, orage, neige, verglas | calculée à partir des mêmes fichiers (1950-2024) | Licence Ouverte 2.0 | table `meteo_climatologie` |
| Stations retenues : 29 (altitude ≤ 1 500 m, vent mesuré ou orages observés) | idem | | table `meteo_stations` |
| Pointe de consommation des postes, limites de reprise été/hiver, transits | classeur EDF du défi | | déjà en base ; servent à dimensionner ce qui est créé |
| Positions des centres urbains (Ajaccio, Bastia, Porto-Vecchio, Calvi) | coordonnées publiques des communes | | `config/caracteristiques_reseau.json` |

Sources cherchées mais **inutilisables aujourd'hui** :

- open data EDF Corse (lignes HTB aérien/souterrain, postes sources, HTA) : listées sur data.gouv.fr
  ([HTB aérien](https://www.data.gouv.fr/datasets/lignes-haute-tension-htb-aerien-corse-1),
  [HTB souterrain](https://data.gouv.fr/es/datasets/lignes-haute-tension-htb-souterrain-corse-1)), mais le portail
  `opendata-corse-outremer.edf.fr` redirige vers `opendata.edf.fr`, qui ne sert plus ces jeux (« no such index », 502) ;
- [Lignes et postes électriques en Corse](https://www.data.gouv.fr/en/datasets/lignes-et-postes-electriques-en-corse/)
  (data.corsica, 2018) : « Dataset not found » ;
- OpenStreetMap (Overpass) : serveurs saturés.

Elles auraient servi à caler la part de souterrain sur des kilomètres réels. Par choix d'anonymisation, on ne les
aurait de toute façon utilisées qu'en totaux, sans les rapprocher des postes.

## Créé (hypothèses réalistes)

Toutes les valeurs sont dans `config/caracteristiques_reseau.json` et `config/fragilite_climatique.json`. On peut
les modifier puis relancer `enrichir_reseau`.

| Donnée | Règle | Table |
|---|---|---|
| Tension | 90 kV (HTB Corse), 20 kV (HTA) | `caracteristiques_lignes`, `lignes.tension_kv` |
| Type de pose | souterrain si les deux postes sont en zone urbaine ou distants de moins de 1 km ; aéro-souterrain (30 % de câble) si une seule extrémité est urbaine ; aérien sinon | `caracteristiques_lignes`, `lignes.type_pose` |
| Longueur de tracé | distance à vol d'oiseau × 1,15 (aérien) ou × 1,3 (souterrain) | idem |
| Conducteur | Almélec 366 mm² pour les axes doublés et les postes les plus chargés, Almélec 228 mm² ailleurs, câble alu 800 mm² pour le souterrain | idem |
| R, X, B | valeurs usuelles par km × longueur | idem |
| Intensité et puissance admissibles été/hiver | valeurs usuelles par conducteur, la plus faible des sections de la ligne | idem ; la charge max 2025 (transit réel / capacité) reste sous 53 % |
| Transformateurs 90/20 kV | 2 par poste source ; puissance = plus petite de la gamme 20/36/40/70 MVA qui passe la pointe réelle avec un seul transformateur (20 % de surcharge) ; aucun pour les postes sans consommation (supposés d'interconnexion) | `transformateurs_postes` |
| Départs HTA | pointe réelle / 4 MW, au moins 3 | `reseau_hta_postes` |
| Liens de secours HTA | jusqu'à 3 voisins à moins de 40 km ; la limite de reprise **réelle** est répartie entre eux au prorata de la proximité ; télécommandé (15 min) à moins de 12 km, manœuvre sur place (90 min) sinon | `liens_secours_hta` |
| Taux de défaut selon la météo | aérien : 0,6 défaut/100 km/an + supplément par jour de rafales, d'orage, de neige ou de verglas ; souterrain : 0,3 défaut/100 km/an + supplément par jour de chaleur | `fragilite_lignes_mois` (défauts attendus, probabilité, cause principale, par ligne et par mois) |

Le résultat est cohérent avec les ordres de grandeur d'un réseau HTB : environ 12 défauts par an pour 800 km,
plus fréquents de juin à novembre (orages), les rafales dominant sur les lignes proches des caps.

## Limites

- Les taux de défaut ne sont pas calés sur l'historique : le classeur ne donne pas la cause des indisponibilités.
  Avec les causes, on pourrait les ajuster ligne par ligne.
- Les liens HTA servent à la reprise 20 kV des [solutions de secours](SECOURS.md) ; la fiche des postes affiche
  toujours la limite globale du classeur.
- Pour les tables de fragilité mensuelle importées, chaque ligne prend la station la plus proche de son milieu ; le relief entre les deux n'est pas pris en compte. Le calcul horaire des secours échantillonne la grille Open-Meteo au milieu des deux postes.
