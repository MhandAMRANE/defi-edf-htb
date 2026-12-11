# Limites du prototype

## Ce que les résultats ne valident pas

- Les schémas internes des postes sont simplifiés ou générés par des règles JSON.
  Ils ne remplacent pas les plans validés par un exploitant.
- Sans source configurée, le moteur démontre une connectivité, pas une alimentation.
- Les calculs électriques reposent en partie sur des caractéristiques créées.
  Aucun calcul de court-circuit, de sélectivité des protections ou de stabilité
  dynamique n’est fourni.
- Les propositions de secours et les décalages de travaux demandent une validation
  métier. Ils ne constituent pas des ordres de manœuvre.

## Données et dates

- Les disponibilités sont connues uniquement dans les plages importées. Une lacune
  reste inconnue.
- Les consommations sont hebdomadaires et les limites de reprise saisonnières.
  Une donnée absente, y compris en semaine 53, n’est pas remplacée.
- Les ressources de secours peuvent être partagées. Des reprises individuelles
  suffisantes ne garantissent pas une reprise simultanée.
- Les dates sont des heures civiles sans fuseau stocké. Les heures ambiguës lors
  des changements d’heure ne sont pas désambiguïsées.
- Un planning importé suppose les lignes non citées disponibles entre ses premières
  et dernières dates. Cette hypothèse est indiquée dans les résultats.

## Analyses et cartes

- N−k compte les lignes indisponibles du scénario. Le moteur teste ensuite une perte
  supplémentaire ; il ne parcourt pas toutes les combinaisons possibles de k pannes.
- Les fragilités structurelles sont séparées des expositions ajoutées par la situation.
  Les compteurs ne désignent donc pas tous le même périmètre.
- La heatmap interpole des valeurs de postes. Elle ne mesure pas chaque point de l’île.
  La demande élevée d’un poste ne prouve pas une surcharge.
- La météo suit l’heure du réseau et demande Internet au premier chargement.
  Carte et secours partagent la grille Open-Meteo ; une variable nécessaire
  absente ou une date hors horizon laisse le risque inconnu. La couche météo
  ne figure pas dans les exports. Voir [Météo](METEO.md).
- Les tracés relient les postes par des segments. Le contour local fonctionne sans
  Internet ; les tuiles OpenStreetMap demandent une connexion.
- L’analyse causale explique le modèle. Elle calcule des contributions exactes jusqu’à
  onze ouvrages, puis utilise une estimation. Une recherche interrompue est signalée.

## Application et exports

- L’application n’a pas de comptes ni de rôles. Les auteurs de notes sont déclaratifs.
  Un serveur partagé doit ajouter une authentification et limiter les accès.
- Les imports et les notes écrivent dans la base locale. Le journal ne permet pas
  encore d’annuler un import ni de modifier un chantier.
- La signature d’un constat décrit les ouvrages indisponibles. Deux dates avec cette
  signature peuvent avoir des consommations différentes.
- Le PDF est produit par l’impression du HTML. Les exports graphiques dessinent la
  situation du réseau ; ils ne capturent pas la heatmap et les tuiles du navigateur.
- Les cartes et schémas du PowerPoint sont des images. Les tableaux et les graphiques
  de données restent éditables.

Le jeu livré sert à la démonstration. L’import de données externes ne remplace pas leur validation.
