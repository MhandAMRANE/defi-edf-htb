# Constats de réunion

Un constat enregistre une conclusion sur une situation : titre, texte, auteur,
date de réunion et compte rendu joint facultatif. Ouvrir **Ajouter un constat**
depuis le réseau. Il faut au moins un texte ou un fichier.

Les constats sont visibles dans les notes du réseau. On peut les relire, télécharger
leur pièce jointe, retrouver leur date, comparer les situations, les modifier ou
les supprimer. L’export du constat est un fichier Markdown.

## Retrouver la même situation

La signature décrit l’ensemble exact des ouvrages indisponibles, simulations
comprises. Elle est calculée par `visualisation.signature` et renvoyée par
`/visualisation` et `/frise`.

Deux dates avec la même signature ont les mêmes ouvrages indisponibles. Elles
peuvent avoir des consommations et des limites de reprise différentes. Il faut
donc relire le constat avant de réutiliser sa conclusion.

## Stockage et accès

Les constats et les fichiers joints sont dans la table PostgreSQL `constats`.
Les extensions acceptées sont PDF, DOCX, ODT, TXT et MD, avec une limite de 10 Mo.
Le téléchargement se fait en pièce jointe, avec l’en-tête `nosniff`.

| Route | Action |
| --- | --- |
| `GET /constats` | Lister les constats ; filtre de signature possible. |
| `POST /constats` | Enregistrer un constat et sa pièce jointe. |
| `PUT /constats/{id}` | Modifier le constat ou remplacer sa pièce jointe. |
| `GET /constats/{id}/fichier` | Télécharger la pièce jointe. |
| `GET /constats/{id}/export` | Télécharger le texte du constat. |
| `DELETE /constats/{id}` | Supprimer le constat. |

Les auteurs sont déclaratifs : le prototype n’a pas de comptes utilisateurs.
Les constats restent en base et ne doivent pas être ajoutés au dépôt Git.
