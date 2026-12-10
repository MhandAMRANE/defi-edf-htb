// ÉCRAN 1 — Vue réseau : l'état du réseau à l'instant choisi.
// L'instant est rangé dans l'adresse (?instant=2026-12-20T10:00) : on peut copier le lien et le partager.
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import CarteReseau from "../composants/CarteReseau";
import CurseurTemps from "../composants/CurseurTemps";
import { API, COULEURS, LIBELLES, get, instantParDefaut, lisible, maintenant, usePeriode, type Analyse, type Etat, type Feature } from "../api";

export default function VueReseau({ reseau }: { reseau: Feature[] }) {
  const [params, setParams] = useSearchParams();
  const periode = usePeriode();
  // Sans date dans l'adresse : un instant où il y a des données (début du prévisionnel)
  const instant = params.get("instant") ?? (periode ? instantParDefaut(periode) : maintenant());
  const changerInstant = useCallback((i: string) => setParams({ instant: i }, { replace: true }), [setParams]);

  const [etat, setEtat] = useState<Etat | null>(null);
  const [analyse, setAnalyse] = useState<Analyse | null>(null);
  const navigate = useNavigate();

  // À chaque changement d'instant : état des lignes + analyse de solidité
  useEffect(() => {
    get<Etat>("/etat", { instant }).then(setEtat).catch(() => {});
    get<Analyse>("/analyse", { instant }).then(setAnalyse).catch(() => {});
  }, [instant]);

  const coupees = etat?.lignes.filter((l) => l.etat !== "en_service") ?? [];
  const nbPannes = coupees.filter((l) => l.etat === "panne").length;
  const nbTravaux = coupees.filter((l) => l.etat === "travaux").length;

  return (
    <>
      {/* ---------- Les 4 indicateurs ---------- */}
      <div className="kpis">
        <div className="kpi">
          <span>Lignes en service</span>
          <strong>{etat ? `${etat.nb_lignes - etat.nb_lignes_coupees} / ${etat.nb_lignes}` : "…"}</strong>
        </div>
        <div className="kpi">
          <span>Lignes coupées</span>
          <strong>{coupees.length}</strong>
          <small>{nbPannes} panne(s), {nbTravaux} chantier(s)</small>
        </div>
        <div className={`kpi ${analyse?.niveau ?? ""}`}>
          <span>Robustesse</span>
          <strong>{analyse ? `${analyse.score} / 100` : "…"}</strong>
        </div>
        <div className="kpi">
          <span>Postes isolés</span>
          <strong>{analyse?.postes_isoles.length ?? "…"}</strong>
          <small>{analyse?.postes_isoles.join(", ")}</small>
        </div>
      </div>

      <CurseurTemps instant={instant} onChange={changerInstant} />

      <div className="contenu">
        <CarteReseau reseau={reseau} etats={etat?.lignes} postesIsoles={analyse?.postes_isoles}
          onClicLigne={(id) => navigate(`/ligne/${id}`)} />

        <aside>
          {analyse && <div className={`alerte ${analyse.niveau}`}>{analyse.message}</div>}

          <h2>Événements à cet instant ({coupees.length})</h2>
          {coupees.length === 0 && <p>Toutes les lignes sont en service.</p>}
          <ul className="evenements">
            {coupees.map((l) => (
              <li key={l.ligne_id}>
                <span className="pastille" style={{ background: COULEURS[l.etat] }} />
                <Link to={`/ligne/${l.ligne_id}`}><strong>{l.nom}</strong></Link>
                <div className="sous">
                  {LIBELLES[l.etat]}{l.motif ? ` · ${l.motif}` : ""} · jusqu'au {lisible(l.fin)}
                </div>
              </li>
            ))}
          </ul>

          <p className="astuce">Cliquez sur une ligne de la carte pour ouvrir sa fiche.</p>
          <a className="bouton" href={`${API}/export/etat?instant=${instant}`}>Exporter cet état (CSV)</a>

          <div className="legende">
            {Object.keys(LIBELLES).map((e) => (
              <span key={e}><i style={{ background: COULEURS[e] }} />{LIBELLES[e]}</span>
            ))}
          </div>
        </aside>
      </div>
    </>
  );
}
