import { Suspense, useEffect, useMemo } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useChargement, usePeriode } from "../api";
import { cibleNavigation } from "../navigation";
import Icone from "./Icone";
import { creerNomsPostes } from "./libelles-postes";
import { ContexteNomsPostes } from "./noms-postes";
import type { FeatureCollection } from "geojson";

type Referentiel = FeatureCollection<GeoJSON.Geometry, { objet: string; nom: string }>;
const NAVIGATION = [
  { path: "/", nom: "reseau", texte: "Réseau" },
  { path: "/comparaison", nom: "comparaison", texte: "Comparer" },
  { path: "/travaux", nom: "travaux", texte: "Travaux" },
  { path: "/rapports", nom: "rapports", texte: "Rapports" },
  { path: "/parametres", nom: "parametres", texte: "Réglages" },
];

export default function Coque() {
  const periode = usePeriode();
  const { search, pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0, behavior: "auto" }); }, [pathname]);
  const { donnees: reseau } = useChargement<Referentiel>("/reseau", {});
  const nomsPostes = useMemo(() => creerNomsPostes((reseau?.features ?? []).flatMap(({ properties, geometry }) =>
    properties.objet === "poste" && geometry?.type === "Point"
      ? [{ nom: properties.nom, lon: geometry.coordinates[0], lat: geometry.coordinates[1] }] : []
  )), [reseau]);
  const postes = reseau?.features.filter(ouvrage => ouvrage.properties.objet === "poste").length;
  const lignes = reseau?.features.filter(ouvrage => ouvrage.properties.objet === "ligne").length;
  const cible = (path: string) => cibleNavigation(path, search);
  const donnees = new URLSearchParams(search);
  donnees.set("reglage", "donnees");

  return <>
    <a className="platform-skip" href="#contenu">Aller au contenu</a>
    <header className="platform-header">
      <Link to={cible("/")} className="platform-brand" aria-label="EDF Corse — Réseau HTB">
        <img src={`${import.meta.env.BASE_URL}identite/edf.svg`} alt="EDF" />
        <span><strong>Réseau HTB</strong><small>Corse</small></span>
      </Link>
      <span className="platform-context">Systèmes énergétiques insulaires</span>
      <div className="platform-header-actions">
        <Link className="platform-environment" to={{ pathname: "/parametres", search: `?${donnees}` }}>
          {periode && <span>{periode.jeu_fictif ? "Démonstration fictive" : "Réseau de référence"}</span>}
          {reseau && <small>{postes} postes · {lignes} lignes</small>}
        </Link>
        <Link className="platform-primary" to={cible("/rapports")}><Icone nom="export" /> Exporter</Link>
      </div>
    </header>
    <div className="platform-shell">
      <nav className="platform-nav" aria-label="Navigation principale">
        {NAVIGATION.map(item => <NavLink key={item.path} to={cible(item.path)} end={item.path === "/"} className={({isActive}) => `platform-nav-link${isActive ? " active" : ""}`}>
          <Icone nom={item.nom} /><span>{item.texte}</span>
        </NavLink>)}
        <span className="platform-rail-label" aria-hidden="true">HTB<br />90 kV</span>
      </nav>
      <main id="contenu" className="platform-main" tabIndex={-1}>
        <ContexteNomsPostes.Provider value={nomsPostes}><Suspense fallback={<div className="platform-loading" role="status">Chargement de l’espace…</div>}><Outlet /></Suspense></ContexteNomsPostes.Provider>
      </main>
    </div>
  </>;
}
