# Maquettes interactives — Réseau HTB Corse

Cinq écrans reliés pour présenter la proposition d’interface EDF Corse.
Cette maquette HTML/CSS/JavaScript est autonome : ses données sont fictives et ses
interactions simulent les parcours, sans connexion à l’API du projet.

## Lancer

Depuis la racine du dépôt, avec Python 3 :

```bash
python3 -m http.server 8030 --bind 127.0.0.1 --directory maquettes
```

Ouvrir [la maquette Réseau](http://localhost:8030/?page=reseau).
Aucune installation npm ni base de données n’est nécessaire. Un serveur HTTP
est requis pour charger les modules JavaScript et le contour GeoJSON.

## Écrans et parcours

| Écran | Adresse | Parcours illustré |
| --- | --- | --- |
| Réseau | `?page=reseau` | Carte de Corse, frise horaire, sélection d’ouvrage, fiche et sous-schéma au clic |
| Comparaison | `?page=comparaison` | Deux situations A/B, cartes synchronisées et différences |
| Travaux | `?page=planning` | Programme fictif, calendrier et analyse d’un conflit de consignations |
| Rapports | `?page=rapports` | Prévisualisation d’un rapport A4, choix des sections et formats |
| Réglages | `?page=parametres` | Sources, hypothèses et préférences enregistrées dans le navigateur |

Les téléchargements SVG et PNG produisent une image de la maquette. Les choix
Word/PDF illustrent le parcours cible ; le téléchargement du rapport fournit un
aperçu HTML. Les calculs, imports et exports métier restent dans l’application
fonctionnelle du dépôt.

## Organisation

- `app.js` : navigation, états des écrans et interactions.
- `mapview.js` : cartes Leaflet et sélection des ouvrages.
- `map.js` : schémas SVG et exports d’images.
- `icons.js`, `style.css` : icônes et styles communs.
- `assets/` : ressources locales, contour corse, Leaflet et licences.
- `previews/` : captures des cinq écrans et des fiches de détail.

## Identité visuelle et sources

- [Guide graphique EDF 2025](https://dalkiapolska.com/system/files/2021/2025_edf_graphic-guidelines-2.pdf) : bleu `#001A70`, orange `#FE5815`.
- [Logo EDF](https://commons.wikimedia.org/wiki/File:%C3%89lectricit%C3%A9_de_France_logo.svg), utilisé pour cette proposition de maquette.
- [Work Sans](https://github.com/google/fonts/tree/main/ofl/worksans), utilisée comme police de substitution ; licence OFL dans `assets/WorkSans-LICENSE.txt`.
- [Leaflet](https://leafletjs.com/), licence BSD-2 incluse dans `assets/leaflet/LICENSE`.
- Contour administratif de la Corse : [IGN / data.gouv.fr](https://www.data.gouv.fr/datasets/contours-administratifs), sous [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), provenance intégrée au GeoJSON.
- Fond topographique Esri et contributeurs : connexion Internet nécessaire pour les tuiles. Le contour local reste disponible si elles ne se chargent pas.

Les postes, les lignes, les dates de travaux et les capacités affichées sont
fictifs. Cette proposition ne constitue pas un outil d’exploitation du réseau.
