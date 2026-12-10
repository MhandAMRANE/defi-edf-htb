// Le squelette du site : l'en-tête avec le menu, puis l'écran choisi selon l'adresse.
// Le réseau (postes + lignes) est chargé une seule fois ici et donné aux écrans qui en ont besoin.
import { lazy, Suspense, useEffect, useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { get, type Feature } from "./api";
import VueReseau from "./pages/VueReseau";
import Comparer from "./pages/Comparer";
const DetailLigne = lazy(() => import("./pages/DetailLigne"));
import Importer from "./pages/Importer";
import "./App.css";

export default function App() {
  const [reseau, setReseau] = useState<Feature[]>([]);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    get<{ features: Feature[] }>("/reseau")
      .then((d) => setReseau(d.features))
      .catch(() =>
        setErreur(
          "Impossible de joindre l'API : est-elle lancée sur le port 8000 ?",
        ),
      );
  }, []);

  return (
    <div className="page">
      <header>
        <h1>Réseau HTB Corse</h1>
        <span className="demo">
          Données anonymisées ou fictives · prototype pédagogique
        </span>
        <nav>
          <NavLink to="/" end>
            Vue réseau
          </NavLink>
          <NavLink to="/comparer">Comparer</NavLink>
          <NavLink to="/ligne">Détail d'une ligne</NavLink>
          <NavLink to="/importer">Importer des travaux</NavLink>
        </nav>
      </header>

      {erreur && <div className="erreur">{erreur}</div>}

      {/* Selon l'adresse dans le navigateur, on affiche un écran ou un autre */}
      <Suspense fallback={<p>Chargement de la fiche…</p>}>
        <Routes>
          <Route path="/" element={<VueReseau reseau={reseau} />} />
          <Route path="/comparer" element={<Comparer reseau={reseau} />} />
          <Route path="/ligne" element={<DetailLigne reseau={reseau} />} />
          <Route path="/ligne/:id" element={<DetailLigne reseau={reseau} />} />
          <Route path="/importer" element={<Importer />} />
        </Routes>
      </Suspense>
    </div>
  );
}
