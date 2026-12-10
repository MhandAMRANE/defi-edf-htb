"""Statistiques sur l'historique du réseau : disponibilité des lignes, pannes, chantiers.

La DISPONIBILITÉ d'une ligne = la part du temps où elle était en service.
Calcul : 100 % - (durée cumulée des pannes et travaux sur la période / durée de la période).
"""

from datetime import datetime

from sqlalchemy import text

# Durée (en heures) de la partie d'une période d'état qui tombe dans la fenêtre [:d, :f].
# greatest/least "rognent" la période aux bornes de la fenêtre ; une période sans fin dure jusqu'à :f.
DUREE_DANS_FENETRE = """
    greatest(0, extract(epoch FROM least(coalesce(e.fin, :f), :f) - greatest(e.debut, :d)) / 3600)
"""


def lire(conn, sql: str, params: dict) -> list[dict]:
    return [dict(r._mapping) for r in conn.execute(text(sql), params)]


def disponibilite_ligne(conn, ligne_id: int, debut: datetime, fin: datetime) -> dict:
    """Disponibilité d'une ligne sur la période, au total et mois par mois, + dernier et prochain événement."""
    total_h = (fin - debut).total_seconds() / 3600
    indispo = conn.execute(
        text(f"""
        SELECT coalesce(sum({DUREE_DANS_FENETRE}), 0) FROM etats_lignes e
        WHERE e.ligne_id = :id AND e.etat <> 'en_service'
          AND e.debut < :f AND coalesce(e.fin, :f) > :d"""),
        {"id": ligne_id, "d": debut, "f": fin},
    ).scalar()

    par_mois = lire(
        conn,
        """
        WITH mois AS (
            SELECT greatest(m, CAST(:d AS timestamp)) AS debut_mois, least(m + interval '1 month', CAST(:f AS timestamp)) AS fin_mois
            FROM generate_series(date_trunc('month', CAST(:d AS timestamp)), CAST(:f AS timestamp) - interval '1 microsecond', interval '1 month') m
        )
        SELECT to_char(mo.debut_mois, 'YYYY-MM') AS mois,
               round(CAST(100 - 100 * coalesce(sum(
                   greatest(0, extract(epoch FROM least(coalesce(e.fin, mo.fin_mois), mo.fin_mois)
                                                  - greatest(e.debut, mo.debut_mois)) / 3600))
                   FILTER (WHERE e.id IS NOT NULL), 0)   -- mois sans événement : rien à soustraire
                   / nullif(extract(epoch FROM mo.fin_mois - mo.debut_mois) / 3600, 0) AS numeric), 2) AS disponibilite_pct
        FROM mois mo
        LEFT JOIN etats_lignes e ON e.ligne_id = :id AND e.etat <> 'en_service'
             AND e.debut < mo.fin_mois AND coalesce(e.fin, mo.fin_mois) > mo.debut_mois
        GROUP BY mo.debut_mois, mo.fin_mois ORDER BY mo.debut_mois""",
        {"id": ligne_id, "d": debut, "f": fin},
    )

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
        "disponibilite_pct": round(100 - 100 * float(indispo) / total_h, 2)
        if total_h
        else None,
        "heures_indisponible": round(float(indispo), 1),
        "par_mois": par_mois,
        "dernier_evenement": dernier[0] if dernier else None,
        "prochain_chantier": prochain[0] if prochain else None,
    }
