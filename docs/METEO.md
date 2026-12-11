# Carte météo synchronisée

Dans **Réseau → Couches**, activer **Météo · températures à la date du réseau**.
La couche affiche un champ de température sur terre et en mer, des isothermes chiffrées, les côtes et les villes. Elle suit l’heure de chaque scénario et la relecture. L’échelle reste fixe de −36 à 50 °C ; les couleurs dépendent des valeurs de la date, sans réchauffement artificiel pour reproduire une image estivale.

## Données

Le service utilise [Open-Meteo](https://open-meteo.com/) :

- [Archives de prévisions ICON-EU de DWD](https://open-meteo.com/en/docs/historical-forecast-api) à partir du 24 novembre 2022 ; modèle natif d’environ 7 km, échantillonné sur notre grille.
- [Réanalyses ERA5](https://open-meteo.com/en/docs/historical-weather-api) pour les dates plus anciennes, à partir de 1940.
- [Prévisions à court terme](https://open-meteo.com/en/docs) pour les jours récents et futurs disponibles, jusqu’à 16 jours. Les échéances lointaines, notamment les dates de 2027 actuellement hors horizon, restent sans champ météo.

La grille compte 252 points. Elle est resserrée sur la Corse et étendue en mer pour couvrir la carte. Les valeurs sont interpolées géographiquement entre les quatre points voisins ; les aplats de 1 °C et les isothermes sont construits depuis ce même champ. Les trous de données restent vides. Les températures proviennent de modèles : elles ne sont pas des mesures effectuées à chaque pixel.

La requête horaire commune charge `temperature_2m`, `wind_gusts_10m` et
`weather_code`. La carte continue à représenter la température ; les rafales et
le code météo alimentent aussi le calcul des [solutions de secours](SECOURS.md).
La disponibilité peut varier selon la variable et le modèle. En particulier,
les [réanalyses ERA5](https://open-meteo.com/en/docs/historical-weather-api)
ne fournissent pas l’estimation des orages : l’indicateur correspondant reste
inconnu, même si une température est disponible.

Les positions des 18 villes proviennent du champ `mairie` de l’API Découpage administratif des départements 2A et 2B, consultée le 11 décembre 2026. Elles sont conservées dans `frontend/src/villes-meteo.ts`.

## Utilisation et interactions

- **Tracé HTB** masque ou montre les traits électriques ; les postes, les zones de clic des lignes et les popups restent disponibles.
- Cliquer sur un ouvrage ouvre ses informations et un accès à sa fiche. En météo, le schéma interne d’un poste ne se déploie pas sur la carte.
- **Vue Corse** recadre l’île.
- Le contrôle météo, replié par défaut, donne accès à l’heure effectivement utilisée, aux commandes, aux sources et à la méthode.
- Chaque panneau A/B utilise sa propre heure. Les couleurs météo ne modifient pas les calculs électriques.

## Météo des secours

Les secours réutilisent la même grille, l’heure du scénario, le modèle et la
journée en cache que la carte. Chaque ligne reçoit les conditions au milieu
de ses deux postes ; le panneau de secours affiche celles du poste ciblé.
Température et rafales sont interpolées entre les points voisins avec la même
règle que le champ de température. Le code météo, qui décrit une catégorie,
est pris au point de grille le plus proche, sans interpolation des codes.

Le modèle de fragilité utilise ces conditions horaires avec ses coefficients
journaliers indicatifs. Il distingue les portions aériennes et souterraines,
puis compare le risque en MW avant et après chaque plan. Une donnée pertinente
absente ou une date hors horizon rend l’estimation inconnue ; aucun profil de
démonstration, relevé quotidien importé ni climatologie ne remplace cette donnée.
La carte peut donc montrer une température alors que le risque des secours
reste inconnu faute de rafales ou d’information sur les phénomènes météo.

## Service, cache et relecture

`GET /meteo/horaire?jour=AAAA-MM-JJ` retourne une journée horaire Europe/Paris. Les requêtes fournisseur se font en UTC puis sont recalées sur les 23, 24 ou 25 heures du jour local. Une heure inexistante ne reçoit pas une température voisine.

Le navigateur charge une journée et sélectionne l’heure correspondante à chaque pas de lecture. Les deux cartes et les secours partagent le cache serveur de 32 journées : sept jours pour les archives, trente minutes pour les prévisions. Un échec est mis en cache une minute. Une ancienne grille est masquée immédiatement quand la journée ou l’heure ne correspond plus. Le calcul des secours ne réutilise pas non plus une autre heure en cas de donnée absente.

Le fournisseur reçoit uniquement les coordonnées de la grille publique, sans identifiant de poste, état du réseau ni scénario. L’ancienne route `/meteo/actuelle` reste compatible avec la première carte actuelle.

## Conditions et vérification

Le service gratuit Open-Meteo est destiné aux usages non commerciaux, avec attribution et quotas ; voir ses [conditions](https://open-meteo.com/en/terms) et [tarifs](https://open-meteo.com/en/pricing). Le cache limite les demandes, mais parcourir de nombreuses journées distinctes consomme le quota du fournisseur. Une connexion Internet est nécessaire au premier chargement. Les exports réseau ne capturent pas la météo.

Tests : `tests/test_meteo_horaire.py`, `tests/test_secours_meteo.py`, `tests/test_meteo.py`, `frontend/tests/meteo-horaire.test.mjs`, `frontend/tests/impact-meteo-secours.test.mjs`, `frontend/tests/meteo.test.mjs`, `frontend/tests/isothermes.test.mjs`.

Vérifications navigateur avec les vraies réponses : archive horaire, champ et isothermes, villes, clics sur postes/lignes et ouverture de fiche, relecture, comparaison A/B, absence de météo future, mobile et absence de traits blancs résiduels.
