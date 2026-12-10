// Le squelette du site : l'en-tête avec le menu, puis l'écran choisi selon l'adresse.
import { lazy, Suspense } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import EspaceReseau from "./pages/EspaceReseau";
import Importer from "./pages/Importer";
import "./App.css";

const Outils = lazy(() => import("./outils/Outils"));

export default function App() {
  return (
    <>
      {/* Bandeau aux couleurs EDF (habillage seulement : les cartes et graphiques gardent leur propre code couleur) */}
      <header className="bandeau">
        <div className="bandeau-interieur">
          <h1>Réseau HTB Corse</h1>
          <span className="demo">Données anonymisées · prototype pédagogique</span>
          <nav>
            <NavLink to="/" end>Réseau</NavLink>
            <NavLink to="/importer">Planning des travaux</NavLink>
            <NavLink to="/outils">Outils initiaux</NavLink>
          </nav>
        </div>
      </header>
      <div className="page">
        <Routes>
          <Route path="/" element={<EspaceReseau />} />
          <Route path="/importer" element={<Importer />} />
          <Route path="/outils/*" element={<Suspense fallback={<p role="status">Chargement des outils…</p>}><Outils /></Suspense>} />
        </Routes>
      </div>
    </>
  );
}
