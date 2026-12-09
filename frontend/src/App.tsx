// Carte du réseau HTB : on choisit un instant, la carte colore chaque ligne selon son état.
import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Polyline, CircleMarker, Tooltip } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "./App.css";

// Adresse de notre API FastAPI
const API = "http://localhost:8000";

// ---------- Les types : la forme des données renvoyées par l'API ----------
type Feature = {
  geometry: { type: "Point" | "LineString"; coordinates: any };
  properties: { id: number; nom: string; objet: "poste" | "ligne"; tension_kv: number };
};
type EtatLigne = { ligne_id: number; nom: string; etat: string; motif: string | null; fin: string | null };
type Etat = { periode: string; nb_lignes_coupees: number; lignes: EtatLigne[] };
type Analyse = { score: number; niveau: "vert" | "orange" | "rouge"; message: string; postes_isoles: string[] };

// Couleur d'une ligne selon son état
const COULEURS: Record<string, string> = {
  en_service: "#1D9E75", travaux: "#EF9F27", panne: "#E24B4A", hors_service: "#888780",
};

// Décalage en heures (curseur) -> texte "AAAA-MM-JJTHH:00" attendu par l'API
function versInstant(decalageHeures: number): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + decalageHeures);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
}

export default function App() {
  const [reseau, setReseau] = useState<Feature[]>([]);
  const [decalage, setDecalage] = useState(0);        // 0 = maintenant, négatif = passé, positif = futur
  const [etat, setEtat] = useState<Etat | null>(null);
  const [analyse, setAnalyse] = useState<Analyse | null>(null);
  const [erreur, setErreur] = useState("");
  const instant = versInstant(decalage);

  // 1. Au démarrage : on charge le réseau (postes + lignes) une seule fois
  useEffect(() => {
    fetch(`${API}/reseau`)
      .then((r) => r.json())
      .then((d) => setReseau(d.features))
      .catch(() => setErreur("Impossible de joindre l'API : est-elle lancée sur le port 8000 ?"));
  }, []);

  // 2. À chaque changement d'instant : on demande l'état du réseau et son analyse
  useEffect(() => {
    fetch(`${API}/etat?instant=${instant}`).then((r) => r.json()).then(setEtat).catch(() => {});
    fetch(`${API}/analyse?instant=${instant}`).then((r) => r.json()).then(setAnalyse).catch(() => {});
  }, [instant]);

  // Pour retrouver vite l'état d'une ligne à partir de son id
  const etatParLigne = useMemo(() => {
    const m = new Map<number, EtatLigne>();
    etat?.lignes.forEach((l) => m.set(l.ligne_id, l));
    return m;
  }, [etat]);

  const lignes = reseau.filter((f) => f.properties.objet === "ligne");
  const postes = reseau.filter((f) => f.properties.objet === "poste");
  const coupees = etat?.lignes.filter((l) => l.etat !== "en_service") ?? [];

  return (
    <div className="page">
      <header>
        <h1>Réseau HTB Corse</h1>
        <span className="demo">Données de démonstration</span>
      </header>

      {erreur && <div className="erreur">{erreur}</div>}

      {/* ---------- Le curseur du temps ---------- */}
      <div className="curseur">
        <input type="range" min={-24 * 365} max={24 * 120} step={1}
               value={decalage} onChange={(e) => setDecalage(Number(e.target.value))} />
        <div className="instant">
          <strong>{instant.replace("T", " à ")}</strong>
          <span className={etat?.periode === "futur" ? "futur" : "passe"}>
            {decalage === 0 ? "maintenant" : etat?.periode === "futur" ? "futur (travaux prévus)" : "passé (historique)"}
          </span>
          <button onClick={() => setDecalage(0)}>Aujourd'hui</button>
        </div>
      </div>

      <div className="contenu">
        {/* ---------- La carte ---------- */}
        <MapContainer center={[42.15, 9.1]} zoom={8} className="carte">
          <TileLayer attribution="&copy; OpenStreetMap"
                     url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {lignes.map((f) => {
            const e = etatParLigne.get(f.properties.id);
            const couleur = COULEURS[e?.etat ?? "en_service"];
            // GeoJSON donne [longitude, latitude], Leaflet attend [latitude, longitude]
            const points = f.geometry.coordinates.map(([lon, lat]: number[]) => [lat, lon]);
            return (
              <Polyline key={f.properties.id} positions={points}
                        pathOptions={{ color: couleur, weight: e?.etat === "en_service" ? 4 : 7,
                                       dashArray: e?.etat === "travaux" ? "10 8" : undefined }}>
                <Tooltip>{f.properties.nom} : {e?.etat ?? "en_service"}{e?.motif ? ` (${e.motif})` : ""}</Tooltip>
              </Polyline>
            );
          })}
          {postes.map((f) => {
            const [lon, lat] = f.geometry.coordinates;
            const isole = analyse?.postes_isoles.includes(f.properties.nom);
            return (
              <CircleMarker key={`p${f.properties.id}`} center={[lat, lon]} radius={isole ? 10 : 6}
                            pathOptions={{ color: isole ? "#E24B4A" : "#2C2C2A", fillColor: isole ? "#E24B4A" : "#fff", fillOpacity: 1 }}>
                <Tooltip>{f.properties.nom}{isole ? " : ISOLÉ" : ""}</Tooltip>
              </CircleMarker>
            );
          })}
        </MapContainer>

        {/* ---------- Le panneau d'informations ---------- */}
        <aside>
          {analyse && (
            <div className={`alerte ${analyse.niveau}`}>
              <div className="score">Robustesse : {analyse.score}/100</div>
              <div>{analyse.message}</div>
            </div>
          )}
          <h2>Lignes coupées ({coupees.length})</h2>
          {coupees.length === 0 && <p>Toutes les lignes sont en service.</p>}
          <ul>
            {coupees.map((l) => (
              <li key={l.ligne_id}>
                <span className="pastille" style={{ background: COULEURS[l.etat] }} />
                <strong>{l.nom}</strong> : {l.etat}{l.motif ? ` (${l.motif})` : ""}
              </li>
            ))}
          </ul>
          <div className="legende">
            <span><i style={{ background: COULEURS.en_service }} />En service</span>
            <span><i style={{ background: COULEURS.travaux }} />Travaux</span>
            <span><i style={{ background: COULEURS.panne }} />Panne</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
