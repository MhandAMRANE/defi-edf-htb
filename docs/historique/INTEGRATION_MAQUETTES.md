> Note de version précédente. Pour installer et utiliser la version livrée, lire le [guide actuel](../README.md).

# Intégration de la plateforme issue des maquettes

Base : `origin/dev` à `7b1857a`, après récupération des ajouts de TRK ; maquettes issues de `feature/maquettes`.

Ce document retrace les déploiements précédents. L’installation actuelle utilise une seule webapp, [le réseau de référence sur 8020](http://localhost:8020/app/).

## Périmètre

Adapter les cinq écrans à React et aux données/API existantes : Réseau, Comparaison, Travaux, Rapports et Réglages. Conserver les calculs, imports, annotations, secours, caractéristiques électriques, météo, URL partageables, routes historiques et exports. Les nombres d’exemple codés en dur dans les maquettes ne doivent pas remplacer les réponses métier. Aucun changement de modèle électrique ni suppression d’API prévu.

## Étapes et preuves

1. [x] Récupérer dev et réunir les maquettes dans un worktree isolé. Preuve : `git merge-base --is-ancestor 7b1857a HEAD`.
2. [x] Inventorier et conserver les fonctionnalités ; adapter coque, navigation et préférences. Preuve : matrice de conservation ci-dessous et `npm --prefix frontend run build`.
3. [x] Brancher Réseau/Comparaison, Travaux/Rapports et Réglages aux composants et API métier. Preuve : `npm --prefix frontend run build` et `npm --prefix frontend run lint`.
4. [x] Vérifier les calculs et les parcours réels. Preuve : `python -m pytest -q tests demo/test_donnees_demo.py` et contrôle navigateur sur la démonstration isolée ; documenter les tests d’intégration éventuellement indisponibles.
5. [x] Reprendre le dernier origin/dev, intégrer sans écraser ses commits, pousser dev et vérifier le SHA distant. Preuve : intégration `f99f4d1` confirmée sur `origin/dev`, avec `7b1857a` parmi ses ancêtres.

Les points de contrôle sont les vérifications techniques de chaque étape ; l’intégration et le push sur dev sont autorisés par la demande de l’utilisateur.

## Matrice de conservation

| Fonction conservée | Intégration / preuve |
| --- | --- |
| Dates, historique, prévision, lecture, frise et alertes suivantes | `Frise` réutilisée, reste montée pendant les chargements ; lecture observée avançant de 24 h |
| A/B, synchronisation, permutation et différences | API et tableaux conservés ; scénarios indépendants dans l’URL, permutation et passage depuis secours vérifiés |
| Consignations immédiates/datées, pertes, restitution | `SimulationOuvrages`, `Details` et moteur existants ; perte de B = quatre postes isolés dans la démonstration |
| Fiches, schémas, chemins, consommation, disponibilité et outils chantier | `Details`, `SchemaPoste`, `HistoriqueLigne` conservés ; fiche Poste03 et historique ligne ouverts dans le navigateur |
| Annotations et état dégradé | Composant `Annotations` et API de TRK conservés ; annotations présentes dans carte, fiches et rapport |
| Secours, délais, exclusions, origine et trajet, avant/après, météo/électrique | `PanneauSecours` conservé intégralement ; restitution de A calculée puis appliquée en simulation |
| Fonds, transits, équipements, alertes N-1 | Préférences partagées entre cartes et Réglages ; contour corse complet, choix de fond TRK conservé |
| Programme, aperçu/import CSV-XLSX, conflits, journal | Nouvel espace Travaux branché aux événements ; composant d’import conservé et fiabilisé ; aperçu CSV avec deux avertissements vérifié sans import |
| Rapports HTML/PDF imprimé, Word, SVG/PNG, CSV | API existantes ; aperçu et téléchargement Word du scénario simulé vérifiés |
| Routes historiques et liens partagés | Alias conservés ; parseur commun Réseau/Rapports, six tests de conservation des scénarios |

## Vérifications d’intégration

- Suite backend sur base PostGIS séparée `htb_ui_integration_test` : **86 passed**, aucun skip.
- `npm --prefix frontend test` : **6 passed**.
- `VITE_API_URL= npm --prefix frontend run build` et `npm --prefix frontend run lint` : validation finale avant intégration.
- Contrôle navigateur : cinq espaces, sélection, secours, comparaison, historique,
  lecture continue, préférences et aperçu CSV ; téléchargement Word obtenu avec le
  paramètre de perte du scénario. Aucun message d’erreur console à la fin du parcours.
- Les sources météo restent facultatives : la démonstration signale leur absence
  lorsque les séries ne sont pas chargées. Aucun remplacement par de fausses mesures.
- La saisie du modèle serveur n’a pas été transformée en formulaire d’écriture :
  les valeurs actives sont affichées/exportées, les JSON existants restent la source de configuration.

## Exécution Docker

La version intégrée a été reconstruite et démarrée sur `http://localhost:8026/app/`. Les fichiers copiés dans l’image reçoivent explicitement les droits de lecture/traversée : un checkout contenant des fichiers en mode `0600` empêchait auparavant le démarrage de Python sous `htb`. Le processus reste non privilégié (UID 1000), sans droit d’écriture sur le code. Migration idempotente exécutée, données conservées ; santé, page HTML, JS/CSS et navigation Réseau/Travaux vérifiés. Aucune erreur console observée.

## Reprise fonctionnelle après comparaison avec TRK

Référence de comportement `7b1857a`. Dernier dev distant récupéré `e596baa`.
La livraison doit permettre de retrouver les mêmes outils depuis la nouvelle interface.

1. [x] Comparer les composants, routes et données actives avec la version TRK.
   Les composants de détail existent, mais le panneau étroit dégrade leur usage.
   Les tables météo et techniques sont absentes de la base de référence locale.
2. [x] Séparer les scénarios et la navigation de la présentation. Fournir un dossier
   avec suffisamment de largeur pour la synthèse, les schémas et les outils de chantier.
   Vérification par build/lint et parcours Réseau, Comparer, sélection et simulation.
3. [x] Charger les enrichissements avec les scripts TRK sur la base de référence
   sauvegardée. Comparer les comptes et empreintes des données du classeur avant/après.
4. [x] Vérifier les anciens liens, historique, disponibilité, chantier, annotations,
   secours avant/après, imports et exports sur les interfaces servies.
5. [x] Reprendre les derniers commits distants, enregistrer et pousser dev, vérifier
   le SHA distant et ouvrir le réseau complet pour la livraison.

Les points de contrôle sont les vérifications techniques. La demande autorise
l’intégration et le push. Les calculs et les données du classeur restent portés
par les services métier existants.

### Preuves de la reprise fonctionnelle

- Routage extrait dans `navigation.ts`, coque commune dans `Coque.tsx`, dossier
  Réseau dans `reseau/DossierReseau.tsx`. Les services métier de TRK restent
  utilisés par les mêmes composants.
- Carte avec plein écran, échelle, OpenStreetMap lisible et liens directs des
  popups vers les fiches. Le contour local et le fond blanc restent disponibles.
- Dossier pleine largeur avec synthèse, fiche et simulations. Historique,
  disponibilité mensuelle, simulation de chantier et créneaux ont été parcourus
  sur le réseau de référence.
- Secours vérifié avec météo observée du 15 janvier 2025, caractéristiques enrichies,
  recherche de solutions et affichage du réseau après exécution du plan.
- Réseau local complet avec 36 postes, 48 lignes et 420 480 transits. Les comptes
  et empreintes des données du classeur concordent avant et après enrichissement.
  Sauvegarde conservée dans `data/backups/`, hors Git.
- Scripts originaux TRK exécutés avec 29 stations météo, 20 405 observations,
  336 climatologies mensuelles, 48 caractéristiques de ligne, 56 transformateurs,
  28 modèles de postes HTA, 79 liaisons de secours et 576 fragilités mensuelles.
  Les caractéristiques électriques et les liaisons HTA suivent les hypothèses
  de `docs/DONNEES_ENRICHIES.md`.
- `python -m pytest -q tests demo/test_donnees_demo.py` sur la base de test dédiée
  `htb_ui_integration_test` a donné **86 tests réussis, aucun skip**.
- `npm --prefix frontend test` a donné **10 tests réussis**. Le build TypeScript/Vite,
  le lint et `git diff --check` passent.
- Téléchargement Word du scénario simulé réalisé depuis l’espace Rapports.
  Planning hebdomadaire, conflits, journal et outils d’import conservés.

Le prototype statique a été retiré du dépôt et du dossier de travail à la demande
de l’utilisateur. Le frontend React contient les écrans de l’application et ses
ressources graphiques.

L’aperçu multipart CSV sur `/travaux/apercu` a reconnu deux lignes du réseau
de référence, avec deux avertissements de coordination et aucune erreur.
Le formulaire et le journal utilisent le composant d’import de TRK.

La reprise fonctionnelle et la suppression du prototype ont été poussées sur
`dev` au commit `cff0bff`, avec correspondance du SHA distant vérifiée.


## Première reprise du poste et rétablissement des bilans

Cette première interaction en popup est remplacée par le déploiement dans le
graphe décrit ci-dessous, à la suite de la précision de la demande.

Le clic sur un poste affiche directement son schéma interne dans la carte.
Les jeux de barres, disjoncteurs de ligne, disjoncteurs de transformateur et
couplages modélisés sont sélectionnables. Les actions de consignation, perte
et annulation sont partagées avec la fiche complète via `ActionsOuvrage`.
La carte et l’équipement sélectionné sont conservés pendant les recalculs.
Les cartes de secours utilisent le scénario avant ou après le plan approprié.

La navigation utilise les mises à jour synchrones du routeur pour que le
changement d’adresse soit immédiatement reflété dans l’écran et les appels API.
Le parcours navigateur a vérifié la consignation de `DJT:Poste20:1`, le passage
à quatre indisponibilités, puis l’annulation et le retour à trois, dans la même popup.
Aucune erreur console relevée.

La comparaison des versions antérieures à l’intégration TRK a aussi conduit à
rétablir le score de robustesse et le tableau global consommation/reprise/déficit,
y compris les fragilités structurelles. Les calculs historiques existants alimentent
ces informations. L’ouverture sans date choisit le premier chantier prévisionnel
couvert à partir des données importées.

Validation de cette correction : **90 tests backend réussis, aucun skip** dans
la base dédiée, **10 tests frontend réussis**, build TypeScript/Vite, lint et
contrôle des différences propres. Les schémas internes restent ceux du modèle
hypothétique documenté.


## Déploiement du poste dans le graphe (demande précisée)

Périmètre : vraie application React sur dev, modèle et actions existants ; aucune
nouvelle donnée électrique inventée, aucun retour du prototype statique.

1. [x] Remplacer le schéma dans la popup par le déploiement du poste dans le
   calque du réseau : bornes reliées aux circuits, JdB, DJL, DJT et couplages
   sélectionnables, transformateurs affichés. Partager la géométrie avec la fiche. Conserver les simulations
   et le scénario A/B. Preuve : build/lint et parcours navigateur clic, perte,
   annulation, réduction. Contrôle technique sans nouvelle approbation.
2. [x] Borner les déplacements et le dézoom à la Corse, y compris au
   redimensionnement, plein écran et synchronisation A/B. Preuve : tests de
   limites et manipulation navigateur. Contrôle technique.
3. [x] Comparer les sources historiques et rétablir les dernières informations
   des fiches (coordonnées, tension, postes reliés). Tracer les correspondances
   dans docs/PARITE_FONCTIONNELLE.md. Preuve : tests API concernés et build.
4. [x] Rebuild des applications, vérifications finales, commit/push dev et SHA
   distant. Preuve : tests frontend/backend applicables, git diff --check et
   git ls-remote. La demande existante autorise le push.

Le sous-schéma utilise un marqueur SVG à dimensions écran fixes, pas une image
géographique extensible. Les zooms sont synchrones : les raccords et le poste
sont reprojetés ensemble, sans agrandissement temporaire. Le zoom à la molette
est activé ; les bornes Corse s’appliquent également à cette interaction.


Vérifications de la version finale : 91 tests backend réussis sur la base de test
dédiée (aucun skip), 14 tests frontend réussis, build TypeScript/Vite, lint sans
avertissement et contrôle des différences propres. Dans le navigateur, les
consignations et pertes de DJT passent de 5 à 6 indisponibilités puis reviennent
à 5 après annulation, en conservant les deux pertes de DJL du scénario utilisateur.
Le sous-schéma garde 230 × 236 pixels après deux zooms successifs. Sa croix
« Fermer le schéma » a été actionnée et le calque a disparu immédiatement.

Le contrôle des sources anciennes est détaillé dans PARITE_FONCTIONNELLE.md.

La livraison fonctionnelle est poussée sur dev au commit d01ce4d ; son SHA
distant a été comparé au SHA local. Les instances 8020 (réseau de référence) et
8026 (jeu pédagogique) ont été reconstruites avec la même application.
