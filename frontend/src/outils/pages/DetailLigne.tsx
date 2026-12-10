// ÉCRAN 3 — Détail d'une ligne : disponibilité, dernier événement, prochain chantier,
// courbe mois par mois (Chart.js), historique complet, mini-carte, et deux outils d'aide à la décision.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Bar } from "react-chartjs-2";
import {
  Chart as ChartJS,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip as InfoBulle,
} from "chart.js";
import CarteReseau from "../composants/CarteReseau";
import {
  post,
  COULEURS,
  LIBELLES,
  decaler,
  get,
  instantParDefaut,
  lisible,
  usePeriode,
  type Evenement,
  type Feature,
  type Ligne,
} from "../api";

// Chart.js ne charge que les morceaux qu'on lui déclare : ici des barres, deux axes et l'info-bulle au survol
ChartJS.register(BarElement, CategoryScale, LinearScale, InfoBulle);

type Dispo = {
  ligne_id: number;
  disponibilite_pct: number;
  heures_indisponible: number;
  par_mois: { mois: string; disponibilite_pct: number }[];
  dernier_evenement: Evenement | null;
  prochain_chantier: Evenement | null;
};
type Historique = {
  id: number;
  nom: string;
  tension_kv: number;
  nb_evenements: number;
  evenements: Evenement[];
};
type Simulation = {
  score_sans_chantier: number;
  score_avec_chantier: number;
  niveau: string;
  message: string;
};
type Creneau = {
  debut: string;
  fin: string;
  score_minimum: number;
  niveau: string;
  message: string;
};

// Durée lisible entre deux dates : "11 h" ou "3,5 j"
function duree(debut: string, fin: string | null): string {
  if (!fin) return "en cours";
  const h = (new Date(fin).getTime() - new Date(debut).getTime()) / 3_600_000;
  return h < 48
    ? `${Math.round(h)} h`
    : `${(h / 24).toFixed(1).replace(".", ",")} j`;
}

export default function DetailLigne({ reseau }: { reseau: Feature[] }) {
  const { id } = useParams(); // le numéro de ligne vient de l'adresse : /ligne/3
  const ligneId = id ? Number(id) : null;
  const navigate = useNavigate();

  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [recherche, setRecherche] = useState("");
  const [dispoChargee, setDispo] = useState<Dispo | null>(null);
  const [histoCharge, setHisto] = useState<Historique | null>(null);

  const [erreur, setErreur] = useState("");
  const dispo = dispoChargee?.ligne_id === ligneId ? dispoChargee : null;
  const histo = histoCharge?.id === ligneId ? histoCharge : null;

  // Liste des lignes pour la recherche (on relance la recherche à chaque lettre tapée)
  useEffect(() => {
    get<Ligne[]>("/lignes", recherche ? { q: recherche } : {})
      .then(setLignes)
      .catch((e: Error) => setErreur(e.message));
  }, [recherche]);

  // Quand on choisit une ligne : sa disponibilité et son historique
  useEffect(() => {
    if (ligneId === null) return;
    get<Dispo>(`/lignes/${ligneId}/disponibilite`)
      .then(setDispo)
      .catch((e: Error) => setErreur(e.message));
    get<Historique>(`/lignes/${ligneId}/historique`)
      .then(setHisto)
      .catch((e: Error) => setErreur(e.message));
  }, [ligneId]);

  const infos = lignes.find((l) => l.id === ligneId);

  return (
    <div className="detail">
      {erreur && (
        <p className="erreur" role="alert">
          {erreur}
        </p>
      )}
      {/* ---------- Choix de la ligne ---------- */}
      <div className="choix-ligne">
        <input
          placeholder="Rechercher une ligne ou un poste (ex. Corte)"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
        />
        <select
          value={ligneId ?? ""}
          onChange={(e) => navigate(`/outils/ligne/${e.target.value}`)}
        >
          <option value="" disabled>
            Choisir une ligne ({lignes.length})
          </option>
          {lignes.map((l) => (
            <option key={l.id} value={l.id}>
              {l.nom} ({l.tension_kv} kV)
            </option>
          ))}
        </select>
      </div>

      {ligneId === null && (
        <p>
          Choisissez une ligne dans la liste, ou cliquez sur une ligne de la
          carte dans « Vue réseau ».
        </p>
      )}

      {histo && (
        <>
          <h2 className="titre-ligne">
            {histo.nom}{" "}
            <small>
              {histo.tension_kv} kV{infos ? ` · ${infos.code}` : ""}
            </small>
          </h2>

          {/* ---------- Les indicateurs ---------- */}
          <div className="kpis">
            <div className="kpi">
              <span>Disponibilité (12 mois)</span>
              <strong>
                {dispo
                  ? `${dispo.disponibilite_pct.toString().replace(".", ",")} %`
                  : "…"}
              </strong>
              <small>
                {dispo
                  ? `${Math.round(dispo.heures_indisponible)} h d'indisponibilité`
                  : ""}
              </small>
            </div>
            <div className="kpi">
              <span>Événements enregistrés</span>
              <strong>{histo.nb_evenements}</strong>
            </div>
            <div className="kpi">
              <span>Dernier événement</span>
              <strong className="petit">
                {dispo?.dernier_evenement
                  ? lisible(dispo.dernier_evenement.debut)
                  : "aucun"}
              </strong>
              <small>
                {dispo?.dernier_evenement
                  ? `${LIBELLES[dispo.dernier_evenement.etat]} · ${dispo.dernier_evenement.motif ?? ""}`
                  : ""}
              </small>
            </div>
            <div className="kpi">
              <span>Prochain chantier</span>
              <strong className="petit">
                {dispo?.prochain_chantier
                  ? lisible(dispo.prochain_chantier.debut)
                  : "aucun prévu"}
              </strong>
              <small>{dispo?.prochain_chantier?.motif ?? ""}</small>
            </div>
          </div>

          <div className="contenu">
            <div>
              {/* ---------- La courbe Chart.js ---------- */}
              <div className="carte-blanche">
                <h3>Disponibilité mois par mois (%)</h3>
                {dispo && <GraphiqueDispo parMois={dispo.par_mois} />}
              </div>

              {/* ---------- L'historique ---------- */}
              <div className="carte-blanche">
                <h3>Historique et prévisions</h3>
                <table>
                  <thead>
                    <tr>
                      <th>État</th>
                      <th>Début</th>
                      <th>Durée</th>
                      <th>Motif</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {histo.evenements.map((e, i) => (
                      <tr
                        key={i}
                        className={e.source === "prevision" ? "prevision" : ""}
                      >
                        <td>
                          <span
                            className="pastille"
                            style={{ background: COULEURS[e.etat] }}
                          />
                          {LIBELLES[e.etat]}
                        </td>
                        <td>{lisible(e.debut)}</td>
                        <td>{duree(e.debut, e.fin)}</td>
                        <td>{e.motif ?? "—"}</td>
                        <td>{e.source === "prevision" ? "Prévu" : "Passé"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <aside>
              {/* ---------- Mini-carte : la ligne en évidence ---------- */}
              <CarteReseau
                reseau={reseau}
                lignesSurlignees={[ligneId!]}
                hauteur={260}
              />
              <OutilsChantierAvecPeriode ligneId={ligneId!} />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

// Le graphique en barres : une barre par mois
function GraphiqueDispo({
  parMois,
}: {
  parMois: { mois: string; disponibilite_pct: number }[];
}) {
  // Le plus bas du graphique : un peu sous le pire mois, pour que les petites différences se voient
  const minimum = parMois.length
    ? Math.floor(Math.min(...parMois.map((m) => m.disponibilite_pct)) - 1)
    : 99;
  return (
    <Bar
      data={{
        labels: parMois.map((m) =>
          new Date(m.mois + "-01").toLocaleDateString("fr-FR", {
            month: "short",
            year: "2-digit",
          }),
        ),
        datasets: [
          {
            label: "Disponibilité",
            data: parMois.map((m) => m.disponibilite_pct),
            // un mois parfait en vert, un mois avec une coupure en orange
            backgroundColor: parMois.map((m) =>
              m.disponibilite_pct >= 100 ? "#1D9E75" : "#EF9F27",
            ),
            borderRadius: 4,
            maxBarThickness: 28,
          },
        ],
      }}
      options={{
        responsive: true,
        plugins: {
          tooltip: {
            callbacks: { label: (c) => `${c.parsed.y} % du temps en service` },
          },
        },
        scales: {
          y: {
            min: Math.min(minimum, 99),
            max: 100,
            ticks: { callback: (v) => `${v} %` },
            grid: { color: "#eee" },
          },
          x: { grid: { display: false } },
        },
      }}
    />
  );
}

// On attend de connaître la période des données avant d'afficher les outils (pour leurs dates par défaut)
function OutilsChantierAvecPeriode({ ligneId }: { ligneId: number }) {
  const periode = usePeriode();
  if (!periode) return null;
  return (
    <OutilsChantier ligneId={ligneId} depart={instantParDefaut(periode)} />
  );
}

// Les deux outils d'aide à la décision pour cette ligne
function OutilsChantier({
  ligneId,
  depart,
}: {
  ligneId: number;
  depart: string;
}) {
  const demain = depart.slice(0, 11) + "07:00";
  const [debut, setDebut] = useState(demain);
  const [fin, setFin] = useState(demain.slice(0, 11) + "18:00");
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [dureeH, setDureeH] = useState(8);
  const [creneaux, setCreneaux] = useState<Creneau[] | null>(null);

  // « Et si ? » : on envoie le chantier imaginé à l'API (POST), elle calcule le score avec et sans
  const [erreur, setErreur] = useState("");
  async function simuler() {
    setErreur("");
    try {
      setSimulation(
        await post<Simulation>("/travaux/simuler", {
          ligne_id: ligneId,
          debut,
          fin,
        }),
      );
    } catch (e) {
      setErreur((e as Error).message);
    }
  }

  async function chercher() {
    setErreur("");
    setCreneaux(null);
    try {
      setCreneaux(
        await get<Creneau[]>("/travaux/meilleures-dates", {
          ligne_id: ligneId,
          duree_heures: dureeH,
          debut: depart,
          fin: decaler(depart, 24 * 60),
        }),
      );
    } catch (e) {
      setErreur((e as Error).message);
    }
  }

  return (
    <>
      {erreur && (
        <p className="erreur" role="alert">
          {erreur}
        </p>
      )}
      <div className="carte-blanche">
        <h3>Simuler un chantier</h3>
        <label>
          Début{" "}
          <input
            type="datetime-local"
            value={debut}
            onChange={(e) => setDebut(e.target.value)}
          />
        </label>
        <label>
          Fin{" "}
          <input
            type="datetime-local"
            value={fin}
            onChange={(e) => setFin(e.target.value)}
          />
        </label>
        <button className="bouton" onClick={simuler}>
          Simuler
        </button>
        {simulation && (
          <div className={`alerte ${simulation.niveau}`}>
            Robustesse :{" "}
            <strong>
              {simulation.score_sans_chantier} →{" "}
              {simulation.score_avec_chantier} / 100
            </strong>
            <div>{simulation.message}</div>
          </div>
        )}
      </div>

      <div className="carte-blanche">
        <h3>
          Meilleures dates pour un chantier (60 jours à partir du{" "}
          {lisible(depart).slice(0, 10)})
        </h3>
        <label>
          Durée (heures){" "}
          <input
            type="number"
            min={1}
            max={72}
            value={dureeH}
            onChange={(e) => setDureeH(Number(e.target.value))}
          />
        </label>
        <button className="bouton" onClick={chercher}>
          Chercher
        </button>
        {creneaux && (
          <ol className="creneaux">
            {creneaux.map((c) => (
              <li key={c.debut}>
                <span className={`badge ${c.niveau}`}>
                  {c.score_minimum}/100
                </span>{" "}
                {lisible(c.debut)} → {lisible(c.fin)}
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
