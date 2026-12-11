# Modes d'affichage de la carte

Le mode par défaut affiche **l'état du réseau** : consignations, pannes, lignes critiques et postes menacés
(perte supplémentaire). Le menu « Afficher sur la carte », dans la barre d'outils à côté de « Couches et fond de carte », propose
d'autres lectures. Quand un mode est actif, le menu l'indique en couleur (« Affichage : … »). Il s'applique aux
deux cartes d'une comparaison. « Revenir à l'état du réseau » remet la vue de base.

## Lignes

| Mode | Ce qui est montré |
|---|---|
| État (par défaut) | consignations, pannes, lignes critiques après une perte supplémentaire |
| Charge | puissance transitée / capacité de la saison, en % ; orange au-delà de 80 %, rouge au-delà de 100 % |
| Transit calculé | puissance active transitée, en MW |
| Courant | intensité, en A (la fenêtre de la ligne donne aussi l'intensité admissible) |
| Aérien / souterrain | type de pose de la ligne |

Pour la charge, le transit et le courant, la couleur va du bleu clair au bleu foncé et l'épaisseur augmente avec
la valeur : on ne dépend pas de la couleur seule. Le transit mesuré (historique 2025) reste dans « Couches et fond de carte › Transits historiques ».
**Une ligne hors service garde toujours son dessin d'état**
(bleu tireté pour une consignation, rouge pour une panne…) : les consignations restent visibles dans tous les modes.

## Postes

| Mode | Ce qui est montré |
|---|---|
| État (par défaut) | alimenté, menacé (perte supplémentaire), sans alimentation |
| Tension | tension calculée : bleu en dessous de 90 kV, gris autour, rouge au-dessus |
| Consommation | disque dont la surface suit la consommation (MW) |
| Production | disque dont la surface suit la production injectée (MW) |

**Filtre** : « Ne montrer que les postes producteurs / à plusieurs jeux de barres / à 3 transformateurs ou plus ».
Les cases se cumulent ; les postes non retenus sont estompés.

Un clic sur une ligne affiche ses valeurs (MW, A, % de charge, pose, longueur). Le survol d'un poste affiche sa
tension, sa production, ses transformateurs et ses jeux de barres.

## D'où viennent les valeurs

Elles sont **calculées** par l'écoulement de charge (route `GET /grandeurs`, module `backend/grandeurs.py`), pas
mesurées :

- consommation de la semaine ;
- production répartie sur les sites publics de l'île ;
- caractéristiques des lignes de `config/secours.json`, ou des valeurs par défaut.

La simulation affichée est prise en compte (consignations simulées, pertes, plan appliqué). Sous la légende, une
ligne résume la production, la consommation, les pertes, la plage de tension et la charge maximale.

L'architecture interne des postes (transformateurs, jeux de barres) est générée par hypothèse : le filtre
correspondant suit cette hypothèse.
