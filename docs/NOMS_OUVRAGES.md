# Noms géographiques des ouvrages

Les 36 postes du référentiel local ont été associés à leur commune par inclusion de leurs coordonnées dans les contours communaux de l’API Découpage administratif, consultée le 11 décembre 2026 :

- https://geo.api.gouv.fr/departements/2A/communes?fields=nom,code&format=geojson&geometry=contour
- https://geo.api.gouv.fr/departements/2B/communes?fields=nom,code&format=geojson&geometry=contour
- Documentation : https://geo.api.gouv.fr/decoupage-administratif/communes

Les correspondances, coordonnées vérifiées et codes INSEE sont conservés dans `frontend/src/composants/communes-postes.ts`. L’association est utilisée uniquement si l’identifiant et les coordonnées correspondent au référentiel vérifié, avec une tolérance de 0,000001 degré. Des coordonnées modifiées ne récupèrent donc pas l’ancienne commune par simple identité de nom.

Le libellé affiche la commune puis la référence, par exemple `Castirla · Poste17`. Les lignes portent les communes des deux extrémités, leurs références et leur circuit, par exemple `Bastia – Furiani · Poste11–Poste21 · circuit A`. Les noms désignent la localisation des coordonnées fournies, pas une dénomination officielle EDF du poste. Les identifiants des données, liens, simulations et requêtes restent ceux du référentiel.

Les libellés sont communs aux cartes, aux fiches, au planning et à la recherche de l’interface. Les exports métier générés par le backend conservent leurs références d’origine. La correspondance reste disponible hors connexion : aucune requête de géocodage n’est exécutée à l’usage de l’application.

Vérification : 117 tests frontend réussis ; compilation et lint réussis ; navigateur local : 36 postes et 48 lignes étiquetés, fiches et recherche par commune vérifiées.
