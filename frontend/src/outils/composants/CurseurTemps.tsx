// Le curseur du temps : glisser pour voyager, boutons « événement précédent / suivant », lecture animée.
// Ses bornes viennent des DONNÉES (via /periode) : avec EDF, de janvier 2025 à novembre 2027.
import { useEffect, useState } from "react";
import {
  decaler,
  get,
  lisible,
  maintenant,
  usePeriode,
  versTexte,
} from "../api";

type Props = { instant: string; onChange: (instant: string) => void };

const HEURE = 3_600_000; // une heure en millisecondes

export default function CurseurTemps({ instant, onChange }: Props) {
  const [lecture, setLecture] = useState(false);
  const [horloge] = useState(() => Date.now());
  const [erreur, setErreur] = useState("");
  const periode = usePeriode();

  // Les bornes du curseur, en heures depuis 1970 (un simple nombre, facile à faire glisser)
  const enHeures = (t: string) => Math.round(new Date(t).getTime() / HEURE);
  const min = periode?.debut
    ? enHeures(periode.debut)
    : enHeures(maintenant()) - 24 * 365;
  const max = periode?.fin
    ? enHeures(periode.fin)
    : enHeures(maintenant()) + 24 * 120;
  const futur = new Date(instant).getTime() > horloge;

  // Lecture animée : toutes les 0,4 s on avance de 6 heures
  useEffect(() => {
    if (!lecture) return;
    const minuterie = setInterval(() => {
      const prochaine = decaler(instant, 6);
      if (enHeures(prochaine) > max) setLecture(false);
      else onChange(prochaine);
    }, 1000);
    return () => clearInterval(minuterie); // on arrête la minuterie quand l'instant change ou qu'on met pause
  }, [lecture, instant, onChange, max]);

  // Saute directement au prochain (ou précédent) début ou fin de consignation
  async function sauter(sens: "suivant" | "precedent") {
    // Pour « précédent », on part 1 minute plus tôt, sinon on retomberait sur l'événement où l'on est déjà
    const depart = sens === "precedent" ? decaler(instant, -1 / 60) : instant;
    setErreur("");
    try {
      const r = await get<{ instant: string | null }>("/evenements/suivant", {
        instant: depart,
        sens,
      });
      if (!r.instant) return;
      // Si l'événement a des secondes, on arrondit à la minute supérieure pour voir l'état juste APRÈS
      const d = new Date(r.instant);
      if (d.getSeconds() || d.getMilliseconds())
        d.setMinutes(d.getMinutes() + 1, 0, 0);
      onChange(versTexte(d));
    } catch (e) {
      setErreur((e as Error).message);
    }
  }

  return (
    <div className="curseur">
      {erreur && (
        <p className="erreur" role="alert">
          {erreur}
        </p>
      )}
      <input
        aria-label="Parcourir les dates"
        type="range"
        min={min}
        max={max}
        step={1}
        value={enHeures(instant)}
        onChange={(e) =>
          onChange(versTexte(new Date(Number(e.target.value) * HEURE)))
        }
      />
      <div className="instant">
        <strong>{lisible(instant)}</strong>
        <span className={futur ? "futur" : "passe"}>
          {futur ? "prévisionnel (travaux programmés)" : "historique"}
        </span>
        <div className="boutons">
          <button
            onClick={() => sauter("precedent")}
            title="Événement précédent"
          >
            ⏮
          </button>
          <button onClick={() => setLecture(!lecture)}>
            {lecture ? "⏸ Pause" : "▶ Lecture"}
          </button>
          <button onClick={() => sauter("suivant")} title="Événement suivant">
            ⏭
          </button>
          {/* Raccourcis vers le début de chaque jeu de données */}
          {periode?.historique && (
            <button
              onClick={() =>
                onChange(versTexte(new Date(periode.historique!.debut)))
              }
            >
              Historique
            </button>
          )}
          {periode?.prevision && (
            <button
              onClick={() =>
                onChange(versTexte(new Date(periode.prevision!.debut)))
              }
            >
              Prévisionnel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
