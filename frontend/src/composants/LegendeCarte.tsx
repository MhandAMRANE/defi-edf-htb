import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Control, DomEvent, DomUtil } from "leaflet";
import { useMap } from "react-leaflet";
import { C, type Grandeurs, type Situation } from "../api";
import { filtreActif, styleLigneMode, type FiltrePostes, type ModeLignes, type ModePostes } from "../modes";
import LegendeModes from "./ModesCarte";
import "./legende-carte.css";

type Props = {
  mode: "reseau" | "secours" | "apres";
  comparaison: boolean;
  situation: Situation;
  modeLignes: ModeLignes;
  modePostes: ModePostes;
  filtre: FiltrePostes;
  grandeurs: Grandeurs | null;
  risques: boolean;
  transits: boolean;
  equipements: boolean;
  posteDeplie: string | null;
};

export default function LegendeCarte({ mode, comparaison, situation, modeLignes, modePostes, filtre, grandeurs, risques, transits, equipements, posteDeplie }: Props) {
  const carte = useMap();
  const [conteneur] = useState(() => DomUtil.create("div", "controle-legende-carte"));
  const [ouvert, setOuvert] = useState(false);
  const contenuId = useId();
  const bouton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controle = new Control({ position: "bottomright" });
    controle.onAdd = () => conteneur;
    controle.addTo(carte);
    DomEvent.disableClickPropagation(conteneur);
    DomEvent.disableScrollPropagation(conteneur);
    DomEvent.on(conteneur, "keydown keyup keypress", DomEvent.stopPropagation);
    return () => {
      DomEvent.off(conteneur);
      controle.remove();
    };
  }, [carte, conteneur]);

  return createPortal(<section className="legende-carte" aria-label="Légende de la carte"
    onKeyDown={event => {
      if (event.key === "Escape" && ouvert) {
        event.preventDefault();
        event.stopPropagation();
        setOuvert(false);
        bouton.current?.focus();
      }
    }}>
    <button ref={bouton} type="button" className="legende-carte-bouton" aria-expanded={ouvert} aria-controls={contenuId}
      onClick={() => setOuvert(!ouvert)}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M1 4h5m-5 8h5m3-8h6m-6 8h6" /><circle cx="3.5" cy="8" r="1.5" /><path d="M9 8h6" />
      </svg>
      Légende
      <svg className="legende-carte-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="m2 7.5 4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
    <div id={contenuId} className="legende-carte-contenu" hidden={!ouvert} tabIndex={0} role="region" aria-label="Repères cartographiques">
      {mode === "reseau" ? <LegendeReseau comparaison={comparaison} situation={situation} modeLignes={modeLignes}
          modePostes={modePostes} filtre={filtre} grandeurs={grandeurs} risques={risques} transits={transits} equipements={equipements} posteDeplie={posteDeplie} />
        : mode === "apres" ? <LegendeApres /> : <LegendeSecours />}
    </div>
  </section>, conteneur);
}

function LegendeReseau({ comparaison, situation, modeLignes, modePostes, filtre, grandeurs, risques, transits, equipements, posteDeplie }: Omit<Props, "mode">) {
  const trait = (style: React.CSSProperties) => <i style={{ borderTopWidth: 3, borderTopStyle: "solid", ...style }} />;
  const aEtatLigne = (etat: string) => situation.lignes.some(ligne => ligne.etat === etat);
  const aLigneService = aEtatLigne("en_service");
  const modeEtatLignes = modeLignes === "etat" || modeLignes === "mesure";
  const ligneSansGrandeur = !modeEtatLignes && aLigneService
    && (!grandeurs || situation.lignes.some(ligne => ligne.etat === "en_service"
      && !styleLigneMode(modeLignes, grandeurs.lignes[ligne.nom])));
  const afficherService = modeEtatLignes
    ? situation.lignes.some(ligne => ligne.etat === "en_service" && (modeLignes !== "etat" || !risques || !ligne.critique))
    : ligneSansGrandeur;
  const afficherCritique = modeLignes === "etat" && risques
    && situation.lignes.some(ligne => ligne.etat === "en_service" && ligne.critique);
  const etatsParticuliers = ["degrade", "inconnu", "consigne", "consigne_fictif", "perte", "panne", "hors_service", "ouverte"]
    .some(aEtatLigne);
  const posteEtatVisible = (nom: string) => modePostes === "etat" || !grandeurs?.postes[nom];
  const posteSansAlimentation = situation.postes.some(poste => poste.statut === "sans_alimentation" && posteEtatVisible(poste.nom));
  const posteInconnu = situation.postes.some(poste => poste.statut === "inconnu" && posteEtatVisible(poste.nom));
  const posteMenace = modePostes === "etat" && risques && situation.postes.some(poste => poste.menace && poste.statut === "alimente");
  const annotations = situation.lignes.some(ligne => ligne.annotations?.length) || situation.postes.some(poste => poste.annotations?.length);
  const nomsPostes = new Set(situation.postes.map(poste => poste.nom));
  const equipementsDessines = equipements
    ? situation.equipements.filter(equipement => equipement.poste && equipement.poste !== posteDeplie && nomsPostes.has(equipement.poste))
    : [];
  const equipementsVisibles = equipementsDessines.length > 0;
  const aEtatEquipement = (...etats: string[]) => equipementsDessines.some(equipement => etats.includes(equipement.etat));
  const transitVisible = transits && modeEtatLignes && situation.lignes.some(ligne => ligne.transit_mw !== null);
  const modesActifs = !modeEtatLignes || modePostes !== "etat" || filtreActif(filtre);

  return (
    <div className="legende">
      {modesActifs && <LegendeModes lignes={modeLignes} postes={modePostes} filtre={filtre} grandeurs={grandeurs} couvert={situation.donnees.couvert} />}
      <dl className="legende-reperes">
        {(afficherService || afficherCritique || etatsParticuliers || transitVisible) && <div>
          <dt>{modeEtatLignes ? "Lignes" : "États des lignes"}</dt>
          <dd>
            {afficherService && <span>{trait({ borderColor: C.gris })}{modeEtatLignes ? "En service" : "En service · valeur absente"}</span>}
            {afficherCritique && <span>{trait({ borderColor: C.orange })}Critique si elle tombe</span>}
            {aEtatLigne("degrade") && <span><svg width="20" height="6" aria-hidden><line x1="0" y1="3" x2="20" y2="3" stroke={C.sarcelle} strokeWidth="3" strokeDasharray="10 4 2 4" /></svg>Dégradée</span>}
            {aEtatLigne("inconnu") && <span>{trait({ borderColor: C.gris, borderTopStyle: "dashed" })}État inconnu</span>}
            {aEtatLigne("consigne") && <span>{trait({ borderColor: C.bleu, borderTopStyle: "dashed" })}Consignée</span>}
            {aEtatLigne("consigne_fictif") && <span>{trait({ borderColor: C.bleu, borderTopStyle: "dotted" })}Consignation fictive</span>}
            {aEtatLigne("perte") && <span>{trait({ borderColor: C.rouge, borderTopStyle: "dotted" })}Perte simulée</span>}
            {aEtatLigne("panne") && <span>{trait({ borderColor: C.rouge })}Panne</span>}
            {aEtatLigne("hors_service") && <span>{trait({ borderColor: C.texte, borderTopStyle: "dashed" })}Hors service</span>}
            {aEtatLigne("ouverte") && <span>{trait({ borderColor: C.bleu, borderTopStyle: "dashed" })}Ouverte</span>}
          </dd>
          {transitVisible && <p className="discret">Épaisseur des lignes en service : transit historique mesuré.</p>}
        </div>}
        {(posteMenace || posteSansAlimentation || posteInconnu) && <div>
          <dt>Postes</dt>
          <dd>
            {posteMenace && <span><b className="rond" style={{ background: C.orange }} />Menacé si un ouvrage tombe</span>}
            {posteSansAlimentation && <span><b className="rond grand" style={{ background: C.rouge }} />Sans alimentation</span>}
            {posteInconnu && <span><b className="rond" style={{ background: C.grisClair }} />État inconnu</span>}
          </dd>
        </div>}
        {equipementsVisibles && <div>
          <dt>Équipements</dt>
          <dd>
            {aEtatEquipement("en_service") && <span><b className="rond petit" style={{ background: C.texte }} />En service</span>}
            {aEtatEquipement("consigne", "consigne_fictif", "ouverte") && <span><b className="rond petit" style={{ background: C.bleu }} />Consigné ou ouvert</span>}
            {aEtatEquipement("degrade") && <span><b className="rond petit" style={{ background: C.sarcelle }} />Dégradé</span>}
            {aEtatEquipement("perte", "panne") && <span><b className="rond petit" style={{ background: C.rouge }} />Perte ou panne</span>}
            {aEtatEquipement("inconnu", "hors_service") && <span><b className="rond petit" style={{ background: C.gris }} />Inconnu ou hors service</span>}
          </dd>
        </div>}
        {annotations && <div><dt>Repères</dt><dd><span><b className="bulle-legende" aria-hidden="true">💬</b>Annotation</span></dd></div>}
      </dl>
      {comparaison && <span className="discret">Éléments identiques estompés lorsqu’ils gardent leur couleur d’état.</span>}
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
