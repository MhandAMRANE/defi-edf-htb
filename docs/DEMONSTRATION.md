# Démonstration fonctionnelle — cinq minutes

## Présentation du réseau de référence

Ouvrir la [webapp locale](http://localhost:8020/app/). L’en-tête indique
« Réseau de référence », 36 postes et 48 lignes.

| Chronomètre | Manipulation dans la webapp |
| --- | --- |
| 0:00–1:00 | Ouvrir un poste sur la carte, sélectionner un équipement, puis fermer son schéma. |
| 1:00–2:00 | Basculer entre Historique et Prévisionnel et lire la date et la couverture des données. |
| 2:00–3:00 | Ouvrir Comparer, choisir une autre date en B et déplacer les cartes synchronisées. |
| 3:00–4:00 | Consulter le programme d’une semaine dans Travaux et ouvrir une fiche depuis un événement. |
| 4:00–5:00 | Ouvrir Rapports et afficher le rapport HTML ou télécharger le document Word de la situation sélectionnée. |

## Scénario reproductible sur les données fictives

Les valeurs ci-dessous correspondent au jeu synthétique de cinq postes.
Ce jeu et les vérifications isolées sont décrits dans [Données de démonstration](DONNEES_DEMO.md).
Le point de départ du scénario est le 4 janvier 2027 à 10 h, sans simulation
supplémentaire. Le fichier d’exemple est `demo/travaux_fictifs.csv`.

| Chronomètre | Action | Résultat attendu |
| --- | --- | --- |
| 0:00–0:40 | Présenter la carte au 4 janvier 2027 à 10 h. Cliquer sur A, puis sur un poste. | A est réellement consigné **dans le jeu fictif**, B reste disponible. Les fenêtres apparaissent au clic. Lire l'avertissement sur les schémas internes générés. |
| 0:40–1:20 | Ouvrir le détail de `Poste03`, ses chemins, sa consommation et ses secours. | Charge **20 MW**, reprise d'hiver **15 MW**, déficit **5 MW**. Montrer les capacités cibles fictives : transfert HTA **22 MW** (charge couverte) ou production mobile **12 MW** (charge partiellement couverte). |
| 1:20–2:10 | Sélectionner `Poste01-Poste02_B` et simuler sa perte. Revenir au détail de `Poste03`. | A déjà indisponible + B simulé isolent **Poste02 à Poste05**, soit quatre postes. Le bilan décrit les besoins de reprise ; il ne valide aucune manœuvre. Retirer ensuite cette simulation. |
| 2:10–2:50 | Ajouter la comparaison et fixer B au 4 janvier 2027 à 19 h. | A est revenu en service à 18 h, borne exclusive. Les cartes partagent leur cadrage et estompent les états inchangés. Chaque panneau conserve son propre scénario. Fermer la comparaison. |
| 2:50–3:35 | Passer au 4 janvier 2025 à 10 h, activer les transits et ouvrir le circuit A. Comparer avec 13 h. | Le transit synthétique de A vaut **13 MW à 10 h**. L'antenne `Poste03-Poste05` est en panne de 8 h à 12 h ; elle est rétablie à 13 h. Les graphiques disposent de valeurs sur toute l'année 2025. |
| 3:35–4:20 | Dans la fiche d'une ligne, afficher historique et disponibilité, puis montrer les outils de chantier. | Historique complet, disponibilités mensuelles, simulation début/fin et recherche de créneaux. Ces statistiques concernent les données enregistrées. Les calculs de chantier restent virtuels. |
| 4:20–4:45 | Revenir au 4 janvier 2027 à 10 h, simuler B et exporter une carte PNG/SVG ou le rapport HTML/Word. | L'export correspond au scénario du panneau et reprend les avertissements. Le HTML est imprimable en PDF ; les formats de la nouvelle vue contiennent carte, état, alertes et bilans. |
| 4:45–5:00 | Dans Planning des travaux, déposer `demo/travaux_fictifs.csv` et afficher l'aperçu. | Les deux lignes sont reconnues. Le premier chantier chevauche A ; le conflit topologique est visible. L'aperçu n'écrit rien en base. |

## Cas complémentaires préparés

| Date ou manipulation | Intérêt pédagogique |
| --- | --- |
| 14 septembre 2027 à 11 h | A et B ont deux chantiers fictifs simultanés : les quatre postes aval sont isolés sans ajouter de simulation. |
| 22 juillet 2027 à 10 h | Travaux fictifs sur l'antenne de Poste05 ; reprise locale nulle dans ce jeu. |
| Une date de 2026 | États inconnus et risques non évalués : l'absence de couverture ne devient pas un réseau sûr. |
| Dans le schéma de Poste03, consigner son unique disjoncteur de transformateur, `DJTR03` dans le référentiel explicite | Démontrer la perte de desserte locale selon le modèle hypothétique. Retirer ensuite cet ajout. |
| Simuler un ouvrage avec début et fin | Montrer son activation uniquement dans l'intervalle choisi, et la conservation des données de référence. |

N-1 désigne une perte supplémentaire. Les transits sont des séries synthétiques
déterministes, sans calcul de flux. Les reprises et leurs alternatives sont des
capacités pédagogiques ; elles ne prouvent ni un raccordement réel ni la
disponibilité simultanée de moyens partagés. La démonstration ne contient aucune
donnée d'exploitation ni cartographie d'un réseau EDF.
