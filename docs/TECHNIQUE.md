# Documentation technique

Voir [Architecture](ARCHITECTURE.md) pour le schéma, les tables et les dossiers.
Voir [Configuration](CONFIGURATION.md) pour les variables et les fichiers JSON.

## Construction d’une situation

`backend/visualisation.py` assemble le référentiel, la couverture et les états
à la date demandée. Il applique les pertes, les consignations et les restitutions
transmises dans la requête. Le résultat alimente la carte, les fiches et les rapports.
Les anciennes routes passent par `backend/situation.py` pour utiliser le même moteur.

Les états enregistrés restent en base. Les modifications d’un scénario restent
en mémoire et dans ses paramètres d’URL. La signature d’une situation décrit ses
ouvrages indisponibles ; elle ne décrit pas à elle seule sa consommation.

## Graphe et alimentation

Le modèle utilise un `networkx.MultiGraph`. Les circuits parallèles restent des
arêtes distinctes. Les postes contiennent des jeux de barres, des disjoncteurs et
des transformateurs, selon les règles JSON ou les équipements explicites.

Un disjoncteur de ligne retire sa liaison. Un jeu de barres retire ses connexions
incidentes. Le couplage relie les deux barres s’il reste disponible. L’ouverture du
disjoncteur d’un transformateur peut interrompre la desserte locale tout en laissant
le poste traversant en HTB.

Avec des sources configurées, le moteur cherche les chemins qui les rejoignent.
Sans source, il utilise une référence stable du composant principal et renvoie
`conclusion=connectivite`. Hors couverture, il renvoie `conclusion=indeterminee`.

## Configuration N−k et test supplémentaire

`backend/contingences.py` et `frontend/src/configuration-reseau.ts` comptent les
lignes indisponibles. N signifie zéro ; N−k signifie k lignes indisponibles.
Les états de panne, perte simulée, consignation, ouverture et hors service comptent.
Les états en service et dégradé ne comptent pas. Une ligne physique ne compte qu’une
fois. Si la disponibilité est inconnue, la configuration reste indéterminée.

`moteur.analyse_n1` retire ensuite chaque ouvrage candidat encore disponible,
un par un. Les postes déjà coupés sont séparés des postes perdus après ce retrait.
`risques_nouveaux` retire les fragilités qui existent déjà dans le réseau complet.
La clé `analyse_n1` reste dans le code et les paramètres pour compatibilité.
Le moteur accepte plusieurs indisponibilités simultanées ; il ne lance pas une
recherche exhaustive de toutes les combinaisons de k pannes.

## Secours et grandeurs électriques

Le bilan simple compare la consommation hebdomadaire et la limite saisonnière :
`déficit = max(0, consommation − reprise)`. Une donnée manquante reste inconnue.
Les alternatives sont comparées séparément ; leurs capacités ne s’additionnent pas
automatiquement.

Les modules de secours ajoutent des flux, tensions et charges calculés avec des
caractéristiques créées. Ils gardent ces valeurs séparées des mesures historiques.
Voir [Secours](SECOURS.md) et [Données enrichies](DONNEES_ENRICHIES.md) pour les
méthodes et leurs limites.

## Imports et contrôle du planning

Le classeur est validé avant son chargement transactionnel. Le planning CSV/XLSX
passe par un aperçu, puis un import explicite des lignes sans erreur. Les doublons
identiques ne sont pas recréés. Les imports concurrents utilisent un verrou
transactionnel PostgreSQL.

Le contrôle `/travaux/controle` travaille aux changements d’état et aux limites de
couverture. Il distingue les intervalles non évalués de l’absence de vigilance.
Les analyses communes à plusieurs lignes d’un même fichier ne sont calculées
qu’une fois par instant. Les messages par ligne sont limités et un résumé signale
les autres périodes à examiner.

## Rapports et dessins

`rapport.py` prépare les données des tableaux pour HTML et Word. `sous_schemas.py`
dessine les postes pour les formats SVG et PNG. La carte et les sous-schémas des
exports viennent de la situation calculée, pas d’une capture du navigateur.
La heatmap et le fond de tuiles ne sont donc pas repris comme capture dans ces images.

`presentation.py` produit un manifeste JSON. Le navigateur l’utilise pour l’aperçu
et pour générer le PowerPoint. Les tableaux et graphiques sont éditables ; les
cartes et sous-schémas sont des images. Les dates, rubriques et simulations restent
les mêmes dans les deux sorties.

## Persistance et caches

Les annotations, les constats et leurs pièces jointes sont en PostgreSQL. Le nom
d’auteur est déclaratif. Les importations HTTP invalident les caches de situation.
Après un chargement ou une modification en ligne de commande, redémarrer l’API.
Les préférences de carte restent dans le stockage local du navigateur.

## Contrôles

Les textes HTML sont échappés et les valeurs SQL sont passées en paramètres.
Les fichiers privés sont exclus du contexte Docker. L’API tourne avec un utilisateur
non privilégié. Ces mesures ne remplacent pas une authentification : l’installation
sur un serveur doit ajouter un contrôle d’accès externe.

Les commandes de test et la procédure sur une base isolée sont dans
[Vérification](VERIFICATION.md). Les contrats complets sont exposés dans `/docs`
et `/openapi.json` sur le serveur démarré.
