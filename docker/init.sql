-- =====================================================================
--  Base du réseau HTB corse. Exécuté automatiquement au 1er démarrage.
-- =====================================================================

-- PostGIS : permet de stocker des positions (points) et des tracés (lignes).
CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Les postes : les "carrefours" du réseau
CREATE TABLE postes (
    id          SERIAL PRIMARY KEY,           -- numéro automatique
    code        TEXT UNIQUE,                  -- identifiant d'EDF (s'il existe)
    nom         TEXT NOT NULL,
    tension_kv  INTEGER,                      -- tension en kilovolts
    position    geometry(Point, 4326)         -- point GPS (4326 = latitude/longitude)
);

-- 2. Les lignes : les "routes" de l'électricité entre deux postes
CREATE TABLE lignes (
    id               SERIAL PRIMARY KEY,
    code             TEXT UNIQUE,                         -- identifiant d'EDF
    nom              TEXT,
    poste_depart_id  INTEGER REFERENCES postes(id),       -- relie la ligne à ses postes
    poste_arrivee_id INTEGER REFERENCES postes(id),
    tension_kv       INTEGER,
    type_pose        TEXT CHECK (type_pose IN ('aerien', 'souterrain')),
    trace            geometry(Geometry, 4326)             -- le tracé sur la carte
);

-- 3. Le journal des imports (quel fichier, combien de lignes, quelles erreurs)
CREATE TABLE imports (
    id          SERIAL PRIMARY KEY,
    fichier     TEXT,
    source      TEXT,                          -- historique ou prevision
    nb_lignes   INTEGER,
    nb_erreurs  INTEGER,
    rapport     TEXT,                          -- détail des erreurs trouvées
    importe_le  TIMESTAMP DEFAULT NOW()
);

-- 4. Les états des lignes : LE cœur de l'application
--    Une ligne de cette table = "telle ligne était (ou sera) dans tel état
--    entre telle date et telle date".
--    Le passé (base historique) et le futur (travaux prévus) sont rangés
--    ici de la même façon : seule la colonne "source" les distingue.
--    Si aucune période ne couvre un instant, la ligne est EN SERVICE.
CREATE TABLE etats_lignes (
    id          SERIAL PRIMARY KEY,
    ligne_id    INTEGER NOT NULL REFERENCES lignes(id),
    etat        TEXT NOT NULL CHECK (etat IN ('en_service', 'travaux', 'panne', 'hors_service')),
    debut       TIMESTAMP NOT NULL,
    fin         TIMESTAMP,                     -- vide = pas encore terminé
    source      TEXT NOT NULL CHECK (source IN ('historique', 'prevision')),
    motif       TEXT,                          -- ex. "remplacement d'isolateurs"
    import_id   INTEGER REFERENCES imports(id),
    CHECK (fin IS NULL OR fin > debut)         -- une période ne peut pas finir avant de commencer
);

-- Index : accélère la recherche "quel état pour cette ligne à cet instant ?"
CREATE INDEX idx_etats_ligne_periode ON etats_lignes (ligne_id, debut, fin);

-- 5. La fonction clé : l'état de TOUT le réseau à un instant donné
--    Utilisation :  SELECT * FROM etat_reseau('2026-01-15 10:00');
CREATE FUNCTION etat_reseau(instant TIMESTAMP)
RETURNS TABLE (ligne_id INTEGER, nom TEXT, etat TEXT, source TEXT, motif TEXT, fin TIMESTAMP)
LANGUAGE sql STABLE AS $$
    SELECT
        l.id,
        l.nom,
        COALESCE(e.etat, 'en_service'),        -- aucune période trouvée -> en service
        e.source,
        e.motif,
        e.fin
    FROM lignes l
    LEFT JOIN LATERAL (                        -- pour CHAQUE ligne, on cherche la période
        SELECT et.etat, et.source, et.motif, et.fin   -- qui contient l'instant demandé
        FROM etats_lignes et
        WHERE et.ligne_id = l.id
          AND et.debut <= instant
          AND (et.fin IS NULL OR et.fin > instant)
        ORDER BY et.debut DESC                 -- s'il y en a plusieurs : la plus récente
        LIMIT 1
    ) e ON TRUE
    ORDER BY l.id;
$$;