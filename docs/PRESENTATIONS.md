# Présentations PowerPoint

Dans Rapports, choisir **Présentation**, puis un modèle et les rubriques.
Le bouton **Appliquer le modèle** propose les rubriques adaptées. Changer
seulement le modèle conserve les cases déjà cochées.

| Modèle | Données nécessaires |
| --- | --- |
| Situation du réseau | Une situation A ou B. |
| Comparaison A/B | Deux situations valides. |
| Étude d’une ligne | Une ligne sélectionnée. |
| Étude d’un poste | Un poste ou un de ses équipements sélectionné. |

Les dates et simulations sont conservées lors du passage de Rapport à Présentation.
Les rubriques liées à une sélection ne sont proposées que si leur contexte existe.

## Contenu

Le document contient une couverture, les rubriques cochées, les sources et les
limites. Les tableaux longs sont répartis sur plusieurs diapositives. Les textes
longs ne sont pas coupés sans suite. En comparaison, les lignes sont rapprochées
par identifiant, pas par position dans un tableau.

Les cartes sont horizontales. Les noms des postes et la légende restent droits.
La configuration N−k est séparée de l’exposition à une perte supplémentaire.

## Fichier produit

Le serveur reçoit `POST /presentation` et renvoie un manifeste JSON.
L’aperçu et le PowerPoint utilisent ce même contenu. Le navigateur crée le fichier
avec PptxGenJS au moment de l’export.

Les textes, tableaux et graphiques sont éditables. Les cartes et sous-schémas sont
des PNG intégrés. Une mesure absente interrompt une courbe ; zéro reste une mesure.
Une différence entre A et B n’est pas calculée si une valeur est inconnue.
L’export ne crée pas de nouvel événement en base.

Code : `backend/presentation.py`, `backend/presentation_requete.py`,
`frontend/src/presentation-pptx.ts` et `ApercuPresentation.tsx`.
Les commandes de test sont dans [Vérification](VERIFICATION.md).
