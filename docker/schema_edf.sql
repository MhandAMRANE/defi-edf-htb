-- Tables ajoutées pour les données EDF (en plus de celles de init.sql).
-- "IF NOT EXISTS" : on peut relancer ce fichier sans rien casser.
-- Il est exécuté automatiquement par ingestion/importer_edf.py.

-- Un poste dont la position n'est pas fournie par EDF (ex. LORETO) est placé à la main
-- (config/postes_complements.json) : on le marque pour l'afficher différemment.
ALTER TABLE postes ADD COLUMN IF NOT EXISTS position_estimee BOOLEAN NOT NULL DEFAULT FALSE;

-- Puissance qui passe dans chaque ligne, heure par heure (feuille lignes_puissance_histo), en MW.
CREATE TABLE IF NOT EXISTS transits (
    ligne_id INTEGER   NOT NULL REFERENCES lignes(id) ON DELETE CASCADE,
    instant  TIMESTAMP NOT NULL,
    mw       REAL      NOT NULL,
    PRIMARY KEY (ligne_id, instant)
);

-- Contraintes associées à la consignation d'une ligne (feuille contraintes_texte).
CREATE TABLE IF NOT EXISTS contraintes (
    id       SERIAL PRIMARY KEY,
    ligne_id INTEGER NOT NULL REFERENCES lignes(id) ON DELETE CASCADE,
    numero   INTEGER NOT NULL,
    texte    TEXT    NOT NULL
);

-- Consommation de pointe du soir (Q80) de chaque poste, semaine par semaine, en MW
-- (feuille contrainte_postes_antenne).
CREATE TABLE IF NOT EXISTS consommations (
    poste_id INTEGER NOT NULL REFERENCES postes(id) ON DELETE CASCADE,
    semaine  INTEGER NOT NULL CHECK (semaine BETWEEN 1 AND 53),
    mw       REAL    NOT NULL,
    PRIMARY KEY (poste_id, semaine)
);

-- Ce que les secours peuvent reprendre si le poste perd son alimentation (limites N-2), en MW.
CREATE TABLE IF NOT EXISTS reprises (
    poste_id     INTEGER PRIMARY KEY REFERENCES postes(id) ON DELETE CASCADE,
    limite_hiver REAL,
    limite_ete   REAL
);
