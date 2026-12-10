# Analyse causale : « Pourquoi cette situation est à risque ? Que changer ? »

Onglet **« Pourquoi ? Analyse causale »** du dossier sous la carte. On l'ouvre aussi avec le bouton **« Pourquoi ? »** à
côté de l'état de la situation (quand elle est orange ou rouge), ou depuis la colonne de gauche.

Code : `backend/causal.py`. Tests : `tests/test_causal.py`. Routes : `GET /causalite` et `GET /causalite/periode`.

## L'idée

La plupart des « IA explicables » expliquent un modèle appris à partir de données, donc des corrélations. Ici, on a mieux
qu'un modèle appris : **le moteur du réseau est un modèle causal exact**. On peut lui demander « et si cette ligne était
en service ? » et il donne la vraie réponse. C'est une intervention au sens de Pearl, notée do(ligne = en service).

L'analyse pose donc au moteur toutes les questions « et si ? » utiles, puis résume les réponses avec des outils
reconnus : valeurs de Shapley, indices d'interaction, causes réelles de Halpern et Pearl, explications contrefactuelles.
Il n'y a rien à entraîner, aucune boîte noire, et la même situation donne toujours la même réponse.

## Ce que fait le calcul, pas à pas

**1. Le jeu.** Les « joueurs » sont les ouvrages indisponibles à la date regardée : chantiers, consignations simulées,
pannes, pertes simulées. Pour chaque groupe S de joueurs, le moteur simule le réseau où *seuls* les ouvrages de S sont
indisponibles. Il mesure alors le risque v(S), au choix :

| Risque mesuré | Définition |
|---|---|
| Charge à risque (MW) | consommation des postes coupés + des postes exposés N-1 |
| Charge coupée (MW) | consommation des postes sans alimentation |
| Déficit de secours (MW) | ce que les secours ne reprendraient pas, sur ces postes |
| Postes à risque, coupés, exposés N-1 | nombre de postes |

Avec n ouvrages, il y a 2ⁿ groupes à simuler. Avec 3 ouvrages indisponibles, cela fait 8 simulations ; avec 11, cela
fait 2 048 simulations, en environ 4 secondes. Au-delà de 11, on passe à une estimation (voir 7).

**2. La part de chaque ouvrage (valeur de Shapley, prix Nobel d'économie 2012).** On imagine que les ouvrages deviennent
indisponibles un par un. À l'arrivée de chacun, on note de combien le risque augmente. On recommence pour tous les ordres
d'arrivée possibles, et la part d'un ouvrage est la moyenne de ces augmentations.

C'est la seule façon de répartir qui respecte quatre règles :
- les parts font exactement le risque total ;
- deux ouvrages au rôle identique ont la même part ;
- un ouvrage sans effet a une part nulle ;
- les parts s'additionnent d'une mesure à l'autre.

**3. Les effets de cumul (indice d'interaction de Shapley).** Pour deux ouvrages A et B, on regarde ce qu'ils font
ensemble par rapport à la somme de ce qu'ils font séparément.
- **Cumul** (positif) : c'est leur combinaison qui crée le risque. C'est le cas typique du N-1 : chaque ligne seule ne
  coupe rien, les deux ensemble isolent un poste.
- **Redondance** (négatif) : l'un ou l'autre suffit à créer le même risque.

**4. Les causes réelles (Halpern et Pearl, 2005).**
- Un *ensemble suffisant minimal* est un plus petit groupe d'ouvrages qui, seuls indisponibles, suffit à créer le risque.
  Un ouvrage qui appartient à l'un de ces groupes est une **cause réelle**.
- Un ouvrage dont le seul retour en service supprime tout le risque est une **cause nécessaire** (test « sans lui, pas de
  risque »).
- Les autres ouvrages **aggravent** le risque, le **réduisent**, ou sont **sans effet**.

**5. Que changer ? (explication contrefactuelle, Wachter et al. 2017).** Parmi les ouvrages qu'on peut décaler (chantiers
et simulations, pas les pannes), on cherche le plus petit ensemble à remettre en service pour atteindre l'un de deux
objectifs :
- « plus aucun poste coupé » ;
- « plus aucun risque ».

Le bouton **« Appliquer sur la carte »** simule ce décalage : la carte et la frise se mettent à jour. Une courbe montre
aussi le risque restant avec 1, 2, 3… chantiers décalés, en prenant à chaque fois le meilleur choix. Pour chaque chantier
responsable, on peut enfin **chercher un autre créneau**, de 30 jours avant à 60 jours après la date, avec la recherche
de la page Travaux.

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

L'analyse donne aussi les paires d'ouvrages dont le cumul a coûté le plus.

**Au-delà de 11 ouvrages indisponibles**, on tire 300 ordres d'arrivée au hasard, chacun suivi de son ordre inverse, avec
une graine fixe. On donne alors l'erreur type à côté de chaque part (« ± »). Un test vérifie que cette estimation
retombe sur le calcul exact.

## Exemple réel (prévisionnel, 01/03/2027 08:00)

Trois chantiers sont en cours. Charge à risque : 17,6 MW.
- Poste27-Poste30 : 54 % (+9,4 MW). Cause réelle de l'exposition N-1 de Poste30.
- Poste44-Poste28 : 46 % (+8,2 MW). Cause réelle de la coupure de Poste28.
- Poste16-Poste25_A : sans effet.
- Correction minimale : décaler les deux premiers. Une fois appliquée sur la carte, la situation repasse au vert.

## Ce que l'analyse ne fait pas

- Elle explique le risque **calculé par le moteur** (connexité, N-1, secours). Elle hérite donc de ses hypothèses, en
  particulier de l'architecture interne des postes, qui est générée.
- Le « recours » remet des chantiers en service dans la simulation. Il ne dit pas si ce décalage est possible du point de
  vue des équipes ou des contrats : c'est à l'exploitant d'en juger.
