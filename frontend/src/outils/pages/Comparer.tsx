// ÉCRAN 2 — Comparer deux instants : deux cartes côte à côte (qui bougent ensemble)
// et le tableau des lignes dont l'état a changé.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CarteReseau, { type Vue } from "../composants/CarteReseau";
import {
  COULEURS,
  LIBELLES,
  decaler,
  get,
  instantParDefaut,
  lisible,
  maintenant,
  usePeriode,
  type Analyse,
  type Etat,
  type Feature,
} from "../api";

type Changement = {
  ligne_id: number;
  nom: string;
  etat_t1: string;
  etat_t2: string;
  motif_t1?: string | null;
  motif_t2: string | null;
};
type Comparaison = {
  t1: string;
  t2: string;
  avertissements: string[];
  equipements: { id: string; nom: string; etat_t1: string; etat_t2: string }[];
  nb_changements: number;
  changements: Changement[];
};

// Ce qu'on sait d'un instant : l'état des lignes et l'analyse de solidité
type Photo = { instant: string; etat: Etat; analyse: Analyse };
const photo = async (instant: string): Promise<Photo> => {
  const [etat, analyse] = await Promise.all([
    get<Etat>("/etat", { instant }),
    get<Analyse>("/analyse", { instant }),
  ]);
  return { instant, etat, analyse };
};

export default function Comparer({ reseau }: { reseau: Feature[] }) {
  // Les deux instants sont dans l'adresse, pour pouvoir partager la comparaison
  const [params, setParams] = useSearchParams();
  const periode = usePeriode();
  const reference = periode ? instantParDefaut(periode) : maintenant();
  const t1 = params.get("t1") ?? reference; // la veille
  const t2 = params.get("t2") ?? decaler(reference, 24); // le jour du premier chantier prévu
  const changer = (cle: "t1" | "t2", valeur: string) =>
    setParams({ t1, t2, [cle]: valeur }, { replace: true });

  const [photoA, setA] = useState<Photo | null>(null);
  const [photoB, setB] = useState<Photo | null>(null);
  const [compChargee, setComp] = useState<Comparaison | null>(null);
  const [erreur, setErreur] = useState("");
  const a = photoA?.instant === t1 ? photoA : null;
  const b = photoB?.instant === t2 ? photoB : null;
  const comp =
    compChargee?.t1.slice(0, 16) === t1.slice(0, 16) &&
    compChargee?.t2.slice(0, 16) === t2.slice(0, 16)
      ? compChargee
      : null;
  // La position commune des deux cartes : bouger l'une fait bouger l'autre
  const [vue, setVue] = useState<Vue>({ centre: [42.1, 9.1], zoom: 8 });

  useEffect(() => {
    let courant = true;
    photo(t1)
      .then((p) => {
        if (courant) {
          setA(p);
          setErreur("");
        }
      })
      .catch((e: Error) => {
        if (courant) setErreur(e.message);
      });
    return () => {
      courant = false;
    };
  }, [t1]);
  useEffect(() => {
    let courant = true;
    photo(t2)
      .then((p) => {
        if (courant) setB(p);
      })
      .catch((e: Error) => {
        if (courant) setErreur(e.message);
      });
    return () => {
      courant = false;
    };
  }, [t2]);
  useEffect(() => {
    let courant = true;
    get<Comparaison>("/comparaison", { t1, t2 })
      .then((c) => {
        if (courant) setComp(c);
      })
      .catch((e: Error) => {
        if (courant) setErreur(e.message);
      });
    return () => {
      courant = false;
    };
  }, [t1, t2]);

  const changees = comp?.changements.map((c) => c.ligne_id) ?? [];

  // Les postes qui deviennent isolés, ou qui ne le sont plus
  const nouveauxIsoles =
    b?.analyse.postes_isoles.filter(
      (p) => !a?.analyse.postes_isoles.includes(p),
    ) ?? [];
  const reconnectes =
    a?.analyse.postes_isoles.filter(
      (p) => !b?.analyse.postes_isoles.includes(p),
    ) ?? [];

  return (
    <>
      {erreur && (
        <p className="erreur" role="alert">
          {erreur}
        </p>
      )}
      {comp?.avertissements.map((message) => (
        <p className="alerte orange" key={message}>
          {message}
        </p>
      ))}
      <div className="raccourcis">
        Comparer l'instant A avec :
        <button onClick={() => changer("t2", decaler(t1, 24))}>
          A + 1 jour
        </button>
        <button onClick={() => changer("t2", decaler(t1, 24 * 7))}>
          A + 1 semaine
        </button>
        <button onClick={() => changer("t2", decaler(t1, -24 * 365))}>
          A – 1 an
        </button>
      </div>

      {/* Phrase de résumé : ce qui change entre A et B */}
      {comp && a && b && (
        <div className={`alerte ${b.analyse.niveau}`}>
          <strong>{comp.nb_changements} ligne(s) changent d'état.</strong>{" "}
          Robustesse : {a.analyse.score} → {b.analyse.score} / 100.
          {nouveauxIsoles.length > 0 && (
            <>
              {" "}
              Devient isolé : <strong>{nouveauxIsoles.join(", ")}</strong>.
            </>
          )}
          {reconnectes.length > 0 && (
            <>
              {" "}
              N'est plus isolé : <strong>{reconnectes.join(", ")}</strong>.
            </>
          )}
        </div>
      )}

      <div className="deux-cartes">
        {[
          { cle: "t1" as const, t: t1, p: a, titre: "Instant A" },
          { cle: "t2" as const, t: t2, p: b, titre: "Instant B" },
        ].map(({ cle, t, p, titre }) => (
          <div key={cle}>
            <div className="entete-carte">
              <strong>{titre}</strong>
              {/* datetime-local : un sélecteur de date et d'heure fourni par le navigateur */}
              <input
                type="datetime-local"
                value={t}
                onChange={(e) => e.target.value && changer(cle, e.target.value)}
              />
              {p && (
                <span className={`badge ${p.analyse.niveau}`}>
                  {p.analyse.score}/100
                </span>
              )}
            </div>
            <CarteReseau
              reseau={reseau}
              etats={p?.etat.lignes}
              postesIsoles={p?.analyse.postes_isoles}
              postesARisque={p?.analyse.postes_a_risque}
              lignesSurlignees={changees}
              hauteur={420}
              vue={vue}
              onVueChange={setVue}
            />
          </div>
        ))}
      </div>

      <h2>Lignes qui changent d'état</h2>
      {comp?.nb_changements === 0 && (
        <p>Aucune différence entre les deux instants.</p>
      )}
      {comp && comp.nb_changements > 0 && (
        <table>
          <thead>
            <tr>
              <th>Ligne</th>
              <th>À l'instant A ({lisible(t1)})</th>
              <th>À l'instant B ({lisible(t2)})</th>
              <th>Motif</th>
            </tr>
          </thead>
          <tbody>
            {comp.changements.map((c) => (
              <tr key={c.ligne_id}>
                <td>
                  <Link to={`/outils/ligne/${c.ligne_id}`}>{c.nom}</Link>
                </td>
                <td>
                  <span
                    className="pastille"
                    style={{ background: COULEURS[c.etat_t1] }}
                  />
                  {LIBELLES[c.etat_t1]}
                </td>
                <td>
                  <span
                    className="pastille"
                    style={{ background: COULEURS[c.etat_t2] }}
                  />
                  {LIBELLES[c.etat_t2]}
                </td>
                <td>{c.motif_t2 ?? c.motif_t1 ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!comp?.equipements.length && (
        <>
          <h2>Équipements qui changent d'état</h2>
          <table>
            <thead>
              <tr>
                <th>Ouvrage</th>
                <th>Instant A</th>
                <th>Instant B</th>
              </tr>
            </thead>
            <tbody>
              {comp.equipements.map((e) => (
                <tr key={e.id}>
                  <td>{e.nom}</td>
                  <td>{LIBELLES[e.etat_t1]}</td>
                  <td>{LIBELLES[e.etat_t2]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
