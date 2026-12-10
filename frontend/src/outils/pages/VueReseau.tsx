import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CarteReseau from "../composants/CarteReseau";
import CurseurTemps from "../composants/CurseurTemps";
import {
  API,
  COULEURS,
  LIBELLES,
  erreurAPI,
  instantParDefaut,
  lisible,
  maintenant,
  post,
  usePeriode,
  type Consignation,
  type Feature,
  type Situation,
} from "../api";

type Selection = { type: "ligne" | "poste" | "equipement"; id: string };

export default function VueReseau({ reseau }: { reseau: Feature[] }) {
  const [params, setParams] = useSearchParams();
  const periode = usePeriode();
  const instant =
    params.get("instant") ??
    (periode ? instantParDefaut(periode) : maintenant());
  const changerInstant = useCallback(
    (i: string) => setParams({ instant: i }, { replace: true }),
    [setParams],
  );
  const [situation, setSituation] = useState<Situation | null>(null);
  const [consignations, setConsignations] = useState<Consignation[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [erreur, setErreur] = useState("");
  const [cleChargee, setCleChargee] = useState("");
  const cleRequete = JSON.stringify({ instant, consignations });
  const chargement = cleChargee !== cleRequete;
  const [exportEnCours, setExportEnCours] = useState(false);
  const [ouvrage, setOuvrage] = useState("");
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [couches, setCouches] = useState({
    transits: false,
    equipements: false,
    risques: true,
    fond: true,
  });

  useEffect(() => {
    let courant = true;
    post<Situation>("/simulation", { instant, consignations })
      .then((s) => {
        if (courant) {
          setSituation(s);
          setErreur("");
        }
      })
      .catch((e: Error) => {
        if (courant) {
          setErreur(e.message);
          setSituation(null);
        }
      })
      .finally(() => {
        if (courant) setCleChargee(cleRequete);
      });
    return () => {
      courant = false;
    };
  }, [instant, consignations, cleRequete]);

  function ajouter(c: Consignation) {
    setConsignations((precedentes) => [
      ...precedentes.filter((p) => p.type !== c.type || p.id !== c.id),
      c,
    ]);
  }
  function consigner() {
    if (!ouvrage) return;
    if (!!debut !== !!fin || (debut && fin <= debut)) {
      setErreur(
        "Indiquez un début et une fin valides, ou laissez les deux vides.",
      );
      return;
    }
    const [type, id] = ouvrage.split(":");
    ajouter({
      type: type as Consignation["type"],
      id,
      ...(debut ? { debut, fin } : {}),
    });
  }
  async function exporter(format: "svg" | "png" | "html") {
    setExportEnCours(true);
    setErreur("");
    try {
      const r = await fetch(
        `${API}/export/rapport?format=${format === "png" ? "svg" : format}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ instant, consignations }),
        },
      );
      if (!r.ok) throw new Error(await erreurAPI(r));
      let blob = await r.blob();
      if (format === "png") {
        const source = URL.createObjectURL(blob);
        try {
          const img = new Image();
          img.src = source;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 2200;
          canvas.height = 1560;
          const ctx = canvas.getContext("2d");
          if (!ctx)
            throw new Error("Export PNG indisponible dans ce navigateur.");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          blob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
              (b) =>
                b ? resolve(b) : reject(new Error("Échec de conversion PNG")),
              "image/png",
            ),
          );
        } finally {
          URL.revokeObjectURL(source);
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `reseau_${instant.replaceAll(":", "-")}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setExportEnCours(false);
    }
  }

  const s = chargement ? null : situation;
  const coupees = s?.couvert
    ? s.lignes.filter(
        (l) =>
          !["en_service", "degrade", "inconnu"].includes(l.etat) ||
          !l.connectee,
      )
    : [];
  const ligne =
    selection?.type === "ligne"
      ? s?.lignes.find((l) => String(l.id) === selection.id)
      : null;
  const poste =
    selection?.type === "poste"
      ? s?.postes.find((p) => String(p.id) === selection.id)
      : null;
  const equipement =
    selection?.type === "equipement"
      ? s?.equipements.find((e) => e.id === selection.id)
      : null;
  const etats = s?.lignes.map((l) => ({ ...l, ligne_id: l.id }));
  const nomOuvrage = (c: Consignation) =>
    c.type === "ligne"
      ? (s?.lignes.find((l) => String(l.id) === c.id)?.nom ?? c.id)
      : (s?.equipements.find((e) => e.id === c.id)?.nom ?? c.id);

  return (
    <>
      <div className="kpis">
        <div className="kpi">
          <span>Lignes disponibles</span>
          <strong>
            {s?.couvert
              ? `${s.lignes.length - coupees.length} / ${s.lignes.length}`
              : "Inconnu"}
          </strong>
        </div>
        <div className="kpi">
          <span>Indisponibilités simultanées</span>
          <strong>{coupees.length}</strong>
          <small>{consignations.length} consignation(s) fictive(s)</small>
        </div>
        <div className={`kpi ${s?.analyse.niveau}`}>
          <span>Postes exposés N-1</span>
          <strong>{s?.couvert ? s.analyse.postes_a_risque.length : "—"}</strong>
          <small>
            {s?.analyse.conclusion === "sources"
              ? "Sources configurées"
              : "Connectivité uniquement"}
          </small>
        </div>
        <div className="kpi">
          <span>Postes isolés</span>
          <strong>{s?.couvert ? s.analyse.postes_isoles.length : "—"}</strong>
          <small>{s?.analyse.postes_isoles.join(", ")}</small>
        </div>
      </div>
      <CurseurTemps instant={instant} onChange={changerInstant} />
      <div className="outils-carte">
        <label>
          Date et heure{" "}
          <input
            aria-label="Date et heure de la situation"
            type="datetime-local"
            value={instant}
            onChange={(e) => e.target.value && changerInstant(e.target.value)}
          />
        </label>
        {(
          [
            ["transits", "Transits MW au clic"],
            ["equipements", "Transformateurs et équipements"],
            ["risques", "Risques N-1"],
            ["fond", "Fond de carte"],
          ] as const
        ).map(([cle, texte]) => (
          <label key={cle}>
            <input
              type="checkbox"
              checked={couches[cle]}
              onChange={(e) =>
                setCouches({ ...couches, [cle]: e.target.checked })
              }
            />
            {texte}
          </label>
        ))}
        {chargement && <span role="status">Calcul en cours…</span>}
      </div>
      {erreur && (
        <div className="erreur" role="alert">
          {erreur}
        </div>
      )}
      {s?.avertissements.map((a) => (
        <p className="alerte orange" key={a}>
          {a}
        </p>
      ))}
      <div className="contenu">
        <div>
          <p className="astuce">
            Cliquez sur un poste ou une ligne pour afficher ses informations.
          </p>
          <CarteReseau
            reseau={reseau}
            etats={etats}
            postesIsoles={s?.analyse.postes_isoles}
            postesARisque={couches.risques ? s?.analyse.postes_a_risque : []}
            equipements={couches.equipements ? s?.equipements : []}
            afficherTransits={couches.transits}
            afficherFond={couches.fond}
            onClicLigne={(id) =>
              setSelection({ type: "ligne", id: String(id) })
            }
            onClicPoste={(id) =>
              setSelection({ type: "poste", id: String(id) })
            }
            onClicEquipement={(id) => setSelection({ type: "equipement", id })}
          />
          <div className="legende">
            {Object.entries(LIBELLES).map(([e, label]) => (
              <span key={e}>
                <i style={{ background: COULEURS[e] }} />
                {label}
              </span>
            ))}
            <span>● Orange : poste menacé · ● Rouge : isolé</span>
          </div>
          {couches.transits && (
            <p className="astuce">
              Transits historiques de l'heure sélectionnée ; « — » signifie
              qu'aucune mesure n'est disponible. Aucun transit n'est recalculé
              en simulation.
            </p>
          )}
          <section className="carte-blanche selection">
            <h2>Ouvrage sélectionné</h2>
            {!selection && (
              <p>
                Sélectionnez une ligne, un poste ou un équipement sur la carte.
              </p>
            )}
            {ligne && (
              <>
                <h3>{ligne.nom}</h3>
                <p>
                  {LIBELLES[ligne.etat]} · Transit : {ligne.transit_mw ?? "—"}{" "}
                  MW
                </p>
                {ligne.annotation && (
                  <p className="alerte orange">{ligne.annotation}</p>
                )}
                <h3>
                  Contraintes{" "}
                  {ligne.contraintes_actives.length
                    ? "actives"
                    : "associées (inactives)"}
                </h3>
                <ul>
                  {ligne.contraintes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                <button
                  onClick={() =>
                    ajouter({ type: "ligne", id: String(ligne.id) })
                  }
                >
                  Consigner cette ligne
                </button>{" "}
                <Link to={`/outils/ligne/${ligne.id}`}>
                  Historique et disponibilité
                </Link>
                {s &&
                  [ligne.poste_depart_id, ligne.poste_arrivee_id].map((id) => (
                    <SousSchema key={id} situation={s} posteId={id} />
                  ))}
              </>
            )}
            {poste && s && (
              <>
                <h3>
                  {poste.nom} · {poste.tension_kv} kV
                </h3>
                <p>
                  {poste.latitude}, {poste.longitude}
                </p>
                <p>
                  Chemin :{" "}
                  {s.chemins
                    .find((c) => c.poste === poste.nom)
                    ?.postes.join(" → ") || "Aucun chemin connu"}
                </p>
                <SousSchema situation={s} posteId={poste.id} />
              </>
            )}
            {equipement && (
              <>
                <h3>{equipement.nom}</h3>
                <p>
                  {equipement.type} · {equipement.poste} ·{" "}
                  {LIBELLES[equipement.etat]}
                </p>
                <button
                  onClick={() =>
                    ajouter({ type: "equipement", id: equipement.id })
                  }
                >
                  Consigner cet équipement
                </button>
              </>
            )}
          </section>
          {s && (
            <section className="carte-blanche">
              <h2>
                Consommation et secours — semaine {s.semaine},{" "}
                {s.saison === "ete" ? "été" : "hiver"}
              </h2>
              {s.secours.length === 0 ? (
                <p>
                  {s.couvert
                    ? "Aucun poste menacé dans la situation connue."
                    : "Analyse impossible hors couverture des disponibilités."}
                </p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Poste</th>
                        <th>Conso MW</th>
                        <th>Reprise MW</th>
                        <th>Déficit MW</th>
                        <th>Évaluation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.secours.map((r) => (
                        <tr key={r.poste}>
                          <td>{r.poste}</td>
                          <td>{r.consommation_mw ?? "—"}</td>
                          <td>{r.capacite_mw ?? "—"}</td>
                          <td>{r.deficit_mw ?? "—"}</td>
                          <td>
                            {r.statut}
                            <p className="sous">{r.scenario}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
        <aside>
          <section className="carte-blanche simulation">
            <h2>Simuler des consignations</h2>
            <p className="astuce">
              Les simulations restent dans cette page. Les données importées
              sont conservées.
            </p>
            <label>
              Ouvrage
              <select
                aria-label="Ouvrage à consigner"
                value={ouvrage}
                onChange={(e) => setOuvrage(e.target.value)}
              >
                <option value="">Choisir un ouvrage</option>
                <optgroup label="Lignes">
                  {s?.lignes.map((l) => (
                    <option key={l.id} value={`ligne:${l.id}`}>
                      {l.nom}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Équipements configurés">
                  {s?.equipements.map((e) => (
                    <option key={e.id} value={`equipement:${e.id}`}>
                      {e.nom} ({e.type})
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            {!s?.equipements.length && (
              <p className="sous">
                Équipements absents du classeur. Configurez-les dans HTB_CONFIG
                ou chargez la démonstration fictive.
              </p>
            )}
            <label>
              Début facultatif
              <input
                type="datetime-local"
                value={debut}
                onChange={(e) => setDebut(e.target.value)}
              />
            </label>
            <label>
              Fin facultative
              <input
                type="datetime-local"
                value={fin}
                onChange={(e) => setFin(e.target.value)}
              />
            </label>
            <button
              className="bouton"
              onClick={consigner}
              disabled={!ouvrage || chargement}
            >
              Ajouter la consignation
            </button>
            <ul>
              {consignations.map((c) => (
                <li key={`${c.type}:${c.id}`}>
                  {nomOuvrage(c)}{" "}
                  {c.debut && (
                    <small>
                      {lisible(c.debut)} → {lisible(c.fin ?? null)}
                    </small>
                  )}{" "}
                  <button
                    aria-label={`Retirer ${nomOuvrage(c)}`}
                    onClick={() =>
                      setConsignations(consignations.filter((x) => x !== c))
                    }
                  >
                    Retirer
                  </button>
                </li>
              ))}
            </ul>
            {!!consignations.length && (
              <button onClick={() => setConsignations([])}>
                Réinitialiser la simulation
              </button>
            )}
          </section>
          {s && (
            <section className="carte-blanche">
              <h2>Alertes et pertes supplémentaires</h2>
              <div className={`alerte ${s.analyse.niveau}`}>
                {s.analyse.message}
              </div>
              <ul className="evenements">
                {s.analyse.contingences.map((c) => (
                  <li key={`${c.ouvrage.type}:${c.ouvrage.id}`}>
                    <p>{c.description}</p>
                    <button
                      onClick={() =>
                        ajouter({ type: c.ouvrage.type, id: c.ouvrage.id })
                      }
                    >
                      Simuler cette perte supplémentaire
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="carte-blanche">
            <h2>Lignes ouvertes ({coupees.length})</h2>
            <ul className="evenements">
              {coupees.map((l) => (
                <li key={l.id}>
                  <button
                    className="lien"
                    onClick={() =>
                      setSelection({ type: "ligne", id: String(l.id) })
                    }
                  >
                    {l.nom}
                  </button>
                  <p className="sous">
                    {LIBELLES[l.etat]} · {l.motif} · fin : {lisible(l.fin)}
                  </p>
                  {l.contraintes_actives.map((c) => (
                    <p key={c}>{c}</p>
                  ))}
                </li>
              ))}
            </ul>
          </section>
          <section className="carte-blanche">
            <h2>Exporter cette situation</h2>
            <div className="actions-export">
              {(
                [
                  ["svg", "Schéma SVG"],
                  ["png", "Image PNG"],
                  ["html", "Rapport HTML"],
                ] as const
              ).map(([f, label]) => (
                <button
                  key={f}
                  onClick={() => exporter(f)}
                  disabled={chargement || !s || exportEnCours}
                >
                  {label}
                </button>
              ))}
            </div>
            <p>
              <a href={`${API}/export/etat?${new URLSearchParams({ instant })}`}>État de référence (CSV)</a>
            </p>
            <p className="sous">Le CSV reprend les données importées, sans les consignations fictives.</p>
            <p className="sous">
              Le rapport inclut les contraintes, transits, alertes et
              sous-schémas. Ouvrez-le pour l'imprimer en PDF.
            </p>
          </section>
          {s && (
            <details>
              <summary>Hypothèses et limites</summary>
              <ul>
                {s.limites.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      </div>
    </>
  );
}

function SousSchema({
  situation: s,
  posteId,
}: {
  situation: Situation;
  posteId: number;
}) {
  const poste = s.postes.find((p) => p.id === posteId)!;
  const lignes = s.lignes.filter((l) =>
    [l.poste_depart_id, l.poste_arrivee_id].includes(posteId),
  );
  return (
    <div className="sous-schema">
      <h4>Sous-schéma de connectivité : {poste.nom}</h4>
      <svg
        role="img"
        aria-label={`Connexions de ${poste.nom}`}
        viewBox={`0 0 640 ${Math.max(100, lignes.length * 52 + 30)}`}
      >
        {lignes.map((l, i) => {
          const autre = s.postes.find(
            (p) =>
              p.id ===
              (l.poste_depart_id === posteId
                ? l.poste_arrivee_id
                : l.poste_depart_id),
          );
          const y = 30 + i * 52;
          return (
            <g key={l.id}>
              <line
                x1="110"
                y1="45"
                x2="480"
                y2={y}
                stroke={COULEURS[l.etat]}
                strokeWidth="3"
                strokeDasharray={l.connectee ? undefined : "6 4"}
              />
              <circle cx="480" cy={y} r="5" />
              <text x="495" y={y + 4}>
                {autre?.nom}
              </text>
              <text x="220" y={y - 7} fontSize="11">
                {l.nom} — {LIBELLES[l.etat]}
              </text>
            </g>
          );
        })}
        <circle cx="110" cy="45" r="8" fill="#185FA5" />
        <text x="10" y="23">
          {poste.nom}
        </text>
      </svg>
      <ul>
        {s.equipements
          .filter((e) => e.poste === poste.nom)
          .map((e) => (
            <li key={e.id}>
              {e.nom} : {LIBELLES[e.etat]}
            </li>
          ))}
      </ul>
    </div>
  );
}
