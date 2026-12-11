import { useMemo } from "react";
import { createPortal } from "react-dom";
import { divIcon } from "leaflet";
import { Marker } from "react-leaflet";
import type { DetailPoste } from "../api";
import { ENTETE_POSTE, dispositionPoste } from "./geometrie-poste";
import SchemaPoste from "./SchemaPoste";

export type EmprisePoste = { ancre: [number, number]; echelle: number };

type Props = { libelle: string; detail: DetailPoste; emprise: EmprisePoste; choisi: string | null; onOuvrage: (id: string) => void; onFermer: () => void; onDossier?: () => void };

/** Un nœud du graphe à taille écran constante, ancré au poste géographique. */
export default function DeploiementPoste({ libelle, detail, emprise, choisi, onOuvrage, onFermer, onDossier }: Props) {
  const { largeur, hauteur } = dispositionPoste(detail.schema);
  const conteneur = useMemo(() => document.createElement("div"), []);
  const icone = useMemo(() => divIcon({
    className: "poste-deploye-ancrage", html: conteneur,
    iconSize: [largeur * emprise.echelle, (hauteur + ENTETE_POSTE) * emprise.echelle],
    iconAnchor: [largeur * emprise.echelle / 2, (ENTETE_POSTE + 92 + (detail.schema.jeux_de_barres.length - 1) * 22) * emprise.echelle],
  }), [conteneur, largeur, hauteur, emprise.echelle, detail.schema.jeux_de_barres.length]);
  return <>
    <Marker position={emprise.ancre} icon={icone} zIndexOffset={1000} keyboard={false} />
    {createPortal(<svg className="poste-deploye" viewBox={`0 0 ${largeur} ${hauteur + ENTETE_POSTE}`} width="100%" height="100%" aria-label={`Schéma du poste ${libelle}`}>
      <g onDoubleClick={e => e.stopPropagation()}>
        <rect x={1} y={1} width={largeur - 2} height={hauteur + ENTETE_POSTE - 2} rx={2} fill="#fff" fillOpacity={0.97} stroke="#74839a" strokeWidth={1} strokeDasharray="5 5" />
        <text x={12} y={17} className="poste-deploye-titre">{libelle}</text>
        {detail.tension_kv != null && <text x={12} y={31} className="poste-deploye-tension">{detail.tension_kv} kV</text>}
        {onDossier && <g className="poste-deploye-plus" role="button" tabIndex={0} aria-label="Afficher plus : ouvrir la fiche complète"
          onClick={e => { e.stopPropagation(); onDossier(); }}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onDossier(); } }}>
          <title>Afficher plus dans la fiche complète</title>
          <rect x={largeur - 64} y={5} width={26} height={24} rx={2} fill="#fff" stroke="#bdc8d6" />
          <path d={`M${largeur - 51} 10v14m-7 -7h14`} stroke="#001a70" strokeWidth={1.8} fill="none" />
        </g>}
        <g className="poste-deploye-fermer" role="button" tabIndex={0} aria-label={`Fermer le schéma de ${libelle}`}
          onClick={e => { e.stopPropagation(); onFermer(); }}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onFermer(); } }}>
          <title>Fermer le schéma</title>
          <rect x={largeur - 32} y={5} width={26} height={24} rx={2} fill="#fff" stroke="#bdc8d6" />
          <path d={`M${largeur - 24} 12l10 10m0 -10l-10 10`} stroke="#001a70" strokeWidth={1.8} fill="none" />
        </g>
        <g transform={`translate(0 ${ENTETE_POSTE})`}><SchemaPoste schema={detail.schema} choisi={choisi} onOuvrage={onOuvrage} integre /></g>
      </g>
    </svg>, conteneur)}
  </>;
}
