import type PptxGenJS from "pptxgenjs";
import type { Diapositive, Presentation } from "./presentation-types";
import { etiquettesPresentation } from "./presentation-types.ts";
import { LOGO_PRESENTATION, CONTOUR_PRESENTATION, rubriquePresentation } from "./presentation-identite.ts";

const ENCRE = "21384E", NAVY = "001A70", SECONDAIRE = "647284", BORD = "D5DCE3";
const COULEURS = [NAVY, "B05A21", "37766D", "737B87"];
const LARGEUR = 13.333333, MARGE = .64, CONTENU = LARGEUR - 2 * MARGE;

function imageContenue(data: string, x: number, y: number, largeur: number, hauteur: number) {
  if (!data.startsWith("data:image/png;base64,")) throw new Error("Une figure de présentation doit être une image PNG intégrée.");
  const entete = atob(data.slice(data.indexOf(",") + 1, data.indexOf(",") + 45));
  const lire = (debut: number) => Array.from(entete.slice(debut, debut + 4)).reduce((n, c) => n * 256 + c.charCodeAt(0), 0);
  const w = lire(16), h = lire(20);
  if (!w || !h) throw new Error("Dimensions de figure invalides.");
  const rapport = Math.min(largeur / w, hauteur / h);
  return { x: x + (largeur - w * rapport) / 2, y: y + (hauteur - h * rapport) / 2, w: w * rapport, h: h * rapport };
}

function contenuTexte(slide: PptxGenJS.Slide, textes: string[], y: number, taille = 20) {
  if (!textes.length) return;
  slide.addText(textes.join("\n\n"), { x: MARGE, y, w: y > 4 ? 8.25 : CONTENU, h: Math.max(.5, 6.35 - y), fontFace: "Arial", fontSize: taille, color: ENCRE, margin: 0, breakLine: false, valign: "top", paraSpaceAfter: 12, fit: "none", objectName: "Contenu" });
}

function tableau(slide: PptxGenJS.Slide, colonnes: string[], lignes: string[][], largeurs?: number[], taille = 16) {
  const total = largeurs?.reduce((a, b) => a + b, 0) ?? 0;
  const colW = total > 0 && largeurs?.length === colonnes.length ? largeurs.map(w => w / total * CONTENU) : Array(colonnes.length).fill(CONTENU / Math.max(1, colonnes.length));
  const numeriques = colonnes.map((_, j) => j > 0 && lignes.some(l => /^[-+−]?\d/.test(l[j] ?? "")) && lignes.every(l => /^(?:[-+−]?[\d\s.,%]+(?:\s*(?:MW|MVA|kV|h|km))?|Inconnu|Inconnue|Non calculable|—|)$/.test(l[j] ?? "")));
  const entetes: PptxGenJS.TableRow = colonnes.map((texte, j) => ({ text: texte, options: { bold: true, color: "FFFFFF", fill: { color: NAVY }, align: numeriques[j] ? "right" : "left" } }));
  const corps: PptxGenJS.TableRow[] = lignes.map((ligne, i) => ligne.map((texte, j) => ({ text: texte, options: { color: ENCRE, fill: { color: i % 2 ? "F3F5F8" : "FFFFFF" }, align: numeriques[j] ? "right" : "left" } })));
  const hauteurLigne = (ligne: string[]) => Math.max(.5, Math.max(...ligne.map((texte, j) => texte.split("\n").reduce((n, partie) => n + Math.max(1, Math.ceil(partie.length / Math.max(8, colW[j] * 72 / (taille * .48)))), 0))) * taille * 1.25 / 72 + .16);
  const rowH = [Math.max(.55, hauteurLigne(colonnes)), ...lignes.map(hauteurLigne)];
  slide.addTable([entetes, ...corps], { x: MARGE, y: 1.94, w: CONTENU, rowH, colW, fontFace: "Arial", fontSize: taille, margin: [.08, .1, .08, .1], border: { type: "solid", pt: .5, color: BORD }, valign: "top", autoPage: false, objectName: "Tableau de données" });
}

function graphique(pptx: PptxGenJS, slide: PptxGenJS.Slide, donnees: Diapositive) {
  const series = donnees.series ?? [], etiquettes = donnees.etiquettes ?? [], seuils = donnees.seuils ?? [];
  const connus = series.flatMap(s => s.valeurs.filter((v): v is number => v !== null && Number.isFinite(v)));
  if (!connus.length || !etiquettes.length) { contenuTexte(slide, ["Aucune mesure disponible sur cette période"], 3.1); return; }
  // PptxGenJS conserve null comme cellule vide dans le classeur et le cache du
  // graphique. Son type public number[] est plus étroit que ce support réel.
  // `gap` interdit à PowerPoint de relier les points à travers une mesure absente.
  // La chaîne numérique "0" contourne le `value || ""` du générateur de classeur
  // PptxGenJS 4.0.1. Le XML émis reste une cellule numérique contenant exactement 0.
  const data = series.map(s => ({ name: s.nom, labels: etiquettes, values: s.valeurs.map(v => v !== null && Number.isFinite(v) ? v === 0 ? "0" : v : null) as number[] }));
  for (const seuil of seuils.filter(s => Number.isFinite(s.valeur))) data.push({ name: `${seuil.libelle} : ${seuil.valeur} ${donnees.unite ?? ""}`, labels: etiquettes, values: etiquettes.map(() => seuil.valeur === 0 ? "0" : seuil.valeur) as number[] });
  const minimum = donnees.unite === "%" || connus.every(v => v >= 0) ? 0 : undefined;
  const maximum = donnees.unite === "%" ? Math.max(100, ...connus) : connus.every(v => v === 0) && !seuils.length ? 1 : undefined;
  const zone = { x: .085, y: .1, w: .89, h: .77 };
  slide.addChart(pptx.ChartType.line, data, { x: MARGE, y: 1.9, w: CONTENU, h: 4.48, layout: zone, catAxisLabelPos: "none", catAxisLabelFontFace: "Arial", catAxisLabelFontSize: 10.5, catAxisLabelRotate: 0, catAxisLabelColor: SECONDAIRE, catAxisLabelFrequency: String(Math.max(1, Math.ceil(etiquettes.length / 8))), catAxisLineColor: BORD, catAxisLineShow: true, catAxisMajorTickMark: "none", valAxisLabelFontFace: "Arial", valAxisLabelFontSize: 11, valAxisLabelColor: SECONDAIRE, valAxisMinVal: minimum, valAxisMaxVal: maximum, valAxisTitle: donnees.unite ?? "", valAxisTitleFontFace: "Arial", valAxisTitleFontSize: 12, showValAxisTitle: !!donnees.unite, valGridLine: { color: "E0E5EA", size: .5 }, catGridLine: { style: "none" }, showLegend: data.length > 1, legendPos: "t", legendFontFace: "Arial", legendFontSize: 11, showTitle: false, showValue: false, chartColors: [...series.map((_, i) => COULEURS[i % COULEURS.length]), ...seuils.map(() => "737B87")], lineSize: 2, lineDataSymbol: etiquettes.length <= 60 ? "circle" : "none", lineDataSymbolSize: 3, lineSmooth: false, displayBlanksAs: "gap", chartArea: { fill: { color: "FFFFFF" }, border: { color: "FFFFFF", pt: 0 } }, plotArea: { fill: { color: "FFFFFF" }, border: { color: "FFFFFF", pt: 0 } }, altText: `${donnees.titre}. Les mesures absentes interrompent la courbe.`, objectName: "Graphique éditable" });
  // Certains lecteurs ignorent tickLblSkip. Les libellés natifs ci-dessous
  // restent espacés dans chacun, sans enlever les catégories du graphique.
  const pas = Math.max(1, Math.ceil((etiquettes.length - 1) / 6));
  const indices = Array.from({ length: etiquettes.length }, (_, i) => i).filter(i => i % pas === 0 || i === etiquettes.length - 1);
  const libelles = etiquettesPresentation(etiquettes);
  for (const i of indices) {
    const centre = MARGE + CONTENU * (zone.x + zone.w * (i + .5) / etiquettes.length);
    slide.addText(libelles[i], { x: centre - .66, y: 6.02, w: 1.32, h: .54, fontFace: "Arial", fontSize: 9.5, color: SECONDAIRE, margin: 0, align: "center", valign: "top", breakLine: false, objectName: `Axe des catégories ${i + 1}` });
  }
}

export async function creerPowerPoint(presentation: Presentation): Promise<PptxGenJS> {
  const { default: Pptx } = await import("pptxgenjs");
  const pptx = new Pptx();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Réseau HTB Corse";
  pptx.subject = "Analyse du réseau HTB Corse";
  pptx.title = presentation.titre;
  pptx.company = "Réseau HTB Corse";
  pptx.theme = { headFontFace: "Arial", bodyFontFace: "Arial" };
  const logo = (x: number, y: number, w: number) => ({ image: { data: LOGO_PRESENTATION, x, y, w, h: w * 512 / 1200, altText: "EDF", objectName: "Logo EDF" } });
  pptx.defineSlideMaster({ title: "HTB_CONTENU", background: { color: "FFFFFF" }, objects: [logo(11.62, .32, 1.05), { rect: {x:.37,y:.86,w:.055,h:.57,fill:{color:"FF5E11"},line:{transparency:100}} }], slideNumber: { x: 12.22, y: 6.94, w: .4, h: .2, color: SECONDAIRE, fontFace: "Arial", fontSize: 9, align: "right", margin: 0 } });
  pptx.defineSlideMaster({ title: "HTB_COUVERTURE", background: { color: "FFFFFF" }, objects: [logo(MARGE,.68,1.9), {image:{data:CONTOUR_PRESENTATION,x:9.6,y:1.75,w:2.55,h:4.4,altText:"Contour géographique de la Corse",objectName:"Territoire Corse"}}, {rect:{x:MARGE,y:1.88,w:.85,h:.055,fill:{color:"FF5E11"},line:{transparency:100}}}, {text:{text:"Corse / Réseau HTB",options:{x:3.0,y:.9,w:7,h:.35,fontFace:"Arial",fontSize:18,color:NAVY,margin:0,objectName:"Territoire"}}}] });

  for (const donnees of presentation.slides) {
    const cover = donnees.type === "couverture";
    const slide = pptx.addSlide({ masterName: cover ? "HTB_COUVERTURE" : "HTB_CONTENU" });
    if (!cover) slide.addText(rubriquePresentation(donnees.section), {x:MARGE,y:.38,w:10,h:.25,fontFace:"Arial",fontSize:10,color:SECONDAIRE,margin:0,objectName:"Rubrique"});
    slide.addText(donnees.titre, { x: MARGE, y: cover ? 2.2 : .85, w: cover ? 8.25 : CONTENU, h: cover ? 1.45 : .58, fontFace: "Arial", fontSize: cover ? 42 : donnees.titre.length > 65 ? 26 : 32, color: NAVY, bold: true, margin: 0, valign: "top", breakLine: false, objectName: "Title" });
    if (donnees.sous_titre) slide.addText(donnees.sous_titre, { x: MARGE, y: cover ? 3.75 : 1.48, w: CONTENU, h: cover ? .78 : .36, fontFace: "Arial", fontSize: cover ? 20 : 12, color: SECONDAIRE, margin: 0, valign: "top", objectName: "Subtitle" });
    switch (donnees.type) {
      case "couverture": contenuTexte(slide, donnees.textes ?? [], 4.65, 18); break;
      case "texte": contenuTexte(slide, donnees.textes ?? [], 2.15, 20); break;
      case "tableau": tableau(slide, donnees.colonnes ?? [], donnees.lignes ?? [], donnees.largeurs); break;
      case "indicateurs": {
        const comparaison = donnees.indicateurs?.some(i => i.b !== undefined);
        const colonnes = comparaison ? ["Indicateur", "Situation A", "Situation B", "Écart B − A"] : ["Indicateur", "Valeur"];
        const lignes = donnees.indicateurs?.map(i => comparaison ? [i.libelle, i.a, i.b ?? "Inconnu", i.delta ?? "Non calculable"] : [i.libelle, i.a]) ?? [];
        tableau(slide, colonnes, lignes, comparaison ? [46, 18, 18, 18] : [65, 35], 18);
        break;
      }
      case "graphique": graphique(pptx, slide, donnees); break;
      case "images": {
        const images = donnees.images ?? [];
        const espace = .32, largeur = (CONTENU - Math.max(0, images.length - 1) * espace) / Math.max(1, images.length);
        images.forEach((image, i) => {
          const x = MARGE + i * (largeur + espace);
          slide.addImage({ data: image.donnees, ...imageContenue(image.donnees, x, 1.93, largeur, 4.1), altText: image.legende, objectName: image.legende });
          slide.addText(image.legende, { x, y: 6.1, w: largeur, h: .3, fontFace: "Arial", fontSize: 11, color: SECONDAIRE, margin: 0, align: "center", objectName: "Légende" });
        });
        break;
      }
    }
    if (!cover && donnees.type !== "texte" && donnees.textes?.length) slide.addText(donnees.textes.join(" "), { x: MARGE, y: 6.48, w: CONTENU, h: .32, fontFace: "Arial", fontSize: 10, color: SECONDAIRE, margin: 0, objectName: "Note de lecture" });
    slide.addText(donnees.source, { x: MARGE, y: 6.89, w: CONTENU - .6, h: .34, fontFace: "Arial", fontSize: 9, color: SECONDAIRE, margin: 0, valign: "bottom", objectName: "Source" });
    slide.addNotes([...donnees.notes, ...(cover ? ["Contour géographique : IGN Admin Express, data.gouv.fr, ODbL 1.0. Carte de repérage sans indicateur réseau."] : []), "", "Sources", donnees.source].join("\n"));
  }
  return pptx;
}

export async function exporterPresentation(presentation: Presentation): Promise<void> {
  const pptx = await creerPowerPoint(presentation);
  await pptx.writeFile({ fileName: presentation.fichier.endsWith(".pptx") ? presentation.fichier : `${presentation.fichier}.pptx`, compression: true });
}
