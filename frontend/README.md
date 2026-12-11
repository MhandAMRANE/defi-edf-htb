# Interface navigateur

React, TypeScript, Leaflet et Vite. La version construite est servie par FastAPI
sous `/app/`. Pour démarrer le projet complet, suivre le [README principal](../README.md).

## Développer l’interface

Prérequis : Node.js 24+ et une API déjà démarrée.

```bash
npm ci
VITE_API_URL=http://localhost:8020 npm run dev -- --host 127.0.0.1
```

Ouvrir l’URL affichée par Vite, avec le chemin `/app/`. Ajouter cette origine à
`CORS_ORIGINS` du serveur puis recréer son conteneur si nécessaire.

```bash
npm test
npm run lint
npm run build
```

Pour construire une interface servie par le même serveur que l’API :

```bash
VITE_API_URL='' npm run build
```

`src/pages/` contient les écrans. `src/composants/` contient les cartes et les
fiches. Les paramètres de scénario et de rapport sont dans l’URL. Les préférences
d’affichage sont locales au navigateur. Les tests Node sont dans `tests/`.
