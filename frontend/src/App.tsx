import { lazy } from "react";
import { Link, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import Coque from "./composants/Coque";
import PreferencesProvider from "./composants/PreferencesProvider";
import { ancienneDestination, cibleNavigation } from "./navigation";
import "./App.css";
import "./platform.css";

const EspaceReseau = lazy(() => import("./pages/EspaceReseau"));
const Travaux = lazy(() => import("./pages/Travaux"));
const Rapports = lazy(() => import("./pages/Rapports"));
const Parametres = lazy(() => import("./pages/Parametres"));

function AncienneRoute() {
  const { pathname, search } = useLocation();
  const { id } = useParams();
  return <Navigate to={ancienneDestination(pathname, search, id)} replace />;
}

function PageIntrouvable() {
  const { search } = useLocation();
  return <section className="platform-empty"><h1>Page introuvable</h1><Link to={cibleNavigation("/", search)}>Revenir au réseau</Link></section>;
}

export default function App() {
  return <PreferencesProvider><Routes><Route element={<Coque />}>
    <Route index element={<EspaceReseau />} />
    <Route path="comparaison" element={<EspaceReseau mode="comparaison" />} />
    <Route path="travaux" element={<Travaux />} />
    <Route path="rapports" element={<Rapports />} />
    <Route path="parametres" element={<Parametres />} />
    <Route path="importer" element={<AncienneRoute />} />
    <Route path="outils/*" element={<AncienneRoute />} />
    <Route path="comparer" element={<AncienneRoute />} />
    <Route path="ligne" element={<AncienneRoute />} />
    <Route path="ligne/:id" element={<AncienneRoute />} />
    <Route path="*" element={<PageIntrouvable />} />
  </Route></Routes></PreferencesProvider>;
}
