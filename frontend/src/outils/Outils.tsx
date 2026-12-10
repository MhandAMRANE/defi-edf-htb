import { lazy, Suspense, useEffect, useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router-dom";
import { get, type Feature } from "./api";
import VueReseau from "./pages/VueReseau";
import Comparer from "./pages/Comparer";
import "./outils.css";

const DetailLigne = lazy(() => import("./pages/DetailLigne"));

export default function Outils() {
  const [reseau, setReseau] = useState<Feature[] | null>(null);
  const [erreur, setErreur] = useState("");
  const [essai, setEssai] = useState(0);

  useEffect(() => {
    const controleur = new AbortController();
    get<{ features: Feature[] }>("/reseau", {}, controleur.signal)
      .then((r) => { if (!controleur.signal.aborted) setReseau(r.features); })
      .catch((e) => { if (!controleur.signal.aborted) setErreur(e instanceof Error ? e.message : String(e)); });
    return () => controleur.abort();
  }, [essai]);

  return (
    <section className="outils-initiaux">
      <div className="outils-entete">
        <div>
          <h2>Outils initiaux</h2>
          <p>Simulez des consignations datées, comparez deux instants et consultez la disponibilité des lignes.</p>
        </div>
        <Link to="/importer">Planning des travaux →</Link>
      </div>
      <nav className="outils-navigation" aria-label="Outils initiaux">
        <NavLink to="/outils" end>Simulation datée</NavLink>
        <NavLink to="/outils/comparer">Comparer</NavLink>
        <NavLink to="/outils/ligne">Détail d’une ligne</NavLink>
      </nav>
      {erreur ? (
        <div className="erreur" role="alert">
          {erreur} <button onClick={() => { setErreur(""); setReseau(null); setEssai((n) => n + 1); }}>Réessayer</button>
        </div>
      ) : reseau === null ? <p role="status">Chargement du réseau…</p> : (
        <Suspense fallback={<p role="status">Chargement de la fiche…</p>}>
          <Routes>
            <Route index element={<VueReseau reseau={reseau} />} />
            <Route path="comparer" element={<Comparer reseau={reseau} />} />
            <Route path="ligne" element={<DetailLigne reseau={reseau} />} />
            <Route path="ligne/:id" element={<DetailLigne reseau={reseau} />} />
            <Route path="*" element={<p>Outil introuvable. <Link to="/outils">Revenir à la simulation datée</Link></p>} />
          </Routes>
        </Suspense>
      )}
    </section>
  );
}
