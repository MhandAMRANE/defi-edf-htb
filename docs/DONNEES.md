# Données et imports

## Ce qui peut être publié

Le dépôt contient un réseau de démonstration et des contraintes inventées. Il exclut les
classeurs externes, les exports utilisateurs, les mots de passe et les réglages
privés. Les noms et les positions du jeu de démonstration ne désignent pas des ouvrages réels.
Le contour de la Corse est un fond administratif public, avec son attribution.

Avant un push, exécuter `python3 scripts/verifier_livraison.py`. Ce contrôle trouve
les fichiers privés ou volumineux courants ; il ne peut pas prouver à lui seul
qu’un texte libre est anonyme. Relire aussi les données et les pièces jointes.

## Jeu de démonstration

`demo/reseau.json` fournit 5 postes et 6 lignes. `scripts.demo` crée les séries
horaires, les consommations et les événements à partir de ce fichier.
Le chargement est déterministe. Voir [les données de démo](DONNEES_DEMO.md).

```bash
python -m scripts.demo --verifier-seulement
```

Cette commande ne se connecte pas à la base. Pour charger le jeu, suivre
[Installation](INSTALLATION.md), avec un profil et un volume dédiés.

## Classeur de référence

L’importeur `ingestion/importer_edf.py` attend huit feuilles : le référentiel des
postes, celui des lignes, les disponibilités historiques et prévisionnelles,
les événements prévisionnels, les transits historiques, les contraintes et la
matrice des consommations avec les limites de reprise.

Les noms de feuilles et de colonnes sont ceux attendus par l’importeur :

| Feuille | Colonnes ou disposition |
| --- | --- |
| `postes` | `name`, `Latitude`, `Longitude`. |
| `lignes` | `name` ; le nom décrit les deux postes et le suffixe éventuel du circuit, par exemple `Poste01-Poste02_A`. |
| `lignes_dispo_histo` | `timestamp`, puis une colonne par nom de ligne : 1 disponible, 0 indisponible. |
| `lignes_dispo_prev` | Même disposition, pour la période prévisionnelle. |
| `evenements_prev` | `name`, `outage_begin`, `outage_end`, `duration_h`. |
| `lignes_puissance_histo` | `timestamp`, puis une colonne par ligne, en MW. |
| `contraintes_texte` | `line`, `constraint number`, `texte`. |
| `contrainte_postes_antenne` | Ligne 1 : titre ; ligne 2 : limites d’hiver ; ligne 3 : limites d’été ; ligne 4 : noms des postes à partir de la deuxième colonne ; lignes suivantes : semaine ISO en première colonne et consommations en MW. |

Il vérifie les colonnes, les identifiants, les heures, les valeurs et les durées
avant d’écrire. Les séries horaires doivent être continues et sans doublon.
Les circuits parallèles `_A` et `_B` restent distincts.

```bash
python -m ingestion.importer_edf /chemin/reseau.xlsx --verifier-seulement
python -m ingestion.importer_edf /chemin/reseau.xlsx
```

Ces commandes utilisent la connexion configurée sur l’hôte. La procédure Docker
est dans Installation. L’option `--remplacer` remplace un référentiel existant :
faire une sauvegarde avant de l’utiliser. L’écriture se fait dans une transaction ;
un échec ne doit pas laisser un import partiel.

Pour un poste absent du référentiel, renseigner un complément privé avec `alias_de`
ou une position. Le fichier `config/postes_complements.json` reste vide dans Git.
Les correspondances doivent être validées avant tout calcul métier.

## Planning CSV ou Excel

Dans Travaux, ouvrir **Imports et contrôles**, puis déposer un CSV ou un XLSX.
Pour un XLSX, la première feuille est lue. Limites : 20 Mo et 2 000 lignes.

```csv
ligne;debut;fin;motif
Poste01-Poste02_B;2027-01-04 08:00;2027-01-04 18:00;Intervention de démonstration
```

`ligne` contient un nom ou un code exact. `debut` et `fin` sont des dates locales
Europe/Paris. `motif` est facultatif. Les dates numériques et les références
ambiguës sont rejetées.

1. L’aperçu vérifie le fichier sans enregistrer.
2. Les erreurs sont exclues de l’import. Les avertissements restent importables.
3. L’ajout complète le planning et ignore les doublons identiques.
4. Le remplacement supprime tous les travaux prévisionnels non commencés, même
   hors des dates du fichier. Il conserve les pannes et les travaux déjà commencés.

L’aperçu de remplacement est calculé avec le planning encore en place. Après
l’import, examiner la semaine chargée et sa vigilance.

## Dates, mesures et couverture

Les événements et simulations utilisent `[début, fin[` : la fin est exclue.
Le classeur de référence compte l’heure de fin dans sa durée ; l’importeur ajoute
une heure pour convertir cette convention.

Une disponibilité n’est connue que dans les plages importées. Une lacune ne
signifie pas « en service ». Un planning importé étend la couverture entre ses
premières et dernières bornes ; les lignes non citées sont alors supposées
disponibles. Cette hypothèse apparaît dans la situation et dans les rapports.

Les transits historiques sont des mesures à l’heure choisie. Les consommations
sont hebdomadaires. Une mesure ou une semaine manquante reste inconnue ; elle
n’est pas remplacée par la valeur d’une autre date.
