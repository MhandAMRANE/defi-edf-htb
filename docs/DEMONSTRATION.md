# Démonstration fonctionnelle — cinq minutes

Préparation : charger `python -m scripts.demo` sur une base vide et lancer l'API
avec `HTB_CONFIG=config/demo.json`. Ouvrir `/app/`. En janvier 2027, la ligne Poste03-Poste04 porte une annotation fictive « dégradée » (sarcelle, bulle 💬) ; ajouter une note depuis une fiche la fait apparaître aussitôt sur la carte. Toutes les données présentées
sont fictives. Garder les documents d'origine hors du dépôt.

| Temps | Action | Résultat à montrer |
| --- | --- | --- |
| 0:00–0:45 | Choisir le 4 janvier 2027, 10 h. Cliquer sur un ouvrage pour lire ses informations et son détail. | Carte sans étiquettes superposées, une fenêtre au clic ; deux circuits A/B séparés ; A déjà consigné ; équipements fictifs et alerte N-1. |
| 0:45–1:30 | Cliquer sur A et lire les contraintes et sous-schémas. Sélectionner un poste. | Informations, contraintes actives, connexions et chemin restant via B. |
| 1:30–2:30 | Dans les alertes, simuler la perte de B. | Poste02 à Poste05 isolés ; carte rouge ; bilan de reprise. Montrer 20 MW de consommation, 15 MW de reprise, 5 MW de déficit en hiver. |
| 2:30–3:15 | Réinitialiser. Sélectionner Poste03, ouvrir son schéma, consigner DJT:Poste03:1 puis DJT:Poste03:2 ; essayer JDB:Poste02:1 et plusieurs lignes. | Perte de desserte locale du transformateur, puis effet des barres ; aucune écriture en base. Retirer les consignations. |
| 3:15–4:00 | Passer au 4 janvier 2025 à 10 h, activer les transits. Cliquer sur « Comparer avec une autre date » et choisir deux heures avant/après un événement. | Mesures historiques, ligne ouverte, différences mises en évidence sur les deux cartes synchronisées. |
| 4:00–5:00 | Revenir en 2027, simuler B, exporter SVG, PNG et rapport HTML. Ouvrir le rapport et l'aperçu d'impression PDF. | Même simulation dans la carte et les exports ; contraintes, descriptions d'alertes, transits absents explicitement, secours et sous-schémas. |

À expliquer pendant les manipulations : N-1 = une perte supplémentaire ; les
sources sont explicitement configurées dans ce jeu. Le modèle est pédagogique,
sans calcul électrique ni validation de manœuvre. Un secours partiel est une
alerte même lorsqu'un chemin topologique semble exister.
