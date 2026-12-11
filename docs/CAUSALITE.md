# Analyse causale : « Pourquoi cette situation est à risque ? Que changer ? »

Onglet **Analyse causale** du dossier sous la carte. On l'ouvre aussi avec le bouton **« Pourquoi ? »** à
côté de l'état de la situation (quand elle est orange ou rouge), ou depuis la colonne de gauche.

Code : `backend/causal.py`. Tests : `tests/test_causal.py`. Routes : `GET /causalite` et `GET /causalite/periode`.

## L'idée

Le moteur du réseau est un **modèle topologique pédagogique**. Il permet de simuler « et si cette ligne était
en service ? » puis de comparer les résultats. Ces réponses sont celles du modèle, avec ses données et ses
hypothèses ; elles ne certifient pas la sécurité physique du réseau.

L'analyse répartit le risque calculé avec les valeurs de Shapley, mesure les interactions et cherche des
corrections dans la simulation. Les ensembles suffisants minimaux et le test de nécessité ont ici une définition
opérationnelle décrite ci-dessous : ils ne constituent pas une implémentation complète de la causalité réelle de
Halpern et Pearl. Aucun apprentissage n'est nécessaire et, à entrées identiques, le résultat est reproductible.

## Ce que fait le calcul, pas à pas

**1. Le jeu.** Les « joueurs » sont les ouvrages indisponibles à la date regardée : chantiers, consignations simulées,
pannes, pertes simulées. Pour chaque groupe S de joueurs, le moteur simule le réseau où *seuls* les ouvrages de S sont
indisponibles. Il mesure alors le risque v(S), au choix :

| Risque mesuré | Définition |
|---|---|
| Charge à risque (MW) | consommation des postes coupés + des postes exposés à une perte supplémentaire |
| Charge coupée (MW) | consommation des postes sans alimentation |
| Déficit de secours (MW) | ce que les secours ne reprendraient pas, sur ces postes |
| Postes à risque, coupés, exposés à une perte supplémentaire | nombre de postes |

Avec n ouvrages, il y a 2ⁿ groupes à simuler. Avec 3 ouvrages indisponibles, cela fait 8 simulations ; avec 11, cela
fait 2 048 simulations. Au-delà de 11, on passe à une estimation (voir 7).

**2. La part de chaque ouvrage (valeur de Shapley).** On imagine que les ouvrages deviennent
indisponibles un par un. À l'arrivée de chacun, on note de combien le risque augmente. On recommence pour tous les ordres
d'arrivée possibles, et la part d'un ouvrage est la moyenne de ces augmentations.

Cette répartition respecte les règles suivantes :
- avant arrondi, les parts somment à l'écart de risque entre la situation et la référence ;
- deux ouvrages au rôle identique ont la même part ;
- un ouvrage sans effet a une part nulle ;
- les parts s'additionnent d'une mesure à l'autre.

Dans l'analyse d'une date seule, la référence est le réseau sans les indisponibilités étudiées. Si ce réseau
comporte déjà des postes coupés, leur risque reste dans la référence et n'est pas attribué aux chantiers.
Les fragilités structurelles après perte supplémentaire sont exclues par le moteur des risques nouveaux. Les valeurs affichées étant
arrondies, leur somme peut différer légèrement de l'écart affiché.

**3. Les effets de cumul (indice d'interaction de Shapley).** Pour deux ouvrages A et B, on regarde ce qu'ils font
ensemble par rapport à la somme de leurs effets séparés, en moyennant sur les autres combinaisons d'ouvrages.
- **Cumul** (positif) : leur effet combiné dépasse la somme de leurs contributions séparées dans ces contextes.
- **Recouvrement** (négatif) : leur effet combiné est inférieur à cette somme.
L'interprétation dépend de la métrique : deux circuits coupés peuvent avoir un cumul positif sur la charge coupée,
mais un recouvrement sur la charge à risque, si chaque circuit seul expose déjà les mêmes postes à une perte supplémentaire.

**4. Les causes dans ce modèle.**
- Un *ensemble suffisant minimal* est un groupe d'ouvrages qui, seuls indisponibles, suffit à créer le risque,
  et dont aucun sous-ensemble ne suffit. Ce minimum est au sens de l'inclusion, pas du nombre d'ouvrages.
  L'API nomme `cause_reelle` un ouvrage appartenant à l'un des ensembles trouvés ; l'interface le décrit comme
  membre d'un groupe suffisant minimal, selon cette définition opérationnelle.
- Un ouvrage dont le seul retour en service supprime tout le risque est une **cause nécessaire** (test « sans lui, pas de
  risque »).
- Les autres ouvrages **aggravent** le risque, le **réduisent**, ou sont **sans effet**.

**5. Que changer ? (recours contrefactuel).** Parmi les ouvrages qu'on peut décaler (chantiers
et simulations, pas les pannes), on cherche le plus petit ensemble à remettre en service pour atteindre l'un de deux
objectifs :
- « plus aucun poste coupé » ;
- « plus aucun risque ».

La recherche se fait par nombre croissant de chantiers et les solutions proposées ont le plus petit nombre
trouvé, après examen de toutes les tailles inférieures. Jusqu'à 11 joueurs, elle peut examiner toutes les tailles,
y compris plus de six décalages. Au-delà, les recours sont cherchés jusqu'à six décalages, avec un budget partagé
de 4 096 combinaisons pour les recherches de causes, de corrections et de courbe. Si ce budget ou cette taille
est atteint sans solution, le résultat annonce une **recherche incomplète**, pas une impossibilité.
Les réponses `recherche_complete`, `causes_completes` et `corrections_completes` indiquent les recherches bornées.
Pour les ensembles suffisants, le calcul peut aussi s'arrêter après avoir trouvé au moins douze ensembles.

Le bouton **« Appliquer sur la carte »** simule ce décalage : la carte et la frise se mettent à jour. Une courbe montre
aussi le risque restant avec 1, 2, 3… chantiers décalés, en prenant à chaque fois le meilleur choix. Pour chaque chantier
responsable, on peut enfin **chercher un autre créneau**, de 30 jours avant à 60 jours après la date, avec la recherche
de la page Travaux.
Un point de courbe n'est ajouté que si toutes les combinaisons de cette taille ont été examinées ;
`courbe_complete` indique si la courbe a été tronquée. Une panne observée reste non décalable, même si une
consignation simulée est superposée au même ouvrage.

**6. Pourquoi A diffère de B (contraste).** En comparaison, on part de la situation B. Les joueurs deviennent les
différences entre B et A :
- les ouvrages indisponibles en plus dans A ;
- les ouvrages rendus en service dans A ;
- le changement de consommation d'une semaine à l'autre.

Les parts expliquent l'écart de risque entre les deux dates.

**7. Sur toute l'année (responsabilité).** Pour chaque période à risque de la barre du temps, on calcule les parts de
Shapley, qu'on multiplie par la durée de la période. On obtient, par ouvrage :
- les MW·h de risque qui lui reviennent et sa part du risque de l'année ;
- les heures où il est en cause, et les heures où il est seul responsable ;
- le risque qu'on aurait évité en le décalant ;
- son pire moment, cliquable.

Les segments sont découpés aux changements d'ouvrages, aux limites de couverture, aux changements de semaine ISO
pour la consommation et aux changements de saison pour les capacités de reprise. Les durées suivent la convention
d'heures locales sans décalage UTC du prototype. Les segments hors couverture ne sont pas évalués.
`total` est le risque cumulé de la situation, `reference_total` le risque déjà présent sans les indisponibilités
étudiées et `total_attribue` leur différence. Les pourcentages du classement portent sur `total_attribue`.
Le gain par décalage ne compte que les segments de travaux ou de simulation décalable ; les segments en panne
restent indisponibles. Un ouvrage qui change de nature sur la période est marqué `mixte`, avec la liste `natures`
et l'indication `partiellement_decalable` si une partie seulement de ses segments peut être décalée.

L'analyse donne aussi les paires d'ouvrages dont le cumul a coûté le plus.

**Au-delà de 11 ouvrages indisponibles**, on tire 300 ordres d'arrivée au hasard, chacun suivi de son ordre inverse, avec
une graine fixe. On donne alors l'erreur type à côté de chaque part (« ± »). Un test vérifie que cette estimation
approche le calcul exact. L'erreur type est calculée sur les 300 moyennes de paires ordre/inverse, qui sont les
tirages indépendants ; elle ne constitue pas un intervalle de confiance.

## Exemple sur un référentiel externe anonymisé

Cet exemple ne fait pas partie du jeu de démonstration de cinq postes livré. Il sert à lire un résultat déjà obtenu ; ses nombres ne sont pas les valeurs attendues après le premier démarrage.

Situation : 01/03/2027 à 08:00.

Trois chantiers sont en cours. Charge à risque : 17,6 MW.
- Poste27-Poste30 : 54 % (+9,4 MW). Ouvrage suffisant à l’exposition après perte supplémentaire de Poste30 dans le modèle.
- Poste44-Poste28 : 46 % (+8,2 MW). Ouvrage suffisant à la coupure de Poste28 dans le modèle.
- Poste16-Poste25_A : sans effet.
- Correction minimale : décaler les deux premiers. Une fois appliquée sur la carte, la situation repasse au vert.

## Ce que l'analyse ne fait pas

- Elle explique le risque **calculé par le moteur** (connectivité, perte supplémentaire, secours). Elle hérite donc de ses hypothèses, en
  particulier de l'architecture interne des postes, qui est générée.
- Une consommation ou un déficit inconnu est actuellement compté à zéro pour les métriques en MW : préférer les
  métriques en nombre de postes lorsque les consommations manquent. Un résultat nul en MW ne prouve pas l'absence
  de postes à risque ; les objectifs de correction utilisent toujours les ensembles de postes.
- Le « recours » remet des chantiers en service dans la simulation. Il ne dit pas si ce décalage est possible du point de
  vue des équipes ou des contrats : c'est à l'exploitant d'en juger.
