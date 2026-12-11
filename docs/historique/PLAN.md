> Note de version précédente. Pour installer et utiliser la version livrée, lire le [guide actuel](../README.md).

# Compléter le défi EDF sur `dev`

## Choix et périmètre

Étendre FastAPI/PostGIS et React/Leaflet existants. Un moteur de situation partagé
alimente carte, simulation et rapports afin que ces vues donnent le même résultat.
Conserver les circuits parallèles dans un multigraphe. Une réécriture complète ou
un second moteur de stockage augmenteraient le coût sans améliorer la démonstration.

Les données absentes (sources électriques, schémas internes, caractéristiques des
équipements) restent explicites et configurables. Les équipements du jeu de démonstration
sont fictifs. Aucun calcul de flux électrique ni validation de manœuvre réelle.
Pas de publication, de push ou de modification des documents sources.

## Étapes et preuves

Chaque étape est vérifiée automatiquement avant la suivante ; aucune validation
humaine intermédiaire n'est nécessaire dans le périmètre demandé.

1. [x] Moteur (`backend/analyse.py`, `backend/situation.py`, configuration) :
   multigraphe, chemins, contingences N-1, consignations datées, équipements et
   secours hebdomadaires/saisonniers. Preuve : `.venv/bin/python -m pytest tests/test_analyse.py tests/test_situation.py`.
2. [x] Persistance et API : huit feuilles, événements et couverture, validation des
   imports, scénarios, transits, SVG/PNG et rapport HTML avec sous-schémas.
   Preuve : `.venv/bin/python -m pytest` avec PostGIS de test isolé.
3. [x] Interface : couches, sélection, contraintes, risques, simulations et exports.
   Preuve : `npm --prefix frontend run build` et `npm --prefix frontend run lint`,
   puis vérification du parcours dans un navigateur.
4. [x] Livrables : exigences 1–89, installation, architecture, limites,
   configuration, démonstration anonymisée et scénario de cinq minutes.
   Preuve : installation/import de démonstration, test d'import du classeur fourni
   dans une base isolée (sans copier ce classeur dans Git), contrôles finaux.

Résultats et périmètre des preuves : [VERIFICATION.md](../VERIFICATION.md).
