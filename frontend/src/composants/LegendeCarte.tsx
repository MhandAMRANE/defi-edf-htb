import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Control, DomEvent, DomUtil } from "leaflet";
import { useMap } from "react-leaflet";
import { C } from "../api";
import "./legende-carte.css";

type Props = { mode: "reseau" | "secours" | "apres"; comparaison: boolean; couvert: boolean };

function assezDePlace(element: HTMLElement) {
  return element.clientWidth >= 560 && element.clientHeight >= 280;
}

export default function LegendeCarte({ mode, comparaison, couvert }: Props) {
  const carte = useMap();
  const [conteneur] = useState(() => DomUtil.create("div", "controle-legende-carte"));
  const [grandeCarte, setGrandeCarte] = useState(() => assezDePlace(carte.getContainer()));
  const [choix, setChoix] = useState<boolean | null>(null);
  const ouvert = choix ?? grandeCarte;
  const contenuId = useId();
  const bouton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controle = new Control({ position: "bottomright" });
    controle.onAdd = () => conteneur;
    controle.addTo(carte);
    DomEvent.disableClickPropagation(conteneur);
    DomEvent.disableScrollPropagation(conteneur);
    DomEvent.on(conteneur, "keydown keyup keypress", DomEvent.stopPropagation);
    const mesurer = () => setGrandeCarte(assezDePlace(carte.getContainer()));
    carte.on("resize", mesurer);
    return () => {
      carte.off("resize", mesurer);
      DomEvent.off(conteneur);
      controle.remove();
    };
  }, [carte, conteneur]);

  return createPortal(<section className="legende-carte" aria-label="Légende de la carte"
    onKeyDown={event => {
      if (event.key === "Escape" && ouvert) {
        event.preventDefault();
        event.stopPropagation();
        setChoix(false);
        bouton.current?.focus();
      }
    }}>
    <button ref={bouton} type="button" className="legende-carte-bouton" aria-expanded={ouvert} aria-controls={contenuId}
      onClick={() => setChoix(!ouvert)}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M1 4h5m-5 8h5m3-8h6m-6 8h6" /><circle cx="3.5" cy="8" r="1.5" /><path d="M9 8h6" />
      </svg>
      Légende
      <svg className="legende-carte-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="m2 7.5 4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
    <div id={contenuId} className="legende-carte-contenu" hidden={!ouvert} tabIndex={0} role="region" aria-label="Repères cartographiques">
      {mode === "reseau" ? <LegendeReseau comparaison={comparaison} couvert={couvert} />
        : mode === "apres" ? <LegendeApres /> : <LegendeSecours />}
    </div>
  </section>, conteneur);
}

function LegendeReseau({ comparaison, couvert }: { comparaison: boolean; couvert: boolean }) {
  const trait = (style: React.CSSProperties) => <i style={{ borderTopWidth: 3, borderTopStyle: "solid", ...style }} />;
  return (
    <div className="legende">
      <dl className="legende-reperes">
        <div>
          <dt>Lignes</dt>
          <dd>
            {couvert ? <>
              <span>{trait({ borderColor: C.gris })}En service</span>
              <span>{trait({ borderColor: C.orange })}Critique (N-1)</span>
              <span><svg width="20" height="6" aria-hidden><line x1="0" y1="3" x2="20" y2="3" stroke={C.sarcelle} strokeWidth="3" strokeDasharray="10 4 2 4" /></svg>Dégradée</span>
            </> : <span>{trait({ borderColor: C.gris, borderTopStyle: "dashed" })}État inconnu (hors couverture)</span>}
            <span>{trait({ borderColor: C.bleu, borderTopStyle: "dashed" })}Consignée</span>
            <span>{trait({ borderColor: C.bleu, borderTopStyle: "dotted" })}Consignation fictive</span>
            <span>{trait({ borderColor: C.rouge, borderTopStyle: "dotted" })}Perte simulée</span>
            <span>{trait({ borderColor: C.rouge })}Panne</span>
            <span>{trait({ borderColor: C.texte, borderTopStyle: "dashed" })}Hors service</span>
          </dd>
        </div>
        <div>
          <dt>Symboles</dt>
          <dd>
            {couvert && <>
              <span><b className="rond" style={{ background: C.orange }} />Poste menacé</span>
              <span><b className="rond grand" style={{ background: C.rouge }} />Sans alimentation</span>
            </>}
            <span><b className="bulle-legende" aria-hidden="true">💬</b>Annotation</span>
          </dd>
        </div>
      </dl>
      {comparaison && <span className="discret">Estompé = identique sur l'autre carte</span>}
    </div>
  );
}

function LegendeApres() {
  return (
    <div className="legende">
      <span>Couleurs habituelles : l'état du réseau une fois le plan exécuté (avant : carte de droite)</span>
      <span>⚡ Source principale</span>
      <span><i style={{ borderTop: `2px solid ${C.secours}` }} />Chemin de l'électricité</span>
      <span><b className="rond" style={{ background: "#fff", boxShadow: `0 0 0 3px ${C.secours}` }} />Poste réalimenté</span>
    </div>
  );
}

function LegendeSecours() {
  const trait = (style: React.CSSProperties) => <i style={{ borderTopWidth: 3, borderTopStyle: "solid", ...style }} />;
  return (
    <div className="legende">
      <span>⚡ Source principale</span>
      <span>{trait({ borderColor: C.secours, borderTopStyle: "dashed", borderTopWidth: 5 })}Chemin de l'électricité (➤ sens du courant)</span>
      <span><b className="badge-legende">⏱</b>Ligne en travaux à restituer</span>
      <span>{trait({ borderColor: C.secours, borderTopStyle: "dotted", borderTopWidth: 2 })}Reprise 20 kV</span>
      <span><b className="rond" style={{ background: "#fff", boxShadow: `0 0 0 3px ${C.secours}` }} />Poste à réalimenter</span>
      <span>{trait({ borderColor: C.rouge })}Ligne surchargée</span>
    </div>
  );
}
