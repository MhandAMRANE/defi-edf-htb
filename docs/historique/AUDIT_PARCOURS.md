> Note de version précédente. Pour installer et utiliser la version livrée, lire le [guide actuel](../README.md).

# Audit des parcours métier — 11 décembre 2026

Audit réalisé dans l’application locale `http://localhost:8020/app/`, avec les gestes d’un agent préparant une intervention : consulter un ouvrage, examiner une semaine filtrée, comparer deux situations, annoter une analyse et préparer les documents de réunion.

Chaque anomalie ci-dessous a été reproduite dans le navigateur avant correction, puis revérifiée après intégration dans la prévisualisation locale. Les enregistrements métier existants n’ont pas été modifiés.

## Anomalies corrigées

| Gravité | Parcours et déclencheur | Conséquence observée | Correction |
| --- | --- | --- | --- |
| Haute | Comparer → cliquer sur une ligne près du bord supérieur, notamment Poste21–Poste36 | Fenêtre partiellement masquée et caméra instable. Plus de 1 000 événements de déplacement en deux secondes. | Les fenêtres s’ajustent dans la carte sans déplacer la caméra. Leur contenu long peut défiler. Le même composant couvre lignes, annotations, équipements et reprises HTA. Échap fonctionne depuis le tracé et les contrôles de la fenêtre. |
| Haute | Démarrer les relectures A/B → ajouter ou modifier un constat/une annotation | La situation avance derrière le formulaire, alors que le constat reste attaché à l’instant d’ouverture. | Une action de saisie ou d’édition met les deux relectures en pause et fixe les situations affichées. |
| Moyenne | Démarrer une relecture → permuter A/B, modifier la date ou une simulation | La lecture continue après le choix de l’agent et remplace rapidement sa nouvelle situation. | Les modifications explicites du scénario et la fermeture de comparaison arrêtent la lecture. Les pas de lecture automatiques continuent normalement. |
| Moyenne | Écrire un brouillon d’annotation → modifier la date du même poste ou changer d’onglet | Le formulaire et le texte disparaissent pendant le rechargement. | L’éditeur reste monté pour le même ouvrage. Le brouillon survit au changement de date et au retour d’onglet. Un autre ouvrage ne récupère pas l’ancien texte. |
| Moyenne | Travaux → filtrer une semaine par état/recherche → Examiner → revenir via la navigation Travaux | La file de travail perd sa semaine et ses filtres. | Les liens d’examen conservent la semaine, l’état et la recherche, tout en ouvrant la situation de référence de l’événement. |
| Haute | Travaux → choisir une semaine sans couverture, par exemple avril 2026 | « Aucun conflit N-1 » présente une absence de données comme une analyse sans risque. | La page distingue les semaines couvertes, partiellement couvertes et sans données. Elle propose une semaine couverte lorsque l’analyse est indisponible. |
| Moyenne | Exporter un planning filtré → modifier la date du rapport | Le planning capturé disparaît malgré les mêmes identifiants sélectionnés. | La semaine importée et ses identifiants restent indépendants de la date du document. Un nouveau départ depuis Travaux reprend la semaine réellement affichée. |
| Moyenne | Présentation de ligne → Réseau → sélectionner un poste → Exporter | L’ancien modèle « ligne » bloque l’aperçu du poste. | Un nouvel export adapte les modèles incompatibles à la sélection courante et conserve les choix compatibles. |
| Moyenne | Rapports → choisir PDF → Imprimer / PDF | Le bouton ouvre seulement l’HTML et ne lance pas l’impression. | L’impression est lancée depuis le document préparé, après chargement de ses images et polices. Une fenêtre bloquée affiche une action de récupération. |

## Vérification finale

- `VITE_API_URL='' npm --prefix frontend run build` : compilation réussie.
- `npm --prefix frontend run lint` : aucune erreur signalée.
- `npm --prefix frontend run test` : 107 tests réussis, aucun échec ni test ignoré.
- `git diff --check` : aucun défaut d’espacement.
- Navigateur sur 8020 : fenêtres aux bords, passage poste → ligne, ouverture au clavier, Échap, redimensionnement avec Relecture et mobile de 390 px ; fenêtres contenues et caméra stable après ouverture.
- Comparer : sept contrôles de pause réussis ; dates stables pendant la saisie ; brouillon conservé pour le même ouvrage, absent après sélection d’un autre poste.
- Travaux : retour à la semaine filtrée Calvi/travaux avec le même résultat ; absence de fausse conclusion de sécurité en 2026 ; récupération vers une période couverte.
- Rapports : planning de deux événements conservé après modification de date ; ligne → poste adapté au modèle poste avec cinq diapositives ; impression du PDF avec la date et la fiche sélectionnées ; récupération après blocage de fenêtre.
- Téléchargements vérifiés : réponse Word correcte pour la situation B et PowerPoint de treize diapositives avec archive valide.

Ces contrôles portent sur les parcours décrits et la prévisualisation locale. L’import en masse de nouvelles données de production et le déploiement distant ne faisaient pas partie de cette vérification.
