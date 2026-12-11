# Réseau HTB Corse — défi EDF

Cette application affiche l’état d’un réseau électrique à une date donnée.
Elle permet de comparer deux situations, simuler des indisponibilités, consulter
les travaux et exporter une carte ou un rapport.

Le dépôt contient un **jeu de démonstration de 5 postes et 6 lignes**. Aucun classeur EDF
n’est nécessaire pour essayer l’application. Les fichiers de référence externes
et les réglages privés restent hors Git.

## Démarrer la démonstration

Prérequis : Git, Python 3.12 ou plus récent, Docker et Docker Compose v2.
Python sert ici à créer la configuration. Les autres dépendances sont dans Docker.

```bash
git clone https://github.com/MhandAMRANE/defi-edf-htb.git
cd defi-edf-htb
python3 scripts/configurer.py --profil demo
docker compose --env-file .env.demo -p htb-demo up -d --build
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.init_db
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.demo
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.verifier_configuration --base
```

Ouvrir [l’application](http://localhost:8020/app/) puis choisir le **4 janvier 2027
à 10 h**. L’en-tête doit indiquer le jeu de démonstration, 5 postes et 6 lignes.
La [démonstration de 5 minutes](docs/DEMONSTRATION.md) décrit les actions à montrer.

Si le port 8020 ou 55439 est déjà utilisé, choisir d’autres ports à la création
de la configuration. Exemple :

```bash
python3 scripts/configurer.py --profil demo --port-api 8021 --port-base 55440
```

Ne pas relancer cette commande pour modifier un fichier existant : le script
refuse de l’écraser. Modifier alors `.env.demo`. Voir [Installation](docs/INSTALLATION.md).

## Ce que l’on peut faire

| Espace | Usage |
| --- | --- |
| Réseau | Choisir une date, ouvrir les postes, simuler des pannes ou des consignations, lire la heatmap. |
| Comparer | Afficher deux situations A/B avec des dates et des simulations distinctes. |
| Travaux | Consulter une semaine, vérifier un CSV/Excel et importer les chantiers sans erreur. |
| Rapports | Choisir les rubriques et produire un rapport Word, HTML/PDF ou une présentation PowerPoint. |
| Réglages | Changer l’affichage local et consulter les hypothèses du serveur. |

**N−k** signifie que k lignes sont indisponibles. L’application distingue les
pannes, les consignations et les ouvertures. Le **test d’une perte supplémentaire**
est un autre calcul : il retire un ouvrage encore disponible et regarde les postes
qui perdraient leur alimentation.

## Documentation

- [Guide de lecture et liste des livrables](docs/README.md)
- [Installation locale et serveur Linux](docs/INSTALLATION.md)
- [Utilisation et exports](docs/UTILISATION.md)
- [Architecture et structure du code](docs/ARCHITECTURE.md)
- [Paramétrage sans modifier le code](docs/CONFIGURATION.md)
- [Données et imports](docs/DONNEES.md)
- [Documentation technique](docs/TECHNIQUE.md) et [API](docs/API.md)
- [Jeu de démonstration et résultats attendus](docs/DONNEES_DEMO.md)
- [Tests et vérifications](docs/VERIFICATION.md)
- [Limites du prototype](docs/LIMITES.md)
- [Correspondance avec les rendus attendus](docs/LIVRAISON.md)
- [Audit final du rendu](docs/AUDIT_FINAL.md)

## Avant toute utilisation réelle

Le projet est un prototype pédagogique. Les schémas internes et une partie des
caractéristiques électriques sont des hypothèses. Les résultats ne valident pas
une manœuvre. L’application n’a pas de comptes utilisateurs : sur un serveur,
l’accès doit être limité par un reverse proxy avec authentification et HTTPS.
