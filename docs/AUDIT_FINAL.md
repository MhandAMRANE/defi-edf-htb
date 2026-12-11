# Audit du rendu — 11 décembre 2026

L’audit porte sur les deux pages de l’énoncé fournies : « Problématique — Défi »
et « Rendus attendus ». Les contrôles ont été réalisés sur une copie isolée,
avec des bases neuves et des données de démonstration.

Aucun manque bloquant trouvé dans ce périmètre après les corrections ci-dessous.
Le projet reste un prototype, avec les limites décrites dans [Limites](LIMITES.md).

## Fonctions demandées

| Demande de l’énoncé | État et preuve |
| --- | --- |
| Afficher le réseau à une date et une heure choisies | Vérifié en 2025 et 2027 ; une date de 2026 reste hors couverture. Frise contrôlée avant, pendant et après un chantier. |
| Naviguer entre historique et prévisionnel | Couvertures séparées en base. Le transit historique de la démonstration vaut 13 MW à l’heure prévue. |
| Comparer deux états du réseau | Parcours A/B vérifié dans le navigateur : A au 4 janvier 2027 à 10 h, B à 19 h. Dates et états restent distincts. |
| Afficher les lignes, les postes, leurs noms et les transformateurs par couches | Couches présentes dans l’interface et schémas internes issus du modèle. Recherche par type d’ouvrage disponible. |
| Distinguer lignes en service, ouvertes pour travaux et états spéciaux | États de consignation, panne, ouverture et dégradation gérés. La dégradation conserve la disponibilité de la ligne. |
| Lire l’historique depuis une base de données | PostgreSQL/PostGIS, périodes de couverture et états datés. Import initial de référence vérifié sur une base vide. |
| Importer le programme prévisionnel | Aperçu CSV et XLSX, erreurs signalées, enregistrement et dédoublonnage vérifiés sur le serveur de démonstration. |
| Montrer les impacts, contraintes et sous-schémas | Consignation de A puis perte de B : N−2 et quatre postes coupés. Contraintes présentes dans les fiches et le rapport Word, avec les sous-schémas des postes concernés. |
| Ajouter une couche de transits issus d’une autre base | Transits historiques enregistrés en base et affichables. Les valeurs absentes restent inconnues. |
| Exporter en vectoriel, en image et en document Word | SVG et PNG produits et relus. Word « carte et schémas » téléchargé : carte datée, contraintes et cinq sous-schémas ; ses six pages ont été rendues et inspectées. |

## Rendus attendus

| Livrable | Fichiers et vérification |
| --- | --- |
| Web app PC, locale ou sur Linux | [Installation](INSTALLATION.md), Dockerfile et Compose. Construction des conteneurs Linux et démarrage sur volume neuf réussis. Parcours des cinq espaces vérifié dans le navigateur. |
| Formats de sortie demandés | SVG, PNG et DOCX vérifiés. Les sorties HTML/PDF par impression, CSV et PowerPoint sont aussi décrites dans [Utilisation](UTILISATION.md). |
| Paramétrage sans modifier le code | [Configuration](CONFIGURATION.md), variables et JSON. Transmission du fichier de correspondance des postes corrigée et testée. |
| Git, documentation technique et données anonymisées | [Architecture](ARCHITECTURE.md), [Technique](TECHNIQUE.md), [API](API.md), jeu de démonstration et contrôle des fichiers candidats à la publication. |
| Scripts de paramétrage, création de base et import | `scripts/configurer.py`, `scripts/init_db.py`, `scripts/verifier_configuration.py`, `ingestion/importer_edf.py` et `scripts/demo.py`. Commandes exécutées sur les bases isolées. |
| Démonstration de 5 minutes, README, architecture et limites | [Scénario chronométré](DEMONSTRATION.md), [README](../README.md), [Architecture](ARCHITECTURE.md) et [Limites](LIMITES.md). Le scénario est prévu pour une présentation en direct. |

## Corrections réalisées

- Docker transmet maintenant `HTB_COMPLEMENTS` à l’importeur. Avant la correction,
  un chemin personnalisé dans le fichier d’environnement était ignoré.
- Une valeur vide de cette variable conserve la recherche du fichier par défaut.
  Avant la correction, elle désignait un dossier et faisait échouer l’import.
- Les libellés des sous-schémas tiennent dans leur colonne. L’identifiant et la
  puissance des transformateurs occupent des lignes distinctes.
- L’ancien titre « Analyse N−1 » du PowerPoint devient « Perte supplémentaire ».
  La configuration N−k reste affichée séparément. Le texte de l’API a aussi été clarifié.
- Les aides de la heatmap et des travaux utilisent une icône de question, avec
  une infobulle et un nom accessible. Ouverture au clavier et fermeture vérifiées.

Les quatre régressions fonctionnelles ont été reproduites par des tests en échec,
puis vérifiées après correction. Les changements d’icônes ont été contrôlés dans le navigateur.

## Résultats des contrôles

| Commande ou parcours | Résultat |
| --- | --- |
| `python scripts/tester_postgres.py` | 258 tests réussis, aucun ignoré ; conteneur de test supprimé après exécution. |
| `npm --prefix frontend test` | 116 tests réussis, aucun ignoré. |
| `npm --prefix frontend run lint` | Aucune erreur. |
| `npm --prefix frontend run build` | Compilation TypeScript et Vite réussie. |
| `python3 scripts/verifier_livraison.py` | Liens locaux présents, aucun fichier interdit trouvé par les règles du script. |
| Démo Docker neuve | 5 postes, 6 lignes, 43 ouvrages du modèle ; N−1, N−2, quatre postes coupés, déficit de 5 MW pour Poste03 et retour à N contrôlés. |
| Import initial du référentiel | Huit feuilles d’exemple relues puis importées dans une autre base vide : deux postes, une ligne et deux transits. |
| Exports réels de l’application | SVG/PNG relus ; Word de six pages et PowerPoint de neuf diapositives ouverts par LibreOffice, rendus et inspectés. Carte du PowerPoint horizontale, libellés droits. |

## Avant la présentation

Répéter le [parcours de cinq minutes](DEMONSTRATION.md) sur le PC utilisé pour le rendu.
Préparer les exports avec le jeu de démonstration et revenir au 4 janvier 2027 à 10 h.
Le dépôt fournit le scénario de présentation ; cet audit ne produit pas de vidéo.

Le contrôle des fichiers ne garantit pas à lui seul l’anonymisation des textes libres.
Les fichiers publiés ont aussi été relus. Les classeurs externes et configurations
privées restent hors de la remise.

Les essais ont utilisé des conteneurs Linux sur Docker depuis macOS. Une installation
directe des dépendances sur un hôte Linux et l’ouverture dans Microsoft Office n’ont
pas été exécutées pendant cet audit.
