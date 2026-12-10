# Vérifications du 10 décembre 2026

Les vérifications ont été faites sur `dev`, avec des bases PostGIS isolées de
celles de l'utilisateur. Aucun document source ni classeur EDF n'a été ajouté au dépôt.

## Tests et compilation

- `DATABASE_URL="$TEST_DATABASE_URL" python -m pytest -q` : **26 tests réussis**, aucun ignoré lors de la passe avec PostGIS.
- `VITE_API_URL= npm --prefix frontend run build` : TypeScript et Vite réussis.
- `npm --prefix frontend run lint` : aucune erreur ni avertissement.
- `ruff check --select F backend commun ingestion scripts tests` : réussi.
- `git diff --check` : réussi.

Les tests couvrent les circuits parallèles, les pertes N-1, la référence aux
sources, les équipements, les bornes temporelles, les déficits hiver/été, les
données manquantes/non finies, la cohérence simulation/rapport, les transits,
les identifiants invalides, l'échappement HTML, les lacunes horaires et l'import
sans indisponibilité. Ils vérifient également le planning importé hors couverture
initiale et les douze mois d'une disponibilité annuelle.

## Classeur de référence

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

## Interface et Linux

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
topologique, aucun calcul électrique ni validation de manœuvre réelle.
