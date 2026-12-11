import { useId, useRef } from "react";
import Icone from "./Icone";
import { couleurHeatmap, MAX_CONSOMMATION_MW, type MetriqueHeatmap } from "../heatmap";

const nombre = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const couleur = (intensite: number) => `rgb(${couleurHeatmap(intensite).join(" ")})`;
const reperes = [[0, "Bleu"], [.25, "Cyan"], [.5, "Jaune"], [.75, "Orange"], [1, "Rouge"]] as const;

export default function AideHeatmap({ mode }: { mode: MetriqueHeatmap }) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <>
    <button className="aide-icone" type="button" aria-label="Comprendre les couleurs" title="Aide : couleurs de la heatmap" aria-haspopup="dialog" onClick={() => dialogue.current?.showModal()}>
      <Icone nom="aide" />
    </button>
    <dialog ref={dialogue} className="heatmap-aide" aria-labelledby={`${id}-titre`} aria-describedby={`${id}-intro`}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
      onClick={event => { if (event.target === event.currentTarget) dialogue.current?.close(); }}>
      <div className="heatmap-aide-entete">
        <h2 id={`${id}-titre`}>Comprendre la heatmap</h2>
        <form method="dialog"><button type="submit" autoFocus aria-label="Fermer l’aide de la heatmap">Fermer ×</button></form>
      </div>
      <div className="heatmap-aide-contenu">
        <p id={`${id}-intro`}>La heatmap représente le réseau électrique. Les couleurs changent de sens selon la donnée choisie : <strong>la consommation décrit la demande en puissance ; le risque décrit l’alimentation et l’exposition des postes.</strong></p>
        <p className="heatmap-aide-mode">Mode affiché : <strong>{mode === "consommation" ? "Consommation · MW" : "Risque d’alimentation"}</strong></p>
        <section aria-labelledby={`${id}-consommation`}>
          <h3 id={`${id}-consommation`}>Consommation : quelle demande électrique ?</h3>
          <p>Les valeurs sont les consommations hebdomadaires de référence des postes, en mégawatts (MW).</p>
          <table className="heatmap-aide-table">
            <caption>Échelle fixe des couleurs, avant le lissage entre les postes</caption>
            <thead><tr><th scope="col">Couleur</th><th scope="col">Consommation</th></tr></thead>
            <tbody>{reperes.map(([intensite, libelle]) => <tr key={libelle}>
              <th scope="row"><span className="heatmap-aide-pastille" style={{ backgroundColor: couleur(intensite) }} aria-hidden="true" />{libelle}</th>
              <td>{intensite === 1 ? "≥ " : ""}{nombre.format(intensite * MAX_CONSOMMATION_MW)} MW</td>
            </tr>)}</tbody>
          </table>
          <p><strong>Rouge signifie une forte consommation, pas forcément une surcharge ou une coupure.</strong> Le plafond de {MAX_CONSOMMATION_MW} MW est un réglage d’affichage, pas une limite de capacité des ouvrages.</p>
          <p>Calcul : la consommation est divisée par {MAX_CONSOMMATION_MW}, puis le résultat est limité entre 0 et 1 pour choisir une couleur du dégradé. Par exemple, 20 MW donne {nombre.format(20 / MAX_CONSOMMATION_MW)}, entre cyan et jaune. L’échelle reste identique entre les dates et entre les cartes A/B.</p>
        </section>
        <section aria-labelledby={`${id}-risque`}>
          <h3 id={`${id}-risque`}>Risque : quelle situation d’alimentation ?</h3>
          <dl className="heatmap-aide-risques">
            <div><dt><span className="heatmap-aide-pastille" style={{ backgroundColor: couleur(0) }} aria-hidden="true" />Bleu · indice 0</dt><dd>Poste alimenté, sans nouvelle menace signalée pour cette situation.</dd></div>
            <div><dt><span className="heatmap-aide-pastille" style={{ backgroundColor: couleur(.55) }} aria-hidden="true" />Jaune/orangé · indice 0,55</dt><dd>Poste menacé : la perte supplémentaire d’un ouvrage pourrait couper son alimentation. C’est l’exposition à une perte supplémentaire.</dd></div>
            <div><dt><span className="heatmap-aide-pastille" style={{ backgroundColor: couleur(1) }} aria-hidden="true" />Rouge · indice 1</dt><dd>Poste sans alimentation dans la situation sélectionnée.</dd></div>
          </dl>
          <p><strong>L’indice 0,55 est un repère de couleur. Il ne signifie pas 55 % de probabilité de coupure.</strong> Ce mode reprend les états et les menaces calculés pour la date et les simulations sélectionnées.</p>
        </section>
        <section aria-labelledby={`${id}-lissage`}>
          <h3 id={`${id}-lissage`}>Pourquoi des zones colorées entre les postes ?</h3>
          <p>Les valeurs des postes voisins sont mélangées dans un rayon d’environ 35 km, avec davantage de poids pour les plus proches. Ce lissage produit les nappes colorées façon carte météo.</p>
          <p><strong>Entre les postes, la couleur est une interpolation visuelle, pas une mesure locale.</strong> Les valeurs inconnues sont exclues ; la heatmap est masquée hors couverture des données. Cliquez sur un poste pour consulter ses valeurs.</p>
          <p>Quand vous déplacez le temps ou lancez la lecture, les couleurs suivent la situation chargée. La consommation peut rester identique d’une heure à l’autre car sa référence est hebdomadaire ; le risque évolue avec les événements et les simulations.</p>
        </section>
      </div>
    </dialog>
  </>;
}
