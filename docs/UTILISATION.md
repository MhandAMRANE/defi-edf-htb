# Utiliser l’application

## Réseau

Choisir une date et une heure couvertes. Cliquer sur une ligne ou un poste pour
ouvrir sa fiche. La recherche permet aussi de sélectionner un ouvrage par type,
nom ou secteur. Les couches affichent les équipements, les transits et les alertes.

**Configuration des lignes** indique N, N−1, N−2, etc. Le chiffre compte les lignes
indisponibles, pas les postes coupés. Une consignation rend une ligne indisponible
sans être une panne. Une ligne dégradée reste disponible dans ce compteur.

Le test de **perte supplémentaire** retire un ouvrage encore disponible. Le
compteur **Exposés en plus** ne compte que les expositions ajoutées par la situation,
sans les fragilités déjà présentes dans le réseau complet. Le bilan détaillé et
le contrôle de Travaux incluent aussi ces fragilités structurelles.

Pour simuler, ouvrir Simulations ou les actions d’une fiche. Une consignation peut
avoir un début et une fin. La simulation ne modifie pas le planning enregistré.
Elle reste dans l’URL ; retirer l’action simulée pour revenir à la référence.

## Heatmap

Le bouton Heatmap propose deux lectures :

| Lecture | Couleurs |
| --- | --- |
| Consommation | Bleu pour une demande faible, puis cyan, jaune, orange et rouge. L’échelle reste fixe de 0 à 50 MW ; au-delà de 50 MW, la couleur est saturée. |
| Risque | Bleu pour un poste alimenté sans nouvelle menace signalée, jaune/orange pour une menace après perte supplémentaire, rouge pour un poste coupé. |

La couleur de consommation utilise la demande hebdomadaire du poste, divisée par
50 MW et bornée entre 0 et 1. La lecture de risque utilise les indices 0, 0,55 et 1.
La couche est interpolée autour des postes, dans un rayon limité. Elle ne constitue
pas une mesure en chaque point de l’île. L’aide de la heatmap détaille ce calcul.
La relecture temporelle change les valeurs avec la situation affichée.

## Comparer A et B

Chaque panneau garde sa date et ses simulations. Les cartes partagent leur cadrage.
Les raccourcis permettent de décaler B ou de permuter A et B. Un export de B reprend
le scénario B ; il ne reprend pas les simulations de A.

Le menu **Fond**, dans l’en-tête de chaque carte A / B, permet de choisir séparément
**Carte réelle · OSM**, **Météo · températures**, **Contour de la Corse** ou **Fond blanc**.
Par exemple, afficher la météo sur A et la carte réelle sur B. Les déplacements
et le zoom restent synchronisés ; chaque météo suit la date et la relecture de son
propre scénario. Les deux choix sont conservés dans le lien, y compris au rechargement.

## Travaux

Choisir une semaine du lundi au dimanche. Le tableau et le calendrier montrent
les mêmes événements. Les filtres portent sur la liste, pas sur le contrôle de
vigilance de la semaine entière.

**Examiner** ouvre le réseau de référence à la date de l’événement. Les simulations
A/B ne sont pas ajoutées à cette inspection. La semaine et les filtres restent dans
le lien de retour. Si la semaine est vide, utiliser l’accès à la première semaine
avec travaux ou choisir une autre date.

Le contrôle de vigilance distingue les périodes évaluées et les périodes sans
données. Il montre les travaux présents au moment d’une fragilité ; cette présence
ne suffit pas à démontrer leur responsabilité. Son score topologique vaut 100 sans
coupure ni exposition, 75 avec exposition et 0 avec au moins un poste déjà isolé.
Ce contrôle ne vérifie pas les surcharges électriques.

Pour charger un planning, suivre [Données et imports](DONNEES.md). Le journal
conserve les imports ; il ne permet pas encore de les annuler ni d’éditer un chantier.

### Rechercher un créneau avec la météo

Dans la fiche d’une ligne, ouvrir **Préparer un chantier**, puis choisir la
période et la durée. La recherche teste un départ à **7 h** chaque jour. Elle
présente jusqu’à cinq créneaux libres situés dans les périodes où le réseau peut
être évalué. Depuis **Analyse causale**, la recherche d’un autre créneau suit le
même classement.

La robustesse minimale du réseau pendant le chantier prime. À robustesse égale,
les créneaux dont la météo est entièrement évaluée apparaissent en premier, avec
l’indice de fragilité météo le plus faible en tête. L’interface montre les
conditions horaires au milieu de la ligne, les phénomènes qui pèsent sur l’indice
et le nombre d’heures couvertes. Une météo partielle ou hors horizon laisse
l’indice **Inconnu** et le score de robustesse disponible.

**Simuler ce créneau** lance la comparaison du réseau avant et pendant le
chantier proposé. La source et la méthode météo sont décrites dans [Carte météo
synchronisée](METEO.md).

## Rapports et présentations

Choisir la situation A ou B, les rubriques, puis le format. L’aperçu et le fichier
utilisent les mêmes rubriques et le même scénario.

| Sortie | Comment l’obtenir |
| --- | --- |
| SVG | « Exporter le schéma » : image vectorielle du réseau. |
| PNG | Même zone : image du réseau. |
| Word | Export du rapport sélectionné ou raccourci « carte et schémas ». |
| HTML | Rapport autonome à ouvrir dans le navigateur. |
| PDF | Impression du rapport HTML, puis « Enregistrer en PDF ». |
| PowerPoint | Onglet Présentation, puis « Exporter PowerPoint ». |
| CSV | État de référence enregistré à la date choisie, hors simulation. |

Le modèle **Carte et schémas** inclut la carte datée, les contraintes et les
sous-schémas des postes concernés. Les cartes de présentation sont horizontales,
avec des textes droits. Les autres exports graphiques gardent leur format prévu.

## Notes, constats et réglages

Une annotation ajoute une note datée à une ligne ou un poste. Un constat conserve
une conclusion de réunion et peut recevoir un compte rendu joint. Ces deux actions
écrivent en base, contrairement à une simulation.

Les réglages d’affichage restent dans le navigateur. Les paramètres du serveur
sont consultables dans Réglages ; leur modification passe par les fichiers JSON.

## Carte météo des températures

Dans Réseau → Couches → Cartographie, activer Météo · températures. Les zones
colorées suivent la température horaire à la date du scénario et sa relecture, sur terre et en mer.
Les villes et les isothermes chiffrées restent lisibles. Les ouvrages restent sélectionnables,
avec leurs popups et leurs fiches ; « Tracé HTB » permet de masquer seulement les traits.
Les dates météo non disponibles sont signalées ; aucune météo actuelle ne remplace une archive.
Voir [METEO.md](METEO.md) pour les modèles, la couverture et le cache.
