# Constats de réunion

Les équipes analysent le réseau à une date, en discutent en réunion, puis enregistrent ce qu'elles ont conclu.
Quand la même situation revient, par exemple dans le prévisionnel, l'outil le signale et permet de relire le
constat et de comparer les deux dates.

## La même situation

Une situation est identifiée par son **empreinte** : l'ensemble exact des ouvrages indisponibles (lignes,
disjoncteurs, jeux de barres, transformateurs), consignations simulées comprises. Deux dates qui ont la même
empreinte ont le même schéma de réseau.

L'empreinte est calculée par `visualisation.signature`. Elle est renvoyée par `/visualisation` (champ
`signature`) et par chaque segment de `/frise`.

Ce qui n'entre pas dans l'empreinte :
- la consommation, qui change avec la semaine ;
- la saison, qui change les limites de reprise.

Le constat reste donc à relire avec ces écarts en tête. La comparaison côte à côte les montre.

## Dans l'interface

- **Enregistrer** : sous la synthèse de la carte, le bouton « + Enregistrer un constat de réunion sur cette
  situation ».
  Le formulaire demande :
  - un titre ;
  - ce qui a été dit ou décidé ;
  - l'auteur ;
  - la date de la réunion ;
  - un compte rendu joint, au choix (PDF, Word, OpenDocument, texte ; 10 Mo au plus).

  Il faut au moins le texte ou le fichier. La simulation en cours (consignations, pertes) fait partie de la
  situation enregistrée.
- **Repérer les mêmes situations** : sur la barre du temps, toutes les périodes de l'année qui ont **la même
  situation que la date regardée** sont encadrées en encre, avec un trait au-dessus pour que les périodes
  courtes restent visibles. Sous la barre, une ligne indique combien de périodes et combien de jours au total :
  on voit ainsi si la situation est récurrente.
- **Repérer les constats** : parmi ces périodes de même situation, celles où un constat a été fait sont encadrées
  **en bleu**. Les constats d'une autre situation ne sont pas montrés.
  - Un clic sur cette case ouvre la fiche du constat : son texte, le compte rendu joint, et les actions
    **Visualiser cette date**, **Comparer avec** la date regardée, **Enregistrer sur l'ordinateur** (le constat
    en Markdown), **Modifier** (titre, texte, auteur, date, remplacer ou retirer le compte rendu) et
    **Supprimer**. La comparaison met la date regardée en A et la date du constat (avec sa
    simulation) en B.
  - Si un constat porte sur la situation regardée mais date d'une autre année (par exemple un constat
    historique de 2025 quand on regarde le prévisionnel 2027), un lien sous la barre ouvre la même fenêtre.
- **Bandeau** : à une date dont la situation a un constat, un bandeau sous la synthèse le rappelle. Il permet
  de le lire, de télécharger le compte rendu joint et de lancer la comparaison.

## Stockage

Les constats sont dans la table `constats`, créée automatiquement au premier usage et décrite aussi dans
`docker/schema_edf.sql`. Les fichiers joints y sont stockés tels quels.

Le téléchargement se fait toujours en pièce jointe, avec l'en-tête `nosniff`. Seules les extensions .pdf, .docx,
.odt, .txt et .md sont acceptées.

Les constats restent dans la base locale : ils ne sont pas dans le dépôt Git.
