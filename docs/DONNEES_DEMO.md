# Données synthétiques de démonstration

Le jeu `demo/reseau.json` permet d'exercer les écrans sans classeur EDF. Les cinq
postes, les six lignes, les coordonnées schématiques, les tensions, les
consommations, les transits, les secours, les contraintes et tous les événements
sont inventés. Les positions servent à la mise en page de la carte ; elles ne
désignent aucun ouvrage réel. Le jeu ne décrit pas le réseau électrique corse.

## Référence publique et attribution

Le benchmark public [MATPOWER `case9`](https://github.com/MATPOWER/matpower/blob/master/data/case9.m),
consulté le 10 décembre 2026, fournit un repère d'échelle : base de 100 MVA et
charges actives de 90, 100 et 125 MW. Le fichier attribue l'origine du cas à
J. H. Chow, *Time-Scale Modeling of Dynamic Networks with Applications to Power
Systems*, 1982, p. 70, et cite des travaux EPRI antérieurs.

Les consommations de notre petite démonstration sont choisies à une échelle plus
faible, de quelques dizaines de MW. Cette comparaison porte sur les ordres de
grandeur ; elle ne fournit aucune correspondance entre les nœuds, lignes ou mesures
des deux jeux. Aucun calcul MATPOWER n'est exécuté pour produire nos profils.

La [licence officielle MATPOWER](https://github.com/MATPOWER/matpower/blob/master/LICENSE)
précise que les fichiers de cas sont exclus de la licence BSD du logiciel. Aucun
fichier `case9.m`, code tiers, tableau complet de cas ni carte n'est distribué ici.
Les quelques valeurs de référence ci-dessus sont citées avec leur source ; les
données chargées par le projet sont notre construction synthétique.

## Contour géographique public

Le fond local `frontend/public/contour-corse.geojson` provient du jeu public
[Contours administratifs, édition 2026](https://www.data.gouv.fr/datasets/contours-administratifs),
produit par data.gouv.fr à partir notamment d'Admin Express de l'IGN et publié
sous [licence ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Cet extrait
sert uniquement de repère géographique de la Corse. Les coordonnées des postes
et les connexions électriques restent inventées ; aucune coordonnée de réseau
n'est issue de ce fond administratif. Le contour local permet de présenter le
jeu sans télécharger de tuiles pendant la démonstration.

## Contenu reproductible

| Famille | Contenu chargé |
| --- | --- |
| Référentiel | 5 postes `Poste01` à `Poste05`, 6 lignes à 90 kV, circuits A/B séparés |
| Historique | Couverture du 1er janvier 2025 inclus au 1er janvier 2026 exclu |
| Prévisionnel | Couverture du 1er janvier 2027 inclus au 1er janvier 2028 exclu |
| Événements | 12 indisponibilités historiques et 10 chantiers prévisionnels, fins exclusives |
| Transits | 52 560 valeurs : 6 lignes × 8 760 heures de 2025 |
| Consommations | 265 valeurs : 5 postes × 53 semaines ISO, en MW |
| Reprises | 5 couples de plafonds été/hiver, en MW |
| Contraintes | 12 textes commençant par « Contrainte fictive » |
| Journal | 2 entrées identifiées `demo/reseau.json`, historique et prévisionnel |
| Fichier de planning | `demo/travaux_fictifs.csv`, 2 chantiers pour l'aperçu d'import |

La topologie conserve les identifiants des tests précédents : A et B relient
`Poste01` à `Poste02`, une boucle dessert `Poste02`, `Poste03` et `Poste04`, et
`Poste05` est volontairement en antenne derrière `Poste03`. `config/demo.json`
déclare `Poste01` comme source fictive et les équipements explicites de la
démonstration. La nouvelle vue affiche ses schémas internes générés par hypothèse ;
les identifiants explicites sont reliés à leurs ouvrages par des alias validés.
`Poste03` possède un transformateur explicite et son unique disjoncteur `DJTR03` :
une consignation de ce disjoncteur suffit à perdre la desserte locale dans le modèle.

## Construction des nombres

Tout est déterministe, sans tirage aléatoire ni téléchargement pendant le chargement.
Les paramètres sont lisibles dans le JSON.

Pour une base de transit `B`, le profil horaire vaut :

```text
B × [1 + 0,16 × cos(2π × (jour_de_l_année − 15) / 365)]
  × [1 + 0,12 × cos(2π × (heure − 19) / 24)]
  × [0,92 le week-end ; 1 les autres jours]
```

Le résultat est arrondi à deux décimales. Une indisponibilité historique impose
un transit nul pendant son intervalle. Une ancre conserve exactement **13 MW sur
A le 4 janvier 2025 à 10 h**, pour les tests de compatibilité. Ces transits sont
des séries illustratives ; ils ne sont pas un calcul de flux et ne respectent pas
nécessairement un bilan électrique entre les charges et les branches. Aucune
puissance prévisionnelle n'est fabriquée pour 2027.

Pour la semaine `s`, avec `φ = π × (s − 1) / 52`, la consommation vaut :

```text
base_mw + amplitude_hiver_mw × cos(2φ) + pointe_ete_mw × sin(φ)^4
```

Le profil est arrondi à deux décimales. `Poste01` est une source sans consommation
locale dans ce jeu. Les autres profils présentent des variations saisonnières.
Le 4 janvier 2027, `Poste03` consomme **20 MW** ; sa reprise d'hiver vaut **15 MW**,
soit **5 MW** de déficit théorique. Les valeurs sont choisies pour illustrer des
secours suffisants, partiels et nuls, sans décrire de moyens réels.

Les alternatives de `Poste03` définies dans `config/demo.json` sont également
fictives : transfert HTA de **22 MW en hiver / 16 MW en été** et production mobile
de **12 MW en hiver / 9 MW en été**. Elles représentent des capacités cibles
alternatives à comparer à la charge ; leur validation électrique et leur
disponibilité simultanée ne sont pas établies.

## Charger et vérifier

La vérification ne se connecte pas à PostgreSQL :

```bash
python -m scripts.demo --verifier-seulement
python -m pytest -q demo/test_donnees_demo.py
```

Le chargement utilise la base indiquée par `DATABASE_URL` ou `POSTGRES_*` et se
fait dans une transaction. Il refuse une base contenant des postes :

```bash
python -m scripts.demo
# Pour remplacer explicitement le contenu d'une base dédiée à la démonstration :
python -m scripts.demo --remplacer
```

Le script valide les identifiants, les références, les heures, les couvertures,
les chevauchements d'événements et les puissances avant de charger les tables.
Les périodes sont stockées en heures civiles sans fuseau, avec fin exclusive.
L'année 2026 reste volontairement hors couverture pour montrer les états inconnus.

Pour les tests d'intégration API, définir `DATABASE_URL` et `TEST_DATABASE_URL`
vers la même base **jetable** : `tests/test_api.py` y recharge le jeu. Le chargement
de démonstration n'exécute pas l'importeur du classeur à huit feuilles ; il alimente
les mêmes tables à partir du JSON synthétique.

Voir le [parcours de cinq minutes](DEMONSTRATION.md). L'instance de démonstration
dédiée de cette installation est [http://localhost:8026/app/](http://localhost:8026/app/).
