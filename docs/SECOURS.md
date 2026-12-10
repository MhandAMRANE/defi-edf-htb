# Solutions de secours

Un incident (une tempête fait tomber une ligne) ou une consignation simulée laisse des postes **coupés** ou
**vulnérables** (une panne de plus les couperait). L'outil cherche comment remettre le réseau en sécurité,
quitte à **restituer des ouvrages en travaux**. Il dit combien de temps cela prend et vérifie que la solution tient
**électriquement**.

- Code : `backend/secours.py` (recherche) et `backend/electrique.py` (physique du réseau)
- Hypothèses : `config/secours.json`
- API : `GET /secours` (avec `poste=` pour centrer la recherche sur un poste)
- Interface : cliquer sur un **poste rouge** (coupé), puis sur **Chercher comment réalimenter …** dans sa fenêtre :
  un panneau prune s'ouvre à gauche, centré sur ce poste

## L'algorithme

1. **Diagnostic.** On cherche :
   - les postes coupés et les postes menacés N-1, par les ponts du graphe (moteur existant) ;
   - en mode tempête (paramètre `tempete=true` de l'API, plus proposé dans l'interface), les **lignes doubles** dont les deux circuits, portés par les mêmes pylônes, peuvent tomber ensemble ;
   - les flux, les tensions et la charge des transformateurs.
2. **Recherche exacte.** On essaie les combinaisons de 1 à 3 ouvrages en travaux à restituer :
   - les ouvrages détruits et ceux déclarés non restituables sont exclus ;
   - les combinaisons sont parcourues des plus petites aux plus grandes ;
   - une combinaison qui contient déjà une solution complète est écartée, car une action de plus ne peut que rallonger le délai ;
   - une action qui n'apporte rien à la combinaison est écartée aussi.

   Dans la littérature, c'est le problème d'*augmentation de la connexité* (« *tree augmentation* ») : il est
   difficile en général, mais exact ici, car il y a peu d'ouvrages en travaux à la fois. Le temps de calcul est
   d'environ 0,1 à 0,5 s sur le réseau réel.
3. **Vérification physique** de chaque combinaison (`electrique.py`) :
   - **Répartition des flux en courant alternatif** (Newton-Raphson). On résout les lois de Kirchhoff avec les
     consommations de la semaine, les productions, les impédances et les capacités des lignes. Le calcul donne :
     - le transit de chaque ligne (MW, MVA, % de sa capacité en été ou en hiver) ;
     - la tension de chaque poste ;
     - les pertes.
   - **Tenue au 2e défaut des transits.** Les *facteurs de report* (LODF) donnent, pour chaque perte possible, la
     charge reportée sur les autres lignes. On la compare à la surcharge temporaire admise (120 %).
   - **Transformateurs.** La puissance appelée par le poste doit rester sous la puissance des transformateurs en service.
4. **Classement.**
   - On garde le **front de Pareto** : les solutions qu'aucune autre ne bat sur tous les critères à la fois. Les
     critères sont : postes coupés, postes menacés, contraintes électriques, délai, nombre d'actions, risque météo.
   - On les trie du plus sûr au plus rapide.
   - **Délai** : les équipes travaillent en parallèle ; chaque restitution est donnée à l'équipe la moins occupée,
     la plus longue d'abord.
   - **Risque météo** : MW qu'on s'attend à perdre aujourd'hui. On le calcule avec la météo **observée** ce
     jour-là (Météo-France), ou la climatologie du mois, et les taux de défaut de `config/fragilite_climatique.json`.
5. **Plan daté.**
   - D'abord, pendant les travaux, la **reprise par le réseau 20 kV** des postes coupés. Elle utilise les liaisons
     de secours HTA vers les voisins encore alimentés, dans la limite de la marge de leurs transformateurs.
   - Si la capacité ne couvre pas l'appel de courant à la remise sous tension (×1,5 après une longue coupure), le
     plan précise de remettre la charge **par paliers**.
   - Ensuite, la restitution de chaque ouvrage et le retour à la sécurité N-1.

## Par le 90 kV ou par le 20 kV : deux onglets

Pour un poste coupé, le panneau présente deux façons de le réalimenter, chacune dans son onglet :

- **Par le réseau 90 kV (HTB)**, en trait plein : on restitue des ouvrages en travaux pour que le poste soit à
  nouveau relié au réseau de transport. C'est l'algorithme décrit plus haut.
- **Par le réseau 20 kV des voisins (HTA)**, en pointillé rond : le poste reste coupé côté 90 kV, mais ses départs
  20 kV sont basculés sur ceux des postes voisins encore alimentés. C'est souvent la seule solution, ou la
  solution d'attente le temps des travaux. Sans solution 90 kV, cet onglet s'ouvre directement.

Dans l'onglet 90 kV, les étapes de reprise 20 kV qui servent d'attente portent l'étiquette « 20 kV ».

### L'algorithme de reprise par le 20 kV (`backend/hta.py`)

1. **Répartition optimale.** On calcule un *flot maximum à coût minimum* (networkx) sur le graphe
   source → voisin → poste coupé → puits :
   - capacité d'un voisin : la marge de ses transformateurs (surcharge temporaire admise) moins sa propre
     consommation ;
   - capacité d'une liaison : celle de la liaison 20 kV, été ou hiver ;
   - capacité du puits : la consommation du poste coupé ;
   - coût d'une liaison : son délai de manœuvre (télécommandée en quelques minutes, sur place en 30 à 90 min).

   On reprend le plus de MW possible et, à égalité, le plus vite. Si plusieurs postes coupés partagent un voisin,
   la répartition est optimale, pas « premier arrivé, premier servi ».
2. **Vérification physique.** Les MW repris sont ajoutés à la consommation des voisins et on recalcule les flux
   du 90 kV. Si une ligne devient surchargée, on plafonne les voisins qui la chargent, puis on relance la
   répartition (3 tours au plus).
3. **Remise sous tension par paliers.** Après une coupure, la reprise appelle environ 1,5 fois la consommation
   normale, parce que les appareils redémarrent tous ensemble. On remet donc la charge par paliers de 15 min, en
   restant dans la capacité des liaisons déjà manœuvrées.
4. **S'il reste un déficit**, deux pistes chiffrées au plus :
   - un délestage tournant, où chaque groupe de clients est coupé à tour de rôle ;
   - des groupes électrogènes mobiles : nombre, taille et délai d'arrivée.

   Ces réglages sont dans `config/secours.json`, rubrique `hta`.

Les liaisons 20 kV et leurs capacités ont été **créées par hypothèse**, car EDF n'a pas fourni le réseau 20 kV.
L'interface le rappelle : les chiffres sont illustratifs.

## D'où vient l'électricité, et pourquoi cette source ?

Pour chaque solution, le panneau répond à trois questions, pour le poste choisi :

- **Les sources.** Elles sont calculées par la méthode du *partage proportionnel* (Bialek, 1996), utilisée pour
  attribuer les flux aux producteurs : à chaque poste, ce qui sort est un mélange, dans les mêmes proportions, de
  ce qui entre. En remontant les flux calculés, on obtient la part de chaque production dans la consommation du
  poste. Elle est affichée en barre avec les pourcentages.
- **Le chemin.** On part du poste et on remonte, ligne par ligne, celle qui apporte le plus d'électricité de la
  source principale. Sur la carte :
  - ⚡ marque la source ;
  - le tracé prune animé suit le sens du courant, avec des flèches ➤ ;
  - ⏱ marque une ligne à restituer.

  Dans le panneau, le même chemin est listé étape par étape, avec les MW et la charge de chaque ligne.
- **Pourquoi cette source.** Personne ne la choisit : l'électricité suit d'elle-même les chemins qui lui résistent
  le moins (lois de Kirchhoff). Elle vient donc surtout d'une production à la fois proche et puissante. L'outil
  indique la distance en lignes et la part de cette production dans la production de l'île.

## Pièges électriques pris en compte

| Piège | Traitement |
|---|---|
| Le chemin de secours doit porter la charge reportée (capacité été / hiver) | calculé (flux AC), ligne surchargée en rouge |
| Le courant se répartit selon les impédances, pas selon le chemin choisi | calculé (lois de Kirchhoff) |
| Une panne de plus pendant le secours | calculé (LODF, surcharge temporaire 120 %) |
| Ligne double : deux circuits sur les mêmes pylônes | mode tempête : testés comme une seule perte |
| Restituer des travaux prend du temps (sécurité des équipes) | délai par type d'ouvrage, modifiable par ouvrage ; ouvrage « non restituable » |
| Marge des transformateurs du poste voisin pour la reprise HTA | calculée |
| Appel de courant à la reprise après une longue coupure | signalé (reprise par paliers) |
| Chute de tension en antenne, hausse de tension due aux câbles | calculées (Newton-Raphson, câbles en modèle en pi) |
| Réglage des protections, équilibre production-consommation | signalés, non calculés |

## Données et hypothèses

- **Grandeurs électriques** (R, X, B, capacités) : créées par `scripts/enrichir_reseau.py`. Sans elles, chaque
  ligne est supposée en Almélec 228 mm² aérien.
- **Production.** Sans sources déclarées, la production est placée sur les **sites publics** des grands moyens de
  production de Corse : thermique et interconnexions SACOI/SARCO, hydraulique du Golo, du Prunelli et du Rizzanese.
  Chaque site est rattaché au poste le plus proche au moment du calcul. Les parts sont des ordres de grandeur de la
  pointe d'hiver ; on peut les remplacer par `production.postes`.
- **Liaisons HTA de secours** : table `liens_secours_hta`, créée par `enrichir_reseau`. Sans elle, on utilise la
  limite de reprise globale du classeur EDF, avec un délai par défaut.
- **Délais de restitution, nombre d'équipes, limites de tension et de surcharge** : `config/secours.json`.

## Appliquer un plan : avant / après

« Appliquer ce plan », ou l'onglet « Le réseau après le plan », simule le plan sur la **carte de gauche**. La carte
de droite garde la situation de départ : on compare avant / après côte à côte, et les deux cartes bougent ensemble.

- Dans la simulation, les ouvrages du plan sont remis en service :
  - une consignation fictive est retirée ;
  - des travaux réels passent en « restitués » (paramètre `restitues` de l'API).
- La carte de gauche reprend les couleurs habituelles (vert, orange, rouge) pour l'état du réseau après le plan.
  Le chemin de l'électricité y reste visible, plus discret : un filet prune avec de petites flèches, l'éclair
  sur la source et un anneau sur le poste réalimenté.
- Au-dessus de la carte, les chiffres avant → après : postes sans alimentation, postes exposés (N-1), ouvrages
  indisponibles.

Rien n'est enregistré, et la carte principale n'est jamais modifiée.
