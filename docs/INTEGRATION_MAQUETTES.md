# Intégration de la plateforme issue des maquettes

Base : `origin/dev` à `7b1857a`, après récupération des ajouts de TRK ; maquettes issues de `feature/maquettes`.

## Périmètre

Adapter les cinq écrans à React et aux données/API existantes : Réseau, Comparaison, Travaux, Rapports et Réglages. Conserver les calculs, imports, annotations, secours, caractéristiques électriques, météo, URL partageables, routes historiques et exports. Les nombres fictifs codés en dur dans les maquettes ne doivent pas remplacer les réponses métier. Aucun changement de modèle électrique ni suppression d’API prévu.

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
