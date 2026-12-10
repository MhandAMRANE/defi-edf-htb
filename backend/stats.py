"""Statistiques sur l'historique du réseau : disponibilité des lignes, pannes, chantiers.

La DISPONIBILITÉ d'une ligne = la part du temps où elle était en service.
Calcul : 100 % - (durée cumulée des pannes et travaux sur la période / durée de la période).
"""

from datetime import datetime
from math import isclose

from sqlalchemy import text

def lire(conn, sql: str, params: dict) -> list[dict]:
    return [dict(r._mapping) for r in conn.execute(text(sql), params)]


def disponibilite_ligne(conn, ligne_id: int, debut: datetime, fin: datetime) -> dict:
    """Disponibilité d'une ligne sur la période, au total et mois par mois, + dernier et prochain événement."""
    total_h = (fin - debut).total_seconds() / 3600
    mois = lire(
        conn,
        """
        WITH mois AS (
            SELECT greatest(m, CAST(:d AS timestamp)) AS d,
                   least(m + interval '1 month', CAST(:f AS timestamp)) AS f
            FROM generate_series(date_trunc('month', CAST(:d AS timestamp)),
                                 CAST(:f AS timestamp) - interval '1 microsecond',
                                 interval '1 month') m
        ), plages AS (
            SELECT m.d, m.f,
                coalesce((SELECT range_agg(tsrange(m.d, m.f) * tsrange(c.debut, c.fin))
                          FROM couvertures c WHERE c.debut < m.f AND c.fin > m.d),
                         '{}'::tsmultirange) AS couverture,
                coalesce((SELECT range_agg(tsrange(m.d, m.f) * tsrange(e.debut, e.fin)
                                                         * tsrange(c.debut, c.fin))
                          FROM etats_lignes e JOIN couvertures c ON c.source = e.source
                          WHERE e.ligne_id = :id AND e.etat IN ('panne', 'travaux', 'hors_service')
                            AND e.debut < m.f AND coalesce(e.fin, m.f) > m.d
                            AND c.debut < m.f AND c.fin > m.d),
                         '{}'::tsmultirange) AS coupures
            FROM mois m
        )
        SELECT to_char(d, 'YYYY-MM') AS mois,
               extract(epoch FROM f - d) / 3600 AS heures,
               coalesce((SELECT sum(extract(epoch FROM upper(r) - lower(r))) / 3600
                         FROM unnest(couverture) r), 0) AS heures_couvertes,
               coalesce((SELECT sum(extract(epoch FROM upper(r) - lower(r))) / 3600
                         FROM unnest(coupures) r), 0) AS heures_indisponibles
        FROM plages ORDER BY d
        """,
        {"id": ligne_id, "d": debut, "f": fin},
    )

    def taux(duree, couvertes, indisponibles):
        return (
            round(100 * (1 - indisponibles / duree), 2)
            if duree and isclose(duree, couvertes, abs_tol=1e-8)
            else None
        )

    par_mois = [
        {
            "mois": m["mois"],
            "disponibilite_pct": taux(
                float(m["heures"]),
                float(m["heures_couvertes"]),
                float(m["heures_indisponibles"]),
            ),
        }
        for m in mois
    ]
    indispo = sum(float(m["heures_indisponibles"]) for m in mois)
    couvertes = sum(float(m["heures_couvertes"]) for m in mois)

    dernier = lire(
        conn,
        """SELECT etat, debut, fin, motif FROM etats_lignes
                            WHERE ligne_id = :id AND debut <= now() ORDER BY debut DESC LIMIT 1""",
        {"id": ligne_id},
    )
    prochain = lire(
        conn,
        """SELECT etat, debut, fin, motif FROM etats_lignes
                             WHERE ligne_id = :id AND debut > now() ORDER BY debut LIMIT 1""",
        {"id": ligne_id},
    )
    return {
        "ligne_id": ligne_id,
        "disponibilite_pct": taux(total_h, couvertes, indispo),
        "heures_indisponible": round(indispo, 1),
        "heures_couvertes": round(couvertes, 1),
        "par_mois": par_mois,
        "dernier_evenement": dernier[0] if dernier else None,
        "prochain_chantier": prochain[0] if prochain else None,
    }


def statistiques(conn, debut: datetime, fin: datetime) -> dict:
    """Tableau de bord : disponibilité de chaque ligne, lignes les plus en panne, pannes par mois, chantiers."""
    p = {"d": debut, "f": fin}
    total_h = (fin - debut).total_seconds() / 3600

    couverture = conn.execute(
        text("""SELECT coalesce(sum(extract(epoch FROM upper(r) - lower(r))) / 3600, 0)
          FROM unnest((SELECT range_agg(tsrange(greatest(debut, :d), least(fin, :f)))
                       FROM couvertures WHERE debut < :f AND fin > :d)) r"""),
        p,
    ).scalar()
    heures_couvertes = float(couverture)
    couvert = isclose(total_h, heures_couvertes, abs_tol=1e-8)
    par_ligne = lire(
        conn,
        """WITH evenements AS (
            SELECT ligne_id,
                   count(*) FILTER (WHERE etat = 'panne') AS nb_pannes,
                   count(*) FILTER (WHERE etat = 'travaux') AS nb_travaux
            FROM etats_lignes
            WHERE debut < :f AND coalesce(fin, :f) > :d
            GROUP BY ligne_id
        ), coupures AS (
            SELECT e.ligne_id,
                   range_agg(tsrange(e.debut, e.fin) * tsrange(c.debut, c.fin)
                             * tsrange(CAST(:d AS timestamp), CAST(:f AS timestamp))) AS periodes
            FROM etats_lignes e JOIN couvertures c ON c.source = e.source
            WHERE e.etat IN ('panne', 'travaux', 'hors_service')
              AND e.debut < :f AND coalesce(e.fin, :f) > :d
              AND c.debut < :f AND c.fin > :d
            GROUP BY e.ligne_id
        )
        SELECT l.id AS ligne_id, l.nom,
               coalesce(e.nb_pannes, 0) AS nb_pannes,
               coalesce(e.nb_travaux, 0) AS nb_travaux,
               coalesce((SELECT sum(extract(epoch FROM upper(r) - lower(r))) / 3600
                         FROM unnest(c.periodes) r), 0) AS heures_indisponible
        FROM lignes l
        LEFT JOIN evenements e ON e.ligne_id = l.id
        LEFT JOIN coupures c ON c.ligne_id = l.id""",
        p,
    )
    for l in par_ligne:
        l["disponibilite_pct"] = round(
            100 - 100 * float(l["heures_indisponible"]) / total_h, 2
        ) if couvert else None
        l["heures_indisponible"] = round(float(l["heures_indisponible"]), 1)

    pannes_par_mois = lire(
        conn,
        """
        SELECT to_char(date_trunc('month', debut), 'YYYY-MM') AS mois, count(*) AS nb_pannes
        FROM etats_lignes WHERE etat = 'panne' AND debut >= :d AND debut < :f
        GROUP BY 1 ORDER BY 1""",
        p,
    )

    pannes_par_motif = lire(
        conn,
        """
        SELECT coalesce(motif, 'Inconnu') AS motif, count(*) AS nb
        FROM etats_lignes WHERE etat = 'panne' AND debut >= :d AND debut < :f
        GROUP BY 1 ORDER BY 2 DESC""",
        p,
    )

    chantiers = lire(
        conn,
        """
        SELECT count(*) AS nb,
               round(CAST(avg(extract(epoch FROM fin - debut) / 3600) AS numeric), 1) AS duree_moyenne_heures
        FROM etats_lignes WHERE etat = 'travaux' AND fin IS NOT NULL AND debut >= :d AND debut < :f""",
        p,
    )[0]

    return {
        "debut": debut,
        "fin": fin,
        "disponibilite_moyenne_pct": round(
            sum(l["disponibilite_pct"] for l in par_ligne) / len(par_ligne), 2
        )
        if par_ligne and couvert
        else None,
        "heures_couvertes": round(heures_couvertes, 1),
        "lignes": sorted(
            par_ligne,
            key=lambda l: (l["disponibilite_pct"] is None, l["disponibilite_pct"] or 0, l["nom"]),
        ),
        "top_pannes": sorted(par_ligne, key=lambda l: -l["nb_pannes"])[:5],
        "pannes_par_mois": pannes_par_mois,
        "pannes_par_motif": pannes_par_motif,
        "chantiers": chantiers,
    }
