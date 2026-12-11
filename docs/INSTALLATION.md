# Installation

Toutes les commandes partent de la racine du dépôt. La procédure est la même
sur Linux et sur macOS avec Docker Desktop.

## 1. Créer la configuration

Installer Git, Python 3.12+ et Docker avec Compose v2, puis cloner le dépôt.
Vérifier que `docker compose version` et `python3 --version` fonctionnent.

```bash
python3 scripts/configurer.py --profil demo
```

Le script crée `.env.demo`, choisit un mot de passe PostgreSQL et règle
`HTB_CONFIG=config/demo.json`. Il ne lance aucun service et ne modifie aucune base.
Il refuse d’écraser un fichier existant. Ne pas publier ce fichier.

Les ports par défaut sont 8020 pour l’application et 55439 pour PostgreSQL.
Pour les changer avant le premier démarrage :

```bash
python3 scripts/configurer.py --profil demo --port-api 8021 --port-base 55440
```

Dans ce cas, ouvrir l’application sur le port 8021. Les commandes suivantes
restent identiques.

## 2. Construire et charger la démo

```bash
docker compose --env-file .env.demo -p htb-demo up -d --build
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.init_db
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.demo
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.verifier_configuration --base
```

L’initialisation crée les tables manquantes. Le chargement de démo attend une base
vide. Il refuse de remplacer une base déjà remplie sans l’option `--remplacer`.
Utiliser cette option seulement sur une base de démonstration à réinitialiser.

Vérifier [la santé de l’API](http://localhost:8020/sante), puis ouvrir
[l’application](http://localhost:8020/app/). Le jeu de démonstration contient 5 postes et
6 lignes. Il couvre 2025 et 2027 ; 2026 est volontairement sans données.

## 3. Arrêter et mettre à jour

```bash
docker compose --env-file .env.demo -p htb-demo stop
docker compose --env-file .env.demo -p htb-demo up -d --build
```

Le volume PostgreSQL conserve les données. `down -v` supprime ce volume : ne pas
l’utiliser sur une base à conserver. Une mise à jour du code ne recharge pas le
jeu de démonstration.

Pour voir les erreurs :

```bash
docker compose --env-file .env.demo -p htb-demo ps
docker compose --env-file .env.demo -p htb-demo logs --tail 100 api
```

## 4. Utiliser un classeur externe

Créer un profil séparé. Il utilise un autre nom de projet et donc un autre volume.
Choisir des ports libres si la démo reste démarrée.

```bash
python3 scripts/configurer.py --profil reference --port-api 8022 --port-base 55441
docker compose --env-file .env.reference -p htb-reference up -d --build
docker compose --env-file .env.reference -p htb-reference exec api python -m scripts.init_db
```

Le classeur reste hors Git. Pour le vérifier et l’importer depuis le conteneur,
le copier temporairement, puis appeler l’importeur :

```bash
docker compose --env-file .env.reference -p htb-reference cp /chemin/reseau.xlsx api:/tmp/reseau.xlsx
docker compose --env-file .env.reference -p htb-reference exec -u root api chown htb:htb /tmp/reseau.xlsx
docker compose --env-file .env.reference -p htb-reference exec api python -m ingestion.importer_edf /tmp/reseau.xlsx --verifier-seulement
docker compose --env-file .env.reference -p htb-reference exec api python -m ingestion.importer_edf /tmp/reseau.xlsx
```

Un identifiant non reconnu peut demander un complément privé. Voir
[Données et imports](DONNEES.md). Après un import CLI, redémarrer l’API pour vider
ses caches. Pour remplacer un référentiel existant, sauvegarder la base puis
utiliser explicitement `--remplacer`.

## 5. Héberger sur Linux

Compose lie les ports à `127.0.0.1`. Garder PostgreSQL non accessible depuis
Internet. Placer un reverse proxy HTTPS avec authentification devant le port de
l’API. L’API sert aussi les fichiers du navigateur : aucun serveur Node n’est
nécessaire en production.

Sauvegarde du profil de référence, dans un dossier privé :

```bash
mkdir -p sauvegardes
docker compose --env-file .env.reference -p htb-reference exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > sauvegardes/reseau.sql
```

Le dépôt ignore `sauvegardes/`. Tester une restauration sur une base séparée avant
de remplacer une base existante. Les comptes rendus joints aux constats sont en base
et font partie de la sauvegarde.
