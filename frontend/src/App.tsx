// Le squelette du site : l'en-tête avec le menu, puis l'écran choisi selon l'adresse.
import { Navigate, NavLink, Route, Routes, useLocation, useParams } from "react-router-dom";
import EspaceReseau from "./pages/EspaceReseau";
import Importer from "./pages/Importer";
import { usePeriode } from "./api";
import "./App.css";

function AncienneRoute() {
  const { pathname, search } = useLocation();
  const { id } = useParams();
  const p = new URLSearchParams(search);
  const ligneId = id ?? pathname.match(/\/ligne\/(\d+)/)?.[1];
  if (ligneId) { p.set("ligne_id", ligneId); p.set("historique", "1"); }
  if (pathname.includes("comparer")) {
    if (p.get("t1")) p.set("a", p.get("t1")!);
    if (p.get("t2")) p.set("b", p.get("t2")!);
    if (!p.get("b")) p.set("comparer", "1");
    p.delete("t1"); p.delete("t2");
  }
  return <Navigate to={{ pathname: "/", search: p.toString() ? `?${p}` : "" }} replace />;
}

export default function App() {
  const periode = usePeriode();
  return (
    <>
      {/* Bandeau aux couleurs EDF (habillage seulement : les cartes et graphiques gardent leur propre code couleur) */}
      <header className="bandeau">
        <div className="bandeau-interieur">
          <h1>Réseau HTB Corse</h1>
          <span className="demo">{periode?.jeu_fictif ? "Données fictives · " : ""}Prototype pédagogique</span>
          <nav>
            <NavLink to="/" end>Réseau</NavLink>
            <NavLink to="/importer">Planning des travaux</NavLink>
          </nav>
        </div>
      </header>
      <div className="page">
        <Routes>
          <Route path="/" element={<EspaceReseau />} />
          <Route path="/importer" element={<Importer />} />
          <Route path="/outils/*" element={<AncienneRoute />} />
          <Route path="/comparer" element={<AncienneRoute />} />
          <Route path="/ligne" element={<AncienneRoute />} />
          <Route path="/ligne/:id" element={<AncienneRoute />} />
        </Routes>
      </div>
    </>
  );
}
