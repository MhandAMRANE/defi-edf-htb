import {test} from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {creerPowerPoint} from '../src/presentation-pptx.ts';

const base={section:'synthese',sous_titre:'Situation A, 04/01/2027 10:00',source:'Prévision de démonstration, Europe/Paris',notes:['Prototype pédagogique, à valider.']};
const presentation={modele:'reseau',titre:'Étude du réseau',fichier:'reseau.pptx',slides:[
  {...base,id:'cover',type:'couverture',titre:'Étude du réseau',textes:['Un jeu de données de démonstration']},
  {...base,id:'table',type:'tableau',titre:'Données des ouvrages',colonnes:['Ouvrage','Transit (MW)'],lignes:[['A < B & C','0'],['Ligne inconnue','Inconnu']]},
  {...base,id:'chart',type:'graphique',titre:'Profil de consommation',etiquettes:['S1','S2','S3'],series:[{nom:'Consommation',valeurs:[0,null,5]}],unite:'MW'},
]};

test('le PowerPoint conserve les slides, les données éditables et les notes',async()=>{
  const pptx=await creerPowerPoint(presentation);
  const zip=await JSZip.loadAsync(await pptx.write({outputType:'nodebuffer'}));
  const slides=Object.keys(zip.files).filter(p=>/^ppt\/slides\/slide\d+\.xml$/.test(p));
  assert.equal(slides.length,3);
  const tableau=await zip.file('ppt/slides/slide2.xml').async('string');
  assert.match(tableau,/<a:tbl>/);
  assert.match(tableau,/A &lt; B &amp; C/);
  assert.match(tableau,/Inconnu/);
  const notes=await zip.file('ppt/notesSlides/notesSlide2.xml').async('string');
  assert.match(notes,/Prototype pédagogique/);
  assert.match(notes,/Europe\/Paris/);
  assert.ok(Object.keys(zip.files).some(p=>/^ppt\/charts\/chart\d+\.xml$/.test(p)));
  assert.ok(Object.keys(zip.files).some(p=>/^ppt\/embeddings\/.*\.xlsx$/.test(p)));
});

test('les mesures absentes restent des trous et zéro reste une mesure',async()=>{
  const pptx=await creerPowerPoint(presentation);
  const zip=await JSZip.loadAsync(await pptx.write({outputType:'nodebuffer'}));
  const chemin=Object.keys(zip.files).find(p=>/^ppt\/charts\/chart\d+\.xml$/.test(p));
  const graphique=await zip.file(chemin).async('string');
  assert.match(graphique,/<c:dispBlanksAs val="gap"\s*\/>/);
  const valeurs=graphique.match(/<c:val>([\s\S]*?)<\/c:val>/)?.[1];
  assert.ok(valeurs);
  assert.match(valeurs,/<c:pt idx="0"><c:v>0<\/c:v><\/c:pt>/);
  assert.match(valeurs,/<c:pt idx="1"><c:v><\/c:v><\/c:pt>/);
  assert.match(valeurs,/<c:pt idx="2"><c:v>5<\/c:v><\/c:pt>/);
  const cheminClasseur=Object.keys(zip.files).find(p=>/^ppt\/embeddings\/.*\.xlsx$/.test(p));
  const classeur=await JSZip.loadAsync(await zip.file(cheminClasseur).async('nodebuffer'));
  const feuille=await classeur.file('xl/worksheets/sheet1.xml').async('string');
  assert.match(feuille,/<c r="B2"[^>]*><v>0<\/v><\/c>/);
  assert.match(feuille,/<c r="B3"[^>]*><v><\/v><\/c>/);
  assert.match(feuille,/<c r="B4"[^>]*><v>5<\/v><\/c>/);
});


test('la marque est intégrée aux gabarits et accompagne chaque diapositive', async () => {
  const pptx = await creerPowerPoint(presentation);
  const zip = await JSZip.loadAsync(await pptx.write({outputType:'nodebuffer'}));
  const layouts = Object.keys(zip.files).filter(p => /^ppt\/slideLayouts\/slideLayout[23]\.xml$/.test(p));
  assert.equal(layouts.length, 2);
  for (const chemin of layouts) assert.match(await zip.file(chemin).async('string'), /Logo EDF/);
  assert.ok(Object.keys(zip.files).some(p => /^ppt\/media\/.*\.png$/.test(p)));
});


test('la perte supplémentaire reste distincte de la configuration N−k dans le PowerPoint', async () => {
  const pptx = await creerPowerPoint({...presentation, slides:[{...base, section:'alertes', id:'perte', type:'texte', titre:'Exposition à une perte supplémentaire', textes:['Configuration N−2 : deux lignes indisponibles.']}]});
  const zip = await JSZip.loadAsync(await pptx.write({outputType:'nodebuffer'}));
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.doesNotMatch(slide, /Analyse N[−-]1/);
  assert.match(slide, /Configuration N−2/);
});
