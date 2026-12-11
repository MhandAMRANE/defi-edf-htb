> Note de version précédente. Pour installer et utiliser la version livrée, lire le [guide actuel](../README.md).

# Audit de la webapp HTB Corse du 10 décembre 2026

## Versions et périmètre

Le point de départ est `d628bdf` sur `origin/dev`. Les sources des écrans initiaux (`9720c3d`), de leur intégration (`d89d47e`) et de l’interface TRK avant les maquettes (`7b1857a`) ont servi de références. L’interface de `7b1857a` a également été reconstruite et ouverte dans un navigateur. Pour isoler les différences d’interface, elle a interrogé la même API de démonstration que la webapp actuelle.

L’audit couvre les cinq espaces de la webapp, la lecture des anciens liens, les scénarios, les imports, les exports, les scripts d’installation et les principaux contrats entre les pages et l’API. Les tests qui modifient la base utilisent uniquement des données de démonstration et une base dédiée.

## Écarts et corrections

| Priorité | Parcours | Problème constaté | Correction et contrôle |
| --- | --- | --- | --- |
| Haute | Remplacer ou réimporter un planning | Un remplacement vide ou entièrement rejeté pouvait effacer les travaux futurs. Deux imports du même chantier pouvaient créer deux événements. | Validation avant écriture, détection des doublons exacts et sérialisation des imports. Tests sur fichier invalide, répétition et accès concurrents. |
| Haute | Lire un résultat hors couverture | La carte annonçait 0/100, la frise zéro période à risque et les statistiques pouvaient indiquer 100 % de disponibilité. Le calcul de chantier affichait aussi des scores sur une fenêtre partiellement inconnue. | Affichage explicite des valeurs non évaluées. La disponibilité utilise l’union des périodes couvertes et des arrêts. Les tests incluent des intervalles superposés et la borne de fin exclusive. |
| Haute | Annuler une simulation datée | Annuler une simulation supprimait également les autres périodes du même ouvrage. | L’annulation porte sur la période active et les ajouts sans date de cet ouvrage. Les périodes passées et futures, les autres ouvrages et les restitutions ont un test de régression. |
| Haute | Comparer les cartes | Les cartes pouvaient démarrer avec des cadrages différents. Réduire un poste puis passer en comparaison pouvait rouvrir le schéma sur B et réduire la hauteur cartographique de ce seul côté. | Caméra et état de déploiement partagés. À 1280 × 720, les deux fenêtres mesurées font 601,5 × 480 px et le même poste occupe les mêmes coordonnées relatives dans les deux vues. |
| Moyenne | Lire et fermer un poste | Le fond du schéma cachait une partie du raccord aux lignes. Les marqueurs ordinaires étaient inaccessibles au clavier. | Raccord continu au bord du schéma et libellés dégagés. Entrée ouvre le poste, la croix reçoit le focus et sa fermeture le rend au marqueur. Le schéma testé mesure 312 px avant et après zoom. |
| Moyenne | Choisir les dates A/B | Les dates étaient sous la carte. Les raccourcis interprétaient un jour comme 24 heures écoulées et un an comme 365 jours. | Saisie et bouton Appliquer en tête de chaque carte. Vérifiés en navigateur, le 28 mars 2026 à 8 h mène au 29 mars à 8 h et le 29 février 2024 mène au 28 février 2023. |
| Moyenne | Consulter les ouvrages | Une indisponibilité de disjoncteur pouvait ouvrir la ligne ou le poste parent. Un ancien lien de fiche laissait le détail hors champ. Le cadrage de ligne manquait. | Les fiches s’ouvrent sur le bon identifiant. Les liens historiques conduisent au dossier et sa commande cadre la ligne sur la carte principale. Les commandes de liste sont accessibles au clavier. |
| Moyenne | Préparer et suivre un import | Changer d’onglet perdait l’aperçu. Le même fichier était difficile à resélectionner et le message final masquait les lignes rejetées. Une semaine invalide pouvait être reportée sur un autre mois. | Aperçu conservé, résultat détaillé par ligne, doublons comptés, réparation des dates invalides et contrôles limités à la semaine consultée. |
| Moyenne | Ouvrir un rapport ou des réglages depuis un lien | Un lien de rapport invalide proposait une relance identique. Un réglage inconnu pouvait laisser un écran sans contenu. | Lien de réparation qui conserve le contexte valide et retour à l’affichage pour un réglage inconnu. Récupération des préférences historiques et signalement d’un stockage local indisponible. |
| Moyenne | Naviguer en fenêtre étroite | À 390 px, le bandeau poussait le bouton Exporter jusqu’à 411 px. | Espacement et retour à la ligne adaptés. La largeur de document mesurée est désormais de 390 px pour une fenêtre de 390 px sur la comparaison. |

La fiche et les cartes chargent les commandes de simulation à leur première ouverture. La courbe peut afficher une mesure isolée ou des valeurs négatives. Le guide de développement de l’interface décrit le démarrage du projet et ses tests.

## Contrôles de livraison

- **105 tests backend** réussis sur PostgreSQL/PostGIS, aucun ignoré. Ils couvrent notamment l’import, les bornes temporelles, la cohérence des résultats et les exports.
- **25 tests frontend** réussis. Compilation de production et analyse statique réussies.
- **Installation vierge** vérifiée avec les scripts de création, de chargement et de contrôle. Le jeu obtenu contient 5 postes, 6 lignes, 22 événements, 52 560 mesures de transit et 265 valeurs de consommation. Le second chargement requiert l’option explicite de remplacement.
- **Exports du jeu de démonstration** ouverts et contrôlés. Le SVG est un XML valide, le PNG décodé mesure 588 × 1193 px, le Word contient 8 tableaux et 6 images, le CSV contient 6 lignes de données et le HTML inclut les contraintes et les sous-schémas.
- **Parcours anciens** exercés dans le navigateur sur `7b1857a` avec le jeu de démonstration. Le bouton +1 h avance de 10 h à 11 h, Comparer ouvre B à J+7 à 11 h et Planning ouvre le dépôt de fichier et le journal. Le lien historique `/ligne/1` ouvre la disponibilité dans la webapp actuelle.
- **Limite de vérification** pour le sélecteur natif de fichier du navigateur intégré. Son essai a été interrompu avant confirmation de l’aperçu à l’écran. La requête réelle d’aperçu a été vérifiée séparément avec un fichier à deux lignes. Une a été reconnue, l’autre rejetée, avec des compteurs d’événements et de journal identiques avant et après.

## Limites du prototype

Le PDF utilise la commande d’impression du rapport HTML. Le fond OpenStreetMap utilise Internet et le contour de Corse est livré localement. Les composants et mesures synthétiques servent à la démonstration. La validation métier des hypothèses et des données de référence reste distincte de ces contrôles logiciels. Le déploiement local ne comporte pas de gestion de comptes applicatifs.

La [matrice de parité](PARITE_FONCTIONNELLE.md), les [exigences du défi](../EXIGENCES.md) et les [limites détaillées](../LIMITES.md) complètent cet audit.
