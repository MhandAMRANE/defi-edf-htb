# Interface du réseau HTB Corse

La webapp React est servie sous `/app/`. Le menu ouvre les espaces Réseau, Comparer, Travaux, Rapports et Réglages. Chaque lien de scénario conserve la date et les simulations dans son adresse.

## Développement

La [webapp locale](http://localhost:8020/app/) et l’API sont servies par le même projet Docker Compose. Après une modification de l’interface, exécuter `docker compose up -d --build api` depuis la racine. Le [guide d’installation](../README.md) décrit le premier démarrage.

Pour lancer les contrôles ci-dessous sur l’hôte, installer les dépendances avec Node.js 24 ou supérieur et `npm --prefix frontend ci`.

## Vérification

```sh
npm --prefix frontend test
npm --prefix frontend run lint
VITE_API_URL= npm --prefix frontend run build
```

Les pages sont dans `src/pages`. La carte Leaflet, les fiches et les rapports réutilisent les données de l’API. Les liens des anciens écrans sont traduits par `src/navigation.ts`. Le [guide technique](../docs/TECHNIQUE.md) décrit les sources, les routes et le déploiement.
