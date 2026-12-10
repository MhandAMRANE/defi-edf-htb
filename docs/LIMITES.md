# Limites du prototype

- Analyse de connectivité et N-1 topologique, sans calcul de flux, tension,
  court-circuit, sélectivité des protections ni limite thermique des lignes.
- Les sources et schémas internes ne figurent pas dans les huit feuilles. Sans
  sources configurées, aucune affirmation d'alimentation électrique réelle.
- Transformateurs, disjoncteurs et barres sont configurables. Ceux de la démonstration
  sont fictifs. Le modèle utilise un ou deux jeux de barres par poste.
- Les sous-schémas montrent les connexions importées et les états configurés.
  Ce ne sont pas les schémas électriques validés par un exploitant.
- Les consommations hebdomadaires et reprises saisonnières ne sont pas disponibles
  pour tous les postes. Les absences et la semaine 53 non fournie restent inconnues.
- Les limites été/hiver sont choisies par configuration. La capacité de secours
  peut être partagée entre plusieurs postes ; l'addition de reprises individuelles
  n'est pas une garantie de reprise simultanée. Les alternatives classées sont des bilans à valider indépendamment.
- Transits historiques uniquement, à l'heure sélectionnée ; ils ne sont pas recalculés
  après consignation et ne deviennent jamais une prévision de flux.
- Disponibilités connues uniquement dans les plages horaires importées. Un trou
  de données n'est pas interprété comme un réseau disponible.
- Heures civiles sans fuseau stocké. Les ambiguïtés du changement d'heure ne sont
  pas désambiguïsées. Les imports horaires non continus ou dupliqués sont refusés.
- Les tracés sont des segments entre postes. Le contour administratif corse reste
  disponible depuis le serveur local hors connexion Internet. Les tuiles
  OpenStreetMap, facultatives, nécessitent Internet.
- Les contraintes sont des textes fictifs associés aux lignes. Le moteur active
  leur affichage selon l'état, sans interpréter leur sens ni en déduire une règle métier.
- Les rapports sont disponibles en HTML imprimable en PDF et en Word. Les
  simulations et leurs périodes se partagent dans l'URL de l'espace Réseau.
- Application locale de confiance sans comptes ni rôles ; pas de déploiement public
  sans contrôle d'accès externe. Pas de connexion SCADA ou d'ordre de manœuvre.
- L'alias du classeur préexistant est conservé dans la configuration locale exclue
  de Git ; il doit être validé et renseigné sur une nouvelle installation. Le jeu de démonstration livré n'utilise aucun nom réel de poste
  ni aucune contrainte d'exploitation réelle. Les données EDF restent hors dépôt.

## Validation métier

Le jeu fictif couvre une consignation simple, la perte supplémentaire d'un
circuit parallèle et un défaut d'équipement. Le scénario sur le réseau réel
nécessite les correspondances de postes, schémas et sources validés par EDF.

## Annotations

Les annotations sont des notes libres : elles ne modifient pas la topologie. Une ligne « dégradée »
reste comptée en service dans l'analyse N-1 (sans capacités de ligne, on ne peut pas réduire son
transit admissible). Sans comptes utilisateurs, l'auteur est déclaratif et tout utilisateur peut
supprimer une note saisie. Les annotations de `HTB_CONFIG` ne se modifient que dans ce fichier.

## Solutions de secours

Les flux, tensions et surcharges reposent sur des grandeurs électriques et une répartition de la production
créées (voir [SECOURS.md](SECOURS.md)) : ils sont indicatifs. Les protections, la stabilité et l'équilibre
production-consommation ne sont pas calculés.
