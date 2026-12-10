# Risques météo

Le module `backend/meteo.py` relie la météo aux risques du réseau. Il ne modifie pas le moteur N-1 : il lit la
situation calculée par `backend/visualisation.py` et l'enrichit. Adresse : `GET /meteo/risques` (mêmes paramètres
que `/visualisation`). Écran : bloc « Risques météo » sous la carte, case « Risques météo ».

## Les trois risques

| # | Risque | Déclencheur (réglable dans `config/meteo.json`) | Exemple de message |
|---|---|---|---|
| 1 | Ligne critique exposée | Une ligne dont la perte couperait des postes (N-1) subit des rafales ≥ 80 km/h (vigilance) ou ≥ 100 km/h / un orage (danger) | « Poste38-Poste42 : orage, risque de défaut ×19. Si elle tombe, 3 postes coupés, 58,6 MW. » |
| 2 | Chantier sous mauvais temps | Une ligne consignée subit des rafales ≥ 60 km/h ou un orage : le travail en hauteur est suspendu | « Chantier Poste23-Poste44 : rafales de 112 km/h, risque d'interruption. » |
| 3 | Secours aggravé | Un poste coupé, repris par les secours, par grand froid (Tmin < 0 °C : +3 %/°C) ou forte chaleur (Tmax > 35 °C : +2 %/°C) | « Poste28 : -3 °C, 8,9 MW au lieu de 8,2 MW, déficit 1,4 MW au lieu de 0,7 MW. » |

Le multiplicateur de risque de défaut (« ×13 ») vient des taux de `config/fragilite_climatique.json` :
(taux de fond par jour + supplément du jour) / taux de fond par jour. Les lignes souterraines ne sont pas concernées
par le risque 1 (ni vent, ni foudre).

## La source météo dépend de la date

| Date demandée | Source | Prérequis |
|---|---|---|
| Passée | Observation Météo-France, station la plus proche | `python -m scripts.meteo_corse --telecharger` |
| D'aujourd'hui à J+15 | Prévision [Open-Meteo](https://open-meteo.com/) (gratuite, sans clé, CC BY 4.0) : un seul appel pour tous les points, cache de 30 minutes | Accès Internet |
| Au-delà de J+15 (ex. 2027) | Climatologie Météo-France 2005-2024 du mois | `scripts.meteo_corse` |

Si une source échoue (pas d'Internet, pas d'observation ce jour-là), le module passe à la suivante et le signale
dans `avertissements`. Aucune donnée du projet n'est envoyée à Open-Meteo : seulement des coordonnées et une date.

## Tests

```
python -m pytest -q tests/test_meteo.py
```

15 tests, sans base ni Internet (l'appel à Open-Meteo est remplacé par une fausse réponse).

## Limites

- Les seuils (rafales, arrêt de chantier, thermosensibilité) sont des hypothèses à faire valider par EDF.
- Les taux de défaut ne sont pas calés sur l'historique EDF (le classeur ne donne pas la cause des indisponibilités).
- La météo d'une ligne est celle de la station la plus proche de son milieu ; le relief n'est pas pris en compte.
- Les chantiers EDF sont en 2027 : pour eux, seule la climatologie est possible. La prévision sert aux chantiers
  des quinze prochains jours.
