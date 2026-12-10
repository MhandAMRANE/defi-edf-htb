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

-- Couverture explicite : aucune période d'indisponibilité ne signifie disponible
-- QUE lorsque l'instant appartient à une feuille horaire importée.
CREATE TABLE IF NOT EXISTS couvertures (
    source TEXT NOT NULL CHECK (source IN ('historique','prevision')),
    debut TIMESTAMP NOT NULL,
    fin TIMESTAMP NOT NULL CHECK (fin > debut),
    PRIMARY KEY (source, debut)
);
ALTER TABLE couvertures ADD COLUMN IF NOT EXISTS hypothese TEXT;

CREATE TABLE IF NOT EXISTS evenements_previsionnels (
    id SERIAL PRIMARY KEY,
    ligne_id INTEGER NOT NULL REFERENCES lignes(id) ON DELETE CASCADE,
    debut TIMESTAMP NOT NULL,
    fin TIMESTAMP NOT NULL CHECK (fin > debut),
    duree_heures REAL NOT NULL,
    convention TEXT NOT NULL DEFAULT 'fin exclusive'
);
CREATE OR REPLACE FUNCTION etat_reseau(instant TIMESTAMP)
RETURNS TABLE (ligne_id INTEGER, nom TEXT, etat TEXT, source TEXT, motif TEXT, fin TIMESTAMP)
LANGUAGE sql STABLE AS $$
    SELECT l.id,l.nom,
      CASE WHEN c.source IS NULL THEN 'inconnu' ELSE COALESCE(e.etat,'en_service') END,
      c.source,e.motif,e.fin
    FROM lignes l
    LEFT JOIN LATERAL (
      SELECT cv.source FROM couvertures cv WHERE cv.debut<=instant AND cv.fin>instant
      ORDER BY CASE cv.source WHEN 'historique' THEN 0 ELSE 1 END LIMIT 1
    ) c ON TRUE
    LEFT JOIN LATERAL (
      SELECT et.etat,et.motif,et.fin FROM etats_lignes et
      WHERE et.ligne_id=l.id AND et.source=c.source AND et.debut<=instant AND (et.fin IS NULL OR et.fin>instant)
      ORDER BY CASE et.etat WHEN 'panne' THEN 0 WHEN 'hors_service' THEN 1 ELSE 2 END, et.debut DESC, et.id DESC LIMIT 1
    ) e ON TRUE ORDER BY l.id;
$$;
