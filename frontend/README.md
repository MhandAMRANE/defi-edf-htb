# Interface du réseau HTB Corse

La webapp React est servie sous `/app/`. Le menu ouvre les espaces Réseau, Comparer, Travaux, Rapports et Réglages. Chaque lien de scénario conserve la date et les simulations dans son adresse.

## Développement

Démarrer l’API et sa base avec le [guide d’installation](../README.md). Depuis la racine du dépôt, avec Node.js 24 ou supérieur, exécuter les commandes suivantes.

```sh
npm --prefix frontend ci
VITE_API_URL=http://localhost:8000 npm --prefix frontend run dev
```

Ouvrir [la webapp locale](http://localhost:5173/app/). L’instance complète sous Docker sert l’interface et l’API sur le même port.

## Vérification

```sh
npm --prefix frontend test
npm --prefix frontend run lint
VITE_API_URL= npm --prefix frontend run build
```

Les pages sont dans `src/pages`. La carte Leaflet, les fiches et les rapports réutilisent les données de l’API. Les liens des anciens écrans sont traduits par `src/navigation.ts`. Le [guide technique](../docs/TECHNIQUE.md) décrit les sources, les routes et le déploiement.
