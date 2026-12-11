# Démonstration de 5 minutes

## Préparer avant de présenter

Suivre [Installation](INSTALLATION.md) avec le profil de démo. Vérifier l’en-tête :
**5 postes, 6 lignes, jeu de démonstration**. Utiliser un écran PC et garder la page Rapports
accessible. Aucun import réel n’est nécessaire pendant la présentation.

Ouvrir : `http://localhost:8020/app/?a=2027-01-04T10%3A00`.
Le scénario ci-dessous concerne uniquement le jeu de démonstration livré.

| Temps | Action | Ce qu’il faut montrer |
| --- | --- | --- |
| 0:00–0:40 | Présenter la carte et ouvrir un poste. | On choisit une date. Le circuit A est consigné ; B reste disponible. La configuration des lignes est N−1. |
| 0:40–1:20 | Ouvrir la fiche de Poste03. | Sa demande vaut 20 MW, sa reprise d’hiver 15 MW : le déficit théorique est de 5 MW. Distinguer alimentation par le réseau et capacité de secours. |
| 1:20–2:10 | Simuler la perte de Poste01-Poste02_B. | A déjà consigné + B perdu donnent N−2. Poste02 à Poste05 sont isolés : quatre postes. Retirer ensuite cette simulation. |
| 2:10–2:50 | Ouvrir Comparer et régler B au 4 janvier 2027 à 19 h. | A est remis en service à 18 h, fin exclue. Le panneau B est en configuration N. Une annotation de dégradation peut rester visible : la ligne reste disponible. Les scénarios gardent leurs propres dates. |
| 2:50–3:25 | Choisir le 4 janvier 2025 à 10 h et afficher les transits. | Le transit synthétique de A vaut 13 MW. Une date de 2026 montre au contraire des données inconnues. |
| 3:25–4:00 | Ouvrir Travaux à la semaine du 4 janvier 2027. | Liste et calendrier, bouton Examiner, puis vigilance de la semaine. Déposer `demo/travaux_fictifs.csv` dans l’aperçu, sans cliquer sur Importer. |
| 4:00–4:45 | Revenir au scénario de 2027 puis ouvrir Rapports. | Modèle Carte et schémas : carte datée, contraintes et sous-schémas. Montrer les accès SVG, PNG et Word. Passer à Présentation et montrer l’export PowerPoint. |
| 4:45–5:00 | Ouvrir Réglages et conclure. | Les hypothèses viennent de JSON. Les données de démonstration sont simulées. Les résultats ne valident pas une manœuvre réelle. |

## Si une étape ne donne pas le résultat attendu

- Vérifier le jeu actif : la démonstration ne suppose pas un référentiel de 36 postes.
- Vérifier la date, le panneau A/B et les simulations encore présentes.
- Si la page est hors couverture, revenir à 2025 ou 2027.
- Si le jeu doit être rechargé, le faire avant la présentation, dans la base de démo.
- Préparer les exports avant de présenter pour ne pas dépendre du dialogue de téléchargement.

Les valeurs chiffrées de ce parcours sont contrôlées par les tests du jeu de démonstration
et les tests API. Les autres cas sont dans [Données de démonstration](DONNEES_DEMO.md).
