# Limites du prototype

- Analyse de connectivité et N-1 topologique, sans calcul de flux, tension,
  court-circuit, sélectivité des protections ni limite thermique des lignes.
- Les sources et schémas internes ne figurent pas dans les huit feuilles. Sans
  sources configurées, aucune affirmation d'alimentation électrique réelle.
- Transformateurs, disjoncteurs et barres sont configurables. Ceux de la démonstration
  sont fictifs ; un poste est réduit à un jeu de barres logique unique.
- Les sous-schémas montrent les connexions importées et les états configurés.
  Ce ne sont pas les schémas électriques validés par un exploitant.
- Les consommations hebdomadaires et reprises saisonnières ne sont pas disponibles
  pour tous les postes. Les absences et la semaine 53 non fournie restent inconnues.
- Les limites été/hiver sont choisies par configuration. La capacité de secours
  peut être partagée entre plusieurs postes ; l'addition de reprises individuelles
  n'est pas une garantie de reprise simultanée. Les scénarios sont des bilans à valider.
- Transits historiques uniquement, à l'heure sélectionnée ; ils ne sont pas recalculés
  après consignation et ne deviennent jamais une prévision de flux.
- Disponibilités connues uniquement dans les plages horaires importées. Un trou
  de données n'est pas interprété comme un réseau disponible.
- Heures civiles sans fuseau stocké. Les ambiguïtés du changement d'heure ne sont
  pas désambiguïsées. Les imports horaires non continus ou dupliqués sont refusés.
- Les tracés sont des segments entre postes, pas les emprises réelles. Le fond OSM
  requiert Internet ; il peut être masqué. Les exports n'en dépendent pas.
- Les contraintes sont des textes fictifs associés aux lignes. Le moteur active
  leur affichage selon l'état, sans interpréter leur sens ni en déduire une règle métier.
- Les rapports sont HTML, avec SVG intégré et impression PDF par le navigateur.
  La nouvelle interface ajoute Word via `/rapport?format=docx` ; pas de générateur PowerPoint.
- Les simulations multiples restent en mémoire de la page et ne sont pas partagées
  par son URL. Les dates de référence et les comparaisons sont partageables.
- Application locale de confiance sans comptes ni rôles ; pas de déploiement public
  sans contrôle d'accès externe. Pas de connexion SCADA ou d'ordre de manœuvre.
- L'alias du classeur préexistant est conservé dans la configuration locale exclue
  de Git ; il doit être validé et renseigné sur une nouvelle installation. Le jeu de démonstration livré n'utilise aucun nom réel de poste
  ni aucune contrainte d'exploitation réelle. Les données EDF restent hors dépôt.

## Annotations

Les annotations sont des notes libres : elles ne modifient pas la topologie. Une ligne
« dégradée » reste comptée en service dans l'analyse N-1 (le prototype ne connaît pas
les capacités des lignes, il ne peut donc pas réduire son transit admissible). L'auteur
est un champ déclaratif : sans comptes utilisateurs, il n'est pas authentifié et tout
utilisateur peut supprimer une note. Une ligne dégradée et critique s'affiche en sarcelle ;
son caractère critique reste indiqué dans sa fenêtre et sa fiche.
