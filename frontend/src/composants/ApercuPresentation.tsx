import { useRef, useState, type KeyboardEvent } from "react";
import type { Diapositive, Presentation } from "../presentation-types";
import { etiquettesPresentation } from "../presentation-types";
import "../presentations.css";
import { LOGO_PRESENTATION, CONTOUR_PRESENTATION, rubriquePresentation } from "../presentation-identite";

const COULEURS = ["#001a70", "#b05a21", "#37766d", "#737b87"];
const connu = (valeur: number | null): valeur is number => valeur !== null && Number.isFinite(valeur);

function Graphique({ slide }: { slide: Diapositive }) {
  const series = slide.series ?? [];
  const etiquettes = etiquettesPresentation(slide.etiquettes ?? []);
  const seuils = slide.seuils ?? [];
  const valeurs = series.flatMap(s => s.valeurs.filter(connu));
  if (!valeurs.length) return <p className="presentation-no-data">Aucune mesure disponible sur cette période</p>;
  const borneBasse = slide.unite === "%" || valeurs.every(v => v >= 0) ? 0 : Math.min(...valeurs);
  const max = slide.unite === "%" ? Math.max(100, ...valeurs) : Math.max(...valeurs, ...seuils.map(s => s.valeur));
  const amplitude = Math.max(max - borneBasse, 1);
  const borneHaute = slide.unite === "%" ? max : max + amplitude * .08;
  const x = (i: number) => 70 + i / Math.max(etiquettes.length - 1, 1) * 810;
  const y = (v: number) => 300 - (v - borneBasse) / (borneHaute - borneBasse) * 250;
  const pas = Math.max(1, Math.ceil(etiquettes.length / 7));
  const legende = [...series.map((s, i) => ({ nom: s.nom, couleur: COULEURS[i % COULEURS.length] })), ...seuils.map(s => ({ nom: `${s.libelle} : ${s.valeur} ${slide.unite ?? ""}`, couleur: "#737b87" }))];
  return <div className="presentation-chart">
    <div className="presentation-chart-legend">{legende.map((s, i) => <span key={i}><i style={{ backgroundColor: s.couleur }} />{s.nom}</span>)}</div>
    <svg viewBox="0 0 960 380" role="img" aria-label={`${slide.titre}, ${slide.unite ?? ""}. Les valeurs absentes interrompent la courbe.`}>
      {[0, 1, 2, 3, 4].map(i => {
        const valeur = borneBasse + (borneHaute - borneBasse) * i / 4;
        return <g key={i}><line x1="70" x2="880" y1={y(valeur)} y2={y(valeur)} stroke="#dce1e6" /><text x="58" y={y(valeur) + 4} textAnchor="end">{valeur.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</text></g>;
      })}
      <text x="70" y="23">{slide.unite}</text>
      {seuils.filter(s => Number.isFinite(s.valeur)).map((s, i) => <line key={i} x1="70" x2="880" y1={y(s.valeur)} y2={y(s.valeur)} stroke="#737b87" strokeDasharray="5 5" />)}
      {series.map((serie, indice) => {
        let trace = "", precedent = false;
        serie.valeurs.forEach((v, i) => { if (!connu(v)) { precedent = false; return; } trace += `${precedent ? "L" : "M"}${x(i)},${y(v)} `; precedent = true; });
        return <g key={indice}><path d={trace} fill="none" stroke={COULEURS[indice % COULEURS.length]} strokeWidth="3" />{serie.valeurs.length <= 60 && serie.valeurs.map((v, i) => connu(v) && <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={COULEURS[indice % COULEURS.length]} />)}</g>;
      })}
      {etiquettes.map((label, i) => (i % pas === 0 || i === etiquettes.length - 1) && <text key={i} x={x(i)} y="325" textAnchor="middle">{label.split("\n").map((ligne, j) => <tspan key={j} x={x(i)} dy={j ? 16 : 0}>{ligne}</tspan>)}</text>)}
    </svg>
    <span className="presentation-chart-gap">Les valeurs inconnues restent absentes du tracé.</span>
  </div>;
}

function Indicateurs({ slide }: { slide: Diapositive }) {
  const comparaison = slide.indicateurs?.some(i => i.b !== undefined);
  return <table className="presentation-metrics"><thead><tr><th>Indicateur</th><th>{comparaison ? "Situation A" : "Valeur"}</th>{comparaison && <><th>Situation B</th><th>Écart B − A</th></>}</tr></thead><tbody>{slide.indicateurs?.map((i, index) => <tr key={index}><th scope="row">{i.libelle}</th><td>{i.a}</td>{comparaison && <><td>{i.b ?? "Inconnu"}</td><td>{i.delta ?? "Non calculable"}</td></>}</tr>)}</tbody></table>;
}

function Contenu({ slide }: { slide: Diapositive }) {
  switch (slide.type) {
    case "tableau": {
      const total = slide.largeurs?.reduce((a, b) => a + b, 0) ?? 0;
      return <table className="presentation-data-table">{total > 0 && <colgroup>{slide.largeurs?.map((w, i) => <col key={i} style={{ width: `${w / total * 100}%` }} />)}</colgroup>}<thead><tr>{slide.colonnes?.map((titre, i) => <th key={i} scope="col">{titre}</th>)}</tr></thead><tbody>{slide.lignes?.map((ligne, i) => <tr key={i}>{ligne.map((valeur, j) => <td key={j}>{valeur}</td>)}</tr>)}</tbody></table>;
    }
    case "indicateurs": return <Indicateurs slide={slide} />;
    case "graphique": return <Graphique slide={slide} />;
    case "images": return <div className={`presentation-images${slide.images?.length === 2 ? " is-pair" : ""}`}>{slide.images?.map((image, i) => <figure key={i}><img src={image.donnees} alt={image.legende} /><figcaption>{image.legende}</figcaption></figure>)}</div>;
    default: return <div className="presentation-prose">{slide.textes?.map((texte, i) => <p key={i}>{texte}</p>)}</div>;
  }
}

export default function ApercuPresentation({ presentation }: { presentation: Presentation }) {
  const [position, setPosition] = useState({ document: presentation, index: 0 });
  const [erreurPleinEcran, setErreurPleinEcran] = useState("");
  const lecteur = useRef<HTMLDivElement>(null);
  const index = Math.min(position.document === presentation ? position.index : 0, Math.max(0, presentation.slides.length - 1));
  const slide = presentation.slides[index];
  const aller = (n: number) => setPosition({ document: presentation, index: Math.max(0, Math.min(n, presentation.slides.length - 1)) });
  function clavier(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLElement && event.target.closest("input,select,textarea,button,a,[contenteditable=true]")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); aller(index + (event.key === "ArrowRight" ? 1 : -1)); }
  }
  async function pleinEcran() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await lecteur.current?.requestFullscreen(); setErreurPleinEcran(""); }
    catch { setErreurPleinEcran("Le plein écran n’est pas disponible dans ce navigateur."); }
  }
  if (!slide) return <p className="presentation-no-data">Aucune diapositive à afficher.</p>;
  return <div className="presentation-reader" ref={lecteur} onKeyDown={clavier} tabIndex={0} aria-label="Lecteur de présentation. Utilisez les flèches gauche et droite pour naviguer.">
    <div className="presentation-navigation"><button type="button" onClick={() => aller(index - 1)} disabled={index === 0} aria-label="Diapositive précédente">←</button><span aria-live="polite">{index + 1} / {presentation.slides.length}</span><button type="button" onClick={() => aller(index + 1)} disabled={index === presentation.slides.length - 1} aria-label="Diapositive suivante">→</button><span className="presentation-current-title">{slide.titre}</span><button type="button" onClick={pleinEcran} className="presentation-fullscreen">Plein écran</button></div>
    {erreurPleinEcran && <p className="presentation-fullscreen-error" role="status">{erreurPleinEcran}</p>}
    <div className="presentation-stage"><article className={`presentation-slide presentation-slide-${slide.type}`} aria-label={`Diapositive ${index + 1} : ${slide.titre}`}>
      {slide.type === "couverture" && <img className="presentation-cover-territoire" src={CONTOUR_PRESENTATION} alt="Contour géographique de la Corse" />}
      <header><div className="presentation-brand"><span className="presentation-kicker">{slide.type === "couverture" ? "Corse / Réseau HTB" : rubriquePresentation(slide.section)}</span><img src={LOGO_PRESENTATION} alt="EDF" /></div><h3>{slide.titre}</h3>{slide.sous_titre && <p>{slide.sous_titre}</p>}</header>
      <div className="presentation-slide-content"><Contenu slide={slide} />{!["couverture", "texte"].includes(slide.type) && slide.textes?.length ? <div className="presentation-exhibit-note">{slide.textes.map((texte, i) => <p key={i}>{texte}</p>)}</div> : null}</div>
      <footer><span>{slide.source}</span>{slide.type !== "couverture" && <span>{index + 1}</span>}</footer>
    </article></div>
    {slide.notes.length > 0 && <details className="presentation-speaker-notes"><summary>Notes de présentation</summary>{slide.notes.map((note, i) => <p key={i}>{note}</p>)}</details>}
  </div>;
}
