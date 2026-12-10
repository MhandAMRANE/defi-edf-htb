import { lazy, Suspense } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useParams } from "react-router-dom";

import Icone from "./composants/Icone";
import { usePeriode } from "./api";
import { initialiserComparaison } from "./scenario-url";
import PreferencesProvider from "./composants/PreferencesProvider";
import "./App.css";
import "./platform.css";
const EspaceReseau = lazy(() => import("./pages/EspaceReseau"));
const Travaux = lazy(() => import("./pages/Travaux"));
const Rapports = lazy(() => import("./pages/Rapports"));
const Parametres = lazy(() => import("./pages/Parametres"));

function AncienneRoute() {
  const { pathname, search } = useLocation();
  const { id } = useParams();
  const p = new URLSearchParams(search);
  const ligneId = id ?? pathname.match(/\/ligne\/(\d+)/)?.[1];
  if (ligneId) { p.set("ligne_id", ligneId); p.set("historique", "1"); }
  const comparaison = pathname.includes("comparer");
  if (comparaison) {
    if (p.get("t1")) p.set("a", p.get("t1")!);
    if (p.get("t2")) p.set("b", p.get("t2")!);
    p.delete("t1"); p.delete("t2");
  }
  return <Navigate to={{ pathname: comparaison ? "/comparaison" : "/", search: p.toString() ? `?${p}` : "" }} replace />;
}
function AncienImport() {
  const { search } = useLocation();
  const p = new URLSearchParams(search); p.set("onglet", "import");
  return <Navigate to={{pathname:"/travaux",search:`?${p}`}} replace />;
}
function Coque() {
  const periode = usePeriode();
  const { search, pathname } = useLocation();
  const navigation = [
    { path: "/", nom: "reseau", texte: "Réseau" },
    { path: "/comparaison", nom: "comparaison", texte: "Comparer" },
    { path: "/travaux", nom: "travaux", texte: "Travaux" },
    { path: "/rapports", nom: "rapports", texte: "Rapports" },
    { path: "/parametres", nom: "parametres", texte: "Réglages" },
  ];
  // Chaque section conserve les scénarios partageables dans l’adresse.
  const cible = (path: string) => {
    let params = new URLSearchParams(search);
    if (path === "/comparaison") {
      for (const cle of ["secours", "st", "se", "sb", "sc", "sd"]) params.delete(cle);
      params = initialiserComparaison(params, params.has("comparer") ? 1 : 7);
    }
    if (path === "/") for (const cle of ["b", "fb", "pb", "cb", "rb", "comparer"]) params.delete(cle);
    return { pathname: path, search: params.size ? `?${params}` : "" };
  };
  return <>
    <a className="platform-skip" href="#contenu">Aller au contenu</a>
    <header className="platform-header">
      <Link to={cible("/")} className="platform-brand" aria-label="EDF Corse — Réseau HTB">
        <img src={`${import.meta.env.BASE_URL}identite/edf.svg`} alt="EDF" />
        <span><strong>Réseau HTB</strong><small>Corse</small></span>
      </Link>
      <span className="platform-context">Systèmes énergétiques insulaires</span>
      <div className="platform-header-actions">
        <span className="platform-environment">{periode && (periode.jeu_fictif ? "Données fictives · " : "Données de référence · ")}Prototype pédagogique</span>
        <Link className="platform-primary" to={cible("/rapports")}><Icone nom="export" /> Exporter</Link>
      </div>
    </header>
    <div className="platform-shell">
      <nav className="platform-nav" aria-label="Navigation principale">
        {navigation.map(n => <NavLink key={n.path} to={cible(n.path)} end={n.path === "/"} className={({isActive}) => isActive || (n.path === "/travaux" && pathname === "/importer") ? "platform-nav-link active" : "platform-nav-link"}>
          <Icone nom={n.nom} /><span>{n.texte}</span>
        </NavLink>)}
        <span className="platform-rail-label" aria-hidden="true">HTB<br />90 kV</span>
      </nav>
      <main id="contenu" className="platform-main" tabIndex={-1}>
        <Suspense fallback={<div className="platform-loading" role="status">Chargement de l’espace…</div>}>
          <Routes>
            <Route path="/" element={<EspaceReseau />} />
            <Route path="/comparaison" element={<EspaceReseau mode="comparaison" />} />
            <Route path="/travaux" element={<Travaux />} />
            <Route path="/importer" element={<AncienImport />} />
            <Route path="/rapports" element={<Rapports />} />
            <Route path="/parametres" element={<Parametres />} />
            <Route path="/outils/*" element={<AncienneRoute />} />
            <Route path="/comparer" element={<AncienneRoute />} />
            <Route path="/ligne" element={<AncienneRoute />} />
            <Route path="/ligne/:id" element={<AncienneRoute />} />
            <Route path="*" element={<section className="platform-empty"><h1>Page introuvable</h1><p>Cette adresse ne correspond à aucun espace de travail.</p><Link to={cible("/")}>Revenir au réseau</Link></section>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  </>;
}
export default function App() { return <PreferencesProvider><Coque /></PreferencesProvider>; }
