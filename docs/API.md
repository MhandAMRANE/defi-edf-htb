# API

L’API et l’application utilisent le même port. Avec les réglages de démo :

- Application : `http://localhost:8020/app/`
- Contrats et essais : `http://localhost:8020/docs`
- Schéma OpenAPI : `http://localhost:8020/openapi.json`
- Santé de la base : `http://localhost:8020/sante`

Les dates sont des heures locales Europe/Paris, par exemple `2027-01-04T10:00`.
Les intervalles ont une fin exclue. Les paramètres de date avec un décalage UTC
ne sont pas acceptés pour les situations.

## Routes principales

| Méthode et route | Usage |
| --- | --- |
| `GET /reseau`, `/lignes`, `/ouvrages` | Référentiel, géométrie et recherche. |
| `GET /periode` | Plages couvertes et date conseillée. |
| `GET /visualisation` | Situation complète pour les cartes et les fiches. |
| `GET /detail/poste`, `/detail/ligne` | Dossier d’un ouvrage. |
| `GET /frise`, `/evenements` | Évolution sur un intervalle. |
| `GET /parametres` | Hypothèses du modèle. |
| `GET /travaux/controle` | Vigilances et plages non évaluées, sur 31 jours maximum. |
| `POST /travaux/apercu` | Vérification d’un planning sans écriture. |
| `POST /travaux/importer` | Import des chantiers sans erreur. |
| `GET /imports` | Journal des imports. |
| `POST /travaux/simuler`, `GET /travaux/meilleures-dates` | Effet d’un chantier et recherche de créneaux. |
| `GET /rapport` | Rapport HTML ou Word selon `format`. |
| `GET /export/carte` | Carte SVG ou PNG. |
| `GET /export/etat` | CSV de l’état enregistré, hors simulation. |
| `POST /presentation` | Contenu des diapositives en JSON. Le navigateur produit le PPTX. |
| `GET /causalite`, `/causalite/periode` | Explication des effets des indisponibilités. |
| `GET /grandeurs`, `/secours` | Grandeurs calculées et propositions de secours. |
| `GET/POST /annotations`, `DELETE /annotations/{id}` | Notes sur les ouvrages. |
| `GET/POST /constats`, `PUT/DELETE /constats/{id}` | Conclusions de réunion. |

Les routes historiques `/etat`, `/situation`, `/analyse`, `/comparaison`,
`/robustesse`, `/simulation` et `/export/rapport` restent disponibles. Les détails
exacts de chaque corps et de chaque réponse sont dans OpenAPI.

## Lire et simuler une situation

```bash
curl --get http://localhost:8020/visualisation --data-urlencode 'instant=2027-01-04T10:00'
curl --get http://localhost:8020/visualisation --data-urlencode 'instant=2027-01-04T10:00' --data-urlencode 'pertes=L:Poste01-Poste02_B'
```

Les GET de situation acceptent `fictifs`, `pertes`, `restitues` et `consignations`.
Les trois premiers sont des listes d’identifiants séparés par des virgules.
`consignations` est un tableau JSON encodé dans l’URL, avec `id`, `debut` et `fin`.
Utiliser les identifiants renvoyés par `/ouvrages`.

## Vérifier un planning

```bash
curl -F fichier=@demo/travaux_fictifs.csv http://localhost:8020/travaux/apercu
```

L’aperçu ne modifie pas la base. `/travaux/importer` écrit les lignes sans erreur.
Son option `remplacer_planning=true` supprime les travaux prévisionnels non commencés
sur l’ensemble du planning. Elle ne doit pas être utilisée comme un simple aperçu.

`GET /travaux/meilleures-dates` examine un départ à 7 h par jour sur une fenêtre
de 180 jours maximum. Chaque résultat conserve `debut`, `fin`, `score_minimum`,
`niveau` et `message`. Le champ `meteo` donne la couverture horaire (`etat`,
`heures_evaluees`, `heures_totales`), les sources, la pose, les conditions maximales,
les phénomènes et l’heure la plus exposée. `indice` est le pic de fragilité
journalière modélisée en pourcentage avec les conditions de l’heure correspondante.
Il vaut `null` si une heure nécessaire manque. Le classement donne la priorité
à la robustesse, puis aux créneaux dont l’indice météo est connu et le plus bas.

## Exports

```bash
curl --get http://localhost:8020/export/carte --data-urlencode 'instant=2027-01-04T10:00' --data-urlencode 'format=svg' -o carte.svg
curl --get http://localhost:8020/rapport --data-urlencode 'instant=2027-01-04T10:00' --data-urlencode 'format=docx' --data-urlencode 'sections=carte,contraintes,schemas' -o rapport.docx
```

Ajouter les mêmes paramètres de simulation que pour la carte pour exporter le
même scénario. Les fichiers téléchargés sont des données locales à conserver hors Git.

## Erreurs

Les erreurs de format ou de référence donnent une réponse HTTP 400 ou 422 avec
un champ `detail`. Un ouvrage absent peut donner 404. Un fichier de planning de plus
de 20 Mo donne 413. Une erreur de base ou de service ne doit pas être interprétée
comme une absence de risque.

## Météo actuelle

`GET /meteo/actuelle` fournit une grille de températures actuelles sur la Corse,
sans paramètre de scénario ni accès à la base. Cache de trente minutes ; HTTP 503
si la source est indisponible ou la grille invalide. Voir [Météo](METEO.md).
