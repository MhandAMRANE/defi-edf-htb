# Solutions de secours

Depuis un poste coupé ou exposé, ouvrir la recherche de secours. Le modèle cherche
des actions pour rétablir l’alimentation ou réduire l’exposition à une autre perte.
Il compare des solutions et leurs délais. Il ne valide pas une manœuvre réelle.

## Recherche par le réseau 90 kV

1. Repérer les postes coupés et ceux exposés à une perte supplémentaire.
2. Retenir les ouvrages en travaux qui peuvent être restitués. Exclure les ouvrages
   en panne et ceux déclarés non restituables.
3. Essayer des combinaisons de restitutions dans les limites de `config/secours.json`.
4. Recalculer l’alimentation, les flux indicatifs, les tensions et les charges.
5. Classer les solutions selon les coupures restantes, les contraintes, le délai
   et le nombre d’actions.

Le calcul électrique utilise une résolution en courant alternatif. Il estime
les reports après perte d’une ligne avec des facteurs LODF. Les caractéristiques
électriques et une partie des productions sont créées par hypothèse : un calcul
convergé n’est pas une preuve de conformité d’exploitation.

Les équipes travaillent en parallèle dans le modèle de délai. Les durées de
restitution sont configurables par type d’ouvrage et peuvent être ajustées.
Le mode tempête reste disponible par API ; il n’est plus proposé dans l’interface.

## Impact météo avant/après

Chaque proposition HTB affiche le risque météo estimé avant et après restitution,
en MW, ainsi que son évolution. Il s’agit de la somme des probabilités de défaut
évaluées avec les conditions de l’heure sélectionnée, multipliées par la
consommation qui serait coupée par chaque défaut, sur l’ensemble du réseau
étudié. Les coefficients restent des taux journaliers indicatifs : ce calcul
n’est pas une probabilité de défaut calibrée sur une heure. Ce n’est ni une
puissance déjà coupée, ni une prévision certaine. Une réalimentation peut augmenter cet indicateur en
remettant sous alimentation des consommations auparavant coupées ; le bénéfice
électrique du plan reste affiché séparément.

Le calcul et la carte utilisent le même service horaire Open-Meteo, la même
grille, la même heure du scénario, le même modèle et le même cache serveur.
La requête commune fournit la température de l’air à 2 m (`temperature_2m`),
les rafales à 10 m (`wind_gusts_10m`) et le code météo (`weather_code`). Les
conditions sont échantillonnées au milieu des deux postes de chaque ligne ;
le panneau affiche celles du poste ciblé. Température et rafales utilisent
l’interpolation entre les points voisins, comme la température de la carte ;
le code météo est pris au point de grille le plus proche.

Les mêmes conditions horaires sont utilisées avant et après chaque plan, avec
les longueurs et les portions aériennes/souterraines renseignées du réseau.
La carte représente toujours la température ; ses couleurs ne représentent
pas le risque de défaut. Les observations et la climatologie Météo-France
importées restent disponibles comme [données enrichies](DONNEES_ENRICHIES.md),
mais ne servent plus de repli au calcul des secours. Voir [Météo](METEO.md)
pour les modèles et les dates disponibles.

- **Portions aériennes** : taux de fond et suppléments pour rafales, orage,
  neige et verglas.
- **Portions souterraines** : taux de fond et supplément pour forte chaleur
  (température de l’heure d’au moins 35 °C), sans supplément vent ou foudre.
- **Lignes mixtes** : contribution de chaque portion selon sa longueur.

Les coefficients de `config/fragilite_climatique.json` sont des hypothèses à
calibrer sur les incidents réels. Si les données nécessaires d’une ligne active
manquent, l’indicateur affiche **Inconnu**, et aucun gain météo n’est annoncé.
Il en va de même hors de l’horizon météo, notamment pour les dates de 2027
actuellement indisponibles. Une température affichable ne garantit pas la
disponibilité des autres variables : la réanalyse ERA5 ne fournit pas
l’estimation des orages nécessaire aux portions aériennes.
Un résultat nul avec des données complètes reste distinct d’un résultat inconnu.

## Recherche par le réseau 20 kV

Le poste peut rester coupé côté 90 kV et recevoir une reprise par les postes
voisins côté 20 kV. Les liaisons et leurs capacités sont des hypothèses.

Le module `hta.py` répartit la puissance disponible avec un flot maximum à coût
minimum : il cherche à reprendre le plus de MW, puis à réduire le délai.
Plusieurs postes peuvent partager les mêmes voisins. Le calcul tient compte des
marges de transformateurs et recalcule les contraintes côté 90 kV.

La reprise peut être proposée par paliers. S’il reste un déficit, le panneau
présente des pistes de délestage ou de groupes mobiles, à faire valider.
Les réglages sont dans la rubrique `hta` de `config/secours.json`.

## Origine et chemin de l’électricité

Le panneau répartit les flux calculés entre les productions, puis indique la
source principale et un chemin vers le poste. Cette lecture vient des flux et
des impédances du modèle ; elle ne décrit pas un chemin de commande imposé.

Sans sources explicites, les sites publics approximatifs de `config/secours.json`
peuvent être utilisés pour ce calcul indicatif. Leurs positions et parts sont des
hypothèses documentées, pas des mesures de production en temps réel.

## Appliquer un plan

**Appliquer ce plan** crée une simulation avant/après. Une consignation simulée
peut être retirée ; un ouvrage en travaux peut être marqué restitué dans le scénario.
Le planning enregistré n’est pas modifié.

N−k compte les lignes encore indisponibles dans le résultat. La tenue à une perte
supplémentaire est affichée séparément.

## Fichiers utiles

| Fichier | Rôle |
| --- | --- |
| `backend/secours.py` | Recherche et classement des solutions. |
| `backend/hta.py` | Répartition de la reprise côté 20 kV. |
| `backend/electrique.py` | Flux, tensions et reports indicatifs. |
| `config/secours.json` | Délais, équipes, limites et hypothèses de reprise. |
| `GET /secours` | API ; `poste` permet de centrer la recherche. |

Les protections, la stabilité et la disponibilité réelle des équipes ne sont pas
validées par ces résultats. Voir [Limites](LIMITES.md).
