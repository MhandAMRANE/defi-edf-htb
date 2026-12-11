# Paramétrage sans modifier le code

## Les fichiers

| Réglage | Fichier ou variable |
| --- | --- |
| Connexion, ports et origines autorisées | `.env.demo` ou `.env.reference` |
| Sources, saisons, équipements et annotations | `HTB_CONFIG` : `config/reseau.json` ou `config/demo.json` |
| Règles des schémas internes et ouvrages testés | `HTB_PARAMETRES` : `config/parametres.json` |
| Correspondances privées de postes | `HTB_COMPLEMENTS` ou `config/postes_complements.local.json` |
| Caractéristiques électriques créées | `config/caracteristiques_reseau.json` |
| Délais et recherche de secours | `config/secours.json` |
| Hypothèses de fragilité climatique des secours | `config/fragilite_climatique.json` |

Les JSON sont lisibles et modifiables avec un éditeur de texte. Le dossier
`config/` est monté dans le conteneur : les changements ne demandent pas de
recompiler React. Pour appliquer un ensemble de changements sans ambiguïté,
valider les fichiers puis redémarrer l’API.

Les conditions météo des secours viennent du [service horaire Open-Meteo](METEO.md),
partagé avec la carte : grille, heure, modèle et cache sont communs. Aucun profil
mensuel de démonstration ni repli sur la climatologie importée ne remplace une
heure indisponible. Les coefficients de fragilité restent configurables ; ils
ne changent ni les données Open-Meteo ni leur horizon de disponibilité.

## Créer le fichier d’environnement

```bash
python3 scripts/configurer.py --profil demo
```

Le mot de passe est créé localement. Le script ne l’affiche pas et ne remplace
pas un fichier existant. Les variables utilisées par Compose sont :

| Variable | Rôle |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Identifiants PostgreSQL. |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Accès depuis la machine hôte ; Compose utilise `postgres:5432` entre conteneurs. |
| `API_PORT` | Port de la page et de l’API. |
| `CORS_ORIGINS` | Adresses du navigateur autorisées à appeler l’API. |
| `HTB_CONFIG`, `HTB_PARAMETRES`, `HTB_COMPLEMENTS` | Chemins des JSON. |

`HTB_COMPLEMENTS` est aussi transmis au conteneur par Compose. Si la variable
est vide, l’import cherche d’abord `config/postes_complements.local.json`, puis
le fichier public `config/postes_complements.json`.

`DATABASE_URL` peut remplacer les variables PostgreSQL pour les scripts lancés
sur l’hôte. Ne pas l’utiliser avec la base de l’application pour les tests.
`VITE_API_URL` est un réglage de compilation du navigateur. L’image Docker utilise
une valeur vide : les requêtes partent vers le serveur qui sert la page.

## Exemple de référentiel de démonstration

```json
{
  "sources": ["Poste01"],
  "mois_ete": [5, 6, 7, 8, 9, 10],
  "equipements": [],
  "annotations": []
}
```

`sources` indique d’où le modèle reçoit l’électricité. Sans source renseignée,
le calcul décrit une connectivité à une référence stable ; il ne prouve pas une
alimentation réelle. `mois_ete` sélectionne la limite de reprise d’été ; les autres
mois utilisent la limite d’hiver.

Les équipements configurés peuvent recevoir des périodes `{debut, fin, etat,
motif}`. Les états acceptés sont `en_service`, `travaux`, `panne`, `hors_service`
et `degrade`. Un disjoncteur de transformateur doit référencer un transformateur
du même poste. Voir le fichier d’exemple `config/demo.json` pour un exemple complet.

## Schémas et perte supplémentaire

Dans `config/parametres.json` :

- `modele_postes` règle le nombre de barres, les transformateurs et leur puissance.
- `postes` contient les exceptions par identifiant de poste.
- `analyse_n1.types_ouvrages` choisit les types d’ouvrages retirés un par un lors du
  test de perte supplémentaire. La clé technique garde ce nom pour compatibilité.

Cette liste ne définit pas la configuration courante N−k : celle-ci vient du
nombre de lignes réellement indisponibles à la date et dans la simulation choisies.

## Vérifier et appliquer

Pour le profil de démo :

```bash
docker compose --env-file .env.demo -p htb-demo exec api python -m scripts.verifier_configuration --base
docker compose --env-file .env.demo -p htb-demo restart api
```

Le contrôle `--base` vérifie les références des équipements dans le réseau chargé.
Il ne certifie pas les hypothèses électriques. Modifier une variable de Compose
demande `up -d` pour recréer le conteneur ; un simple `restart` ne recharge pas ses
variables d’environnement.

Les préférences de Réglages sont enregistrées dans le navigateur. Elles ne changent
pas les JSON du serveur. Le panneau permet de consulter et d’exporter les hypothèses,
pas de les enregistrer sur le serveur.
