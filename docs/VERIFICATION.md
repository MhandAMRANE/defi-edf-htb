# Vérifications du 10 décembre 2026

Les vérifications ont été faites sur `dev`, avec des bases PostGIS isolées de
celles de l'utilisateur. Aucun document source ni classeur EDF n'a été ajouté au dépôt.

## Interface intégrée aux maquettes, après les ajouts TRK

- Base de départ `origin/dev` : `7b1857a`. Intégration sur worktree isolé puis sur `dev`.
- **86 tests backend réussis**, aucun ignoré, sur la base de test séparée `htb_ui_integration_test`.
- **6 tests frontend réussis** : conservation des anciens liens A/B et des simulations,
  consignations et restitutions ; rejet des dates et listes invalides sans perte silencieuse.
- Build de production et lint vérifiés. Les cinq espaces chargent les API existantes.
- Contrôles navigateur : fiche Poste03, perte de B (quatre postes isolés), solution
  de secours et vue après le plan, comparaison depuis secours, permutation A/B,
  historique/disponibilité et outils de chantier, lecture continue, réglages,
  planning, aperçu CSV avec deux chantiers reconnus et deux avertissements.
- Rapport réel prévisualisé et Word téléchargé avec la perte simulée de B ; les
  autres formats gardent les routes métier couvertes par les tests backend.
- La migration `scripts.init_db` a été appliquée sans effacer les données de démonstration.

Voir la [matrice de conservation](INTEGRATION_MAQUETTES.md).

## Prototype unifié

- `DATABASE_URL="$TEST_DATABASE_URL" python -m pytest -q tests demo/test_donnees_demo.py` a réussi sur une base PostGIS jetable. **66 tests**, aucun ignoré.
- `VITE_API_URL= npm --prefix frontend run build` et `npm --prefix frontend run lint` ont réussi.
- `ruff check --select F backend commun ingestion scripts tests demo` et `git diff --check` ont réussi.
- L'instance Docker de démonstration a chargé 5 postes, 6 lignes, 22 événements,
  12 contraintes et 52 560 mesures horaires fictives. Le script de vérification
  a résolu les références de 43 ouvrages dans ce modèle.
- Dans le navigateur, une ouverture de circuit a affiché les contraintes au clic.
  La simulation de la perte de B a isolé quatre postes, et la comparaison A/B
  a affiché un tableau des différences. L'historique et la disponibilité ont
  chargé depuis la fiche de ligne. Le contour local est resté visible après
  désactivation des tuiles OpenStreetMap.
- Les requêtes HTTP ont vérifié le retour en service à la borne exclusive,
  les alternatives de secours et les exports SVG et PNG. Le rapport Word
  du scénario daté a été ouvert et rendu en sept pages, avec la carte et
  cinq sous-schémas. La base EDF a conservé son instance séparée.

## Vérification précédente du classeur de référence

Import complet dans une base de vérification distincte :

| Élément | Résultat |
| --- | ---: |
| Postes | 36 |
| Lignes | 48 |
| Intervalles historiques 2025 | 160 |
| Intervalles prévisionnels 2027 | 66 |
| Événements prévisionnels validés | 66 |
| Mesures de transit | 420 480 |
| Contraintes | 125 |
| Postes avec consommation/reprise | 28 |

Le référentiel privé d'alias a été conservé dans un fichier local ignoré par Git.
Les situations, comparaisons, statistiques et rapports ont répondu correctement
sur le classeur importé. Cette vérification établit le fonctionnement de l'import,
pas la validité métier de l'alias ni des données techniques absentes.

## Vérification précédente de l'interface et de Linux

Parcours vérifié dans un navigateur : circuit A consigné, perte supplémentaire
de B, quatre postes isolés, reprise partielle avec déficit de 5 MW, réinitialisation,
perte d'un DJ transformateur, affichage des mesures historiques, sélection,
contraintes et sous-schémas. Les téléchargements SVG, PNG et HTML ont réussi.
Le PNG a été inspecté visuellement.

`docker build` a réussi. Le conteneur API s'exécute avec l'utilisateur `htb`
non root ; `/sante`, `/app/`, une route d'interface interne, `/situation` et
l'export de rapport ont été vérifiés via HTTP. La configuration Compose a été
validée avec `docker compose --env-file .env.example config --quiet`.

Les limites du modèle sont détaillées dans [LIMITES.md](LIMITES.md) : analyse
topologique pour les indicateurs généraux, calcul électrique indicatif dans les
solutions de secours sur caractéristiques hypothétiques ; aucune validation de
manœuvre réelle.
