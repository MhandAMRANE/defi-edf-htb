import { icon } from './icons.js';
import { mountMap } from './mapview.js';
import { smallSchema } from './map.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const navigation = [
  ['reseau', 'Réseau', 'map'],
  ['comparaison', 'Comparer', 'compare'],
  ['planning', 'Travaux', 'calendar'],
  ['rapports', 'Rapports', 'file'],
  ['parametres', 'Réglages', 'settings'],
];
const state = {
  page: new URLSearchParams(location.search).get('page') || 'reseau',
  hour: 10,
  loss: false,
  selected: null,
  selectedLine: null,
  detailTab: 'situation',
  period: 'prevision',
  layers: false,
  aHour: 10,
  bHour: 19,
  week: 0,
  filter: 'all',
  comparisonOnly: true,
  reportMode: 'base',
};
let maps = [];
let playback = null;
let toastTimer;
let reportChoice = 'pdf';
const works = [
  { id: 'C-027', line: 'Poste01–Poste02', circuit: 'Circuit A · 90 kV', start: '04 janv. · 08:00', end: '04 janv. · 18:00', status: 'Consigné', color: 'warning', impact: '4 postes exposés N-1' },
  { id: 'C-028', line: 'Poste01–Poste02', circuit: 'Circuit B · 90 kV', start: '04 janv. · 12:00', end: '04 janv. · 16:00', status: 'À coordonner', color: 'danger', impact: '4 postes isolés', draft: true },
  { id: 'C-029', line: 'Poste02–Poste03', circuit: 'Contrôle de la liaison', start: '05 janv. · 09:00', end: '05 janv. · 17:00', status: 'Prévu', color: 'neutral', impact: 'À analyser' },
  { id: 'C-030', line: 'Poste03 · DJTR03', circuit: 'Disjoncteur de transformateur', start: '07 janv. · 08:00', end: '07 janv. · 12:00', status: 'Prévu', color: 'neutral', impact: '1 desserte locale' },
  { id: 'C-031', line: 'Poste03–Poste05', circuit: 'Vérification de la liaison', start: '09 janv. · 08:00', end: '09 janv. · 16:00', status: 'Prévu', color: 'neutral', impact: '1 poste isolé' },
];
const escapeText = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function mode(hour = state.hour) {
  if (state.loss) return 'lost';
  if (state.period === 'historique') return hour >= 8 && hour < 12 ? 'historical' : 'restored';
  return hour >= 18 ? 'restored' : 'base';
}
function showToast(message) {
  clearTimeout(toastTimer);
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.classList.add('show');
  toastTimer = setTimeout(() => element.classList.remove('show'), 3200);
}
function openDialog(title, body, actions = '', className = '') {
  modal.className = className;
  modal.innerHTML = `
    <div class="dialog-header"><h2>${title}</h2><button class="icon-btn" data-action="close-modal" aria-label="Fermer">${icon('close')}</button></div>
    <div class="dialog-content">${body}</div>
    ${actions ? `<div class="dialog-footer">${actions}</div>` : ''}`;
  modal.showModal();
}
function destroyMaps() {
  const previousMaps = maps;
  maps = [];
  previousMaps.forEach(map => map.destroy());
}
function stopPlayback() {
  clearInterval(playback);
  playback = null;
}
function goTo(page) {
  state.page = page;
  state.selected = null;
  state.selectedLine = null;
  state.layers = false;
  stopPlayback();
  history.pushState({}, '', `?page=${page}`);
  render();
}
function shell(content) {
  return `
    <header class="topbar">
      <a class="identity" href="?page=reseau" data-page="reseau" aria-label="EDF Corse, accueil">
        <img src="assets/edf.svg" alt="EDF">
        <span class="identity-copy"><strong>Réseau HTB</strong><span class="region">Corse</span></span>
      </a>
      <span class="top-center">Systèmes énergétiques insulaires</span>
      <div class="top-actions"><span class="small-text">Maquette · données fictives</span><button class="icon-btn" data-action="about" aria-label="Références de la maquette">${icon('info')}</button><button class="btn btn-primary btn-small" data-page="rapports">${icon('download')} Exporter</button></div>
    </header>
    <div class="shell">
      <nav class="rail" aria-label="Navigation principale">
        ${navigation.map(([id, label, name]) => `<a href="?page=${id}" data-page="${id}" class="nav-link ${state.page === id ? 'active' : ''}" ${state.page === id ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span></a>`).join('')}
        <div class="rail-bottom"><button class="icon-btn" data-action="about" aria-label="À propos de la maquette">${icon('info')}</button></div>
      </nav>
      <main class="workspace" id="content">${content}</main>
    </div>`;
}
function render() {
  destroyMaps();
  const content = state.page === 'reseau' ? networkPage() : state.page === 'comparaison' ? comparisonPage() : state.page === 'planning' ? planningPage() : state.page === 'rapports' ? reportsPage() : settingsPage();
  app.innerHTML = shell(content);
  if (state.page === 'reseau') {
    maps.push(mountMap(document.querySelector('#network-map'), {
      mode: mode(),
      selected: state.selected || state.selectedLine,
      onPoste: selectPost,
      onLine: selectLine,
    }));
  }
  if (state.page === 'comparaison') {
    for (const [id, hour] of [['A', state.aHour], ['B', state.bHour]]) {
      maps.push(mountMap(document.querySelector(`#map-${id}`), {
        mode: hour < 18 ? 'base' : 'restored',
        selected: state.selected,
        onPoste: selectCompare,
        onLine: selectCompare,
      }));
    }
    let syncing = false;
    maps.forEach((instance, index) => {
      instance.map.on('moveend', () => {
        if (syncing || maps.length !== 2 || !maps.includes(instance)) return;
        syncing = true;
        maps[1 - index].map.setView(instance.map.getCenter(), instance.map.getZoom(), {animate: false});
        syncing = false;
      });
    });
  }
  if (state.page === 'rapports') {
    const reportMap = mountMap(document.querySelector('#paper-map'), {mode: state.reportMode});
    reportMap.map.dragging.disable();
    reportMap.map.scrollWheelZoom.disable();
    maps.push(reportMap);
  }
  if (state.page === 'parametres') restoreSettings();
}
function networkPage() {
  return `<div class="network-workspace">
    <aside class="dossier" aria-label="Situation et détail du réseau">${state.selected || state.selectedLine ? assetDossier() : situationDossier()}</aside>
    <section class="map-wrap" aria-label="Carte interactive de la Corse">
      <div id="network-map" class="map-root"></div>
      <div class="map-overline">
        <form class="map-search" id="search-form">${icon('search')}<input id="asset-search" list="asset-list" aria-label="Rechercher un ouvrage" placeholder="Rechercher un poste, une ligne…"><datalist id="asset-list">${[1,2,3,4,5].map(i=>`<option value="Poste0${i}"></option>`).join('')}<option value="Circuit A"></option><option value="Circuit B"></option></datalist></form>
        <div class="map-tag"><div class="eyebrow">Corse · réseau 90 kV</div><p>5 postes / 6 lignes du jeu fictif</p></div>
      </div>
      <div class="map-tools"><button class="icon-btn" data-action="layers" aria-label="Couches d’affichage" aria-expanded="${state.layers}">${icon('layers')}</button><button class="icon-btn" data-action="zoom-in" aria-label="Zoom avant">${icon('plus')}</button><button class="icon-btn" data-action="zoom-out" aria-label="Zoom arrière">${icon('minus')}</button><button class="icon-btn" data-action="recenter" aria-label="Recentrer la Corse">${icon('target')}</button></div>
      ${state.layers ? `<div class="layers-popover"><h3>Couches d’affichage</h3><label class="check"><input type="checkbox" data-layer="terrain" checked>Fond topographique</label><label class="check"><input type="checkbox" data-layer="lines" checked>Lignes et postes HTB</label><label class="check"><input type="checkbox" data-layer="labels">Identifiant de l’ouvrage sélectionné</label><p>Les détails des ouvrages s’affichent à la sélection.</p></div>` : ''}
      <div class="map-bottom">
        <div class="legend-strip"><span class="legend-item"><i class="legend-line"></i>En service</span><span class="legend-item"><i class="legend-line orange"></i>Consignée</span><span class="legend-item"><i class="legend-ring"></i>Exposé N-1</span>${state.loss?'<span class="legend-item"><i class="legend-line red"></i>Perte simulée</span>':''}</div>
        ${timeline()}
      </div>
    </section>
  </div>`;
}
function situationDossier() {
  const currentMode = mode();
  const lost = currentMode === 'lost';
  const restored = currentMode === 'restored';
  const historical = currentMode === 'historical';
  return `
    <div class="dossier-top">
      <h1>Situation du réseau</h1><p class="context-label">Disponibilités et conséquences N-1</p>
      <div class="period-toggle"><button data-period="historique" class="${state.period==='historique'?'active':''}">Historique</button><button data-period="prevision" class="${state.period==='prevision'?'active':''}">Prévisionnel</button></div>
      <div class="date-display"><input type="datetime-local" id="network-date" aria-label="Date et heure du réseau" value="${state.period==='historique'?'2025':'2027'}-01-04T${String(state.hour).padStart(2,'0')}:00"><button class="icon-btn" data-action="next-hour" aria-label="Une heure après">${icon('right')}</button></div>
    </div>
    <section class="situation-impact ${lost || historical?'lost':''}">
      <span class="tag ${lost || historical?'tag-danger':restored?'tag-success':'tag-warning'}">${historical?'Incident historique':lost?'Isolement simulé':restored?'Réseau disponible':'Vigilance N-1'}</span>
      <div class="impact-count"><strong>${restored?'0':historical?'1':'4'}</strong><span>${historical?'poste isolé par une panne de ligne':lost?'postes isolés de la source fictive':restored?'nouveau risque lié aux travaux de A':'postes exposés à une perte supplémentaire'}</span></div>
      <p class="explanation">${historical?'La liaison <b>Poste03–Poste05</b> est en panne de 08 h à 12 h dans le jeu historique.':lost?'La perte simulée de <b>B</b> se cumule aux travaux de <b>A</b>. Le chemin vers la source est interrompu.':restored?'Le circuit <b>A est rétabli</b> depuis 18 h. Le chemin alternatif est à nouveau disponible.':'Le circuit <b>A est consigné</b>. Une perte de <b>B</b> isolerait les quatre postes aval.'}</p>
    </section>
    <section class="dossier-section">
      <div class="section-title"><h2>${historical?'Incident en cours':'Consignations en cours'}</h2><span>${restored?'0':lost?'2':'1'}</span></div>
      ${historical?'<div class="work-summary"><button data-select-line="Poste03-Poste05"><span class="work-title">Poste03–Poste05<br>Panne de liaison</span>›</button><p class="meta">04 janv. 2025 · 08:00 → 12:00</p></div>':restored?'<p class="hypothesis">Aucune consignation à cette heure.</p>':`<div class="work-summary"><button data-select-line="Poste01-Poste02_A"><span class="work-title">Poste01–Poste02<br>Circuit A</span>${icon('right')}</button><p class="meta">04 janv. · 08:00 → 18:00</p><div class="work-mini-bar"></div></div>${lost?'<p class="hypothesis" style="color:var(--red)">Circuit B · perte ajoutée à la simulation</p>':''}`}
    </section>
    <section class="dossier-section assets">
      <div class="section-title"><h2>${lost || historical?'Postes isolés':'Postes à examiner'}</h2><span>${restored?'—':historical?'1 poste':'4 postes'}</span></div>
      ${(historical?['Poste05']:['Poste02','Poste03','Poste04','Poste05']).map(p=>`<button class="asset-row" data-select-poste="${p}"><div><span>${p}</span><small>${p==='Poste03'?'Secours partiel':p==='Poste05'?'Aucune reprise locale':'Reprise théorique possible'}</small></div>${icon('right')}</button>`).join('')}
    </section>
    <div class="dossier-footer"><button class="btn ${state.loss?'':'btn-primary'}" data-action="loss">${state.loss?icon('close'):icon('plus')}${state.loss?'Retirer la perte simulée':'Simuler la perte de B'}</button><p>Analyse topologique · données fictives</p></div>`;
}
function assetDossier() {
  const line = state.selectedLine;
  const name = state.selected;
  const info = {Poste01:[18,15],Poste02:[28,30],Poste03:[20,15],Poste04:[14,16],Poste05:[10,0]}[name] || [20,15];
  const deficit = Math.max(0, info[0]-info[1]);
  const title = line ? line.endsWith('_B')?'Circuit B':line.endsWith('_A')?'Circuit A':'Ligne HTB' : name;
  return `
    <div class="detail-head"><button class="back-link" data-action="clear-selection">${icon('left')} Situation du réseau</button><div class="asset-title"><h1>${title}</h1><span class="tag ${mode()==='lost'?'tag-danger':'tag-warning'}">${mode()==='lost'?'Isolé':mode()==='restored'?'Disponible':line?.endsWith('_A')?'Consigné':'Exposé N-1'}</span></div><p class="asset-subtitle">${line?line.replaceAll('Poste','P').replace('-', ' – '):'Poste fictif · 90 kV'}</p></div>
    <div class="detail-tabs"><button data-detail-tab="situation" class="${state.detailTab==='situation'?'active':''}">Situation</button><button data-detail-tab="schema" class="${state.detailTab==='schema'?'active':''}">Schéma</button><button data-detail-tab="historique" class="${state.detailTab==='historique'?'active':''}">Historique</button></div>
    <div class="detail-body">
      ${state.detailTab==='schema'?`<h3>Architecture interne</h3><div class="schema-stage">${smallSchema()}</div><p class="hypothesis">Schéma hypothétique de Poste03. Deux jeux de barres, un transformateur et son disjoncteur.</p><button class="btn" data-action="expand-schema" style="width:100%">Agrandir le schéma ${icon('arrow')}</button>`:state.detailTab==='historique'?`<h3>Événements de démonstration</h3><div class="ledger-row"><span>04 janv. · 08 h</span><strong>Début des travaux</strong></div><div class="ledger-row"><span>04 janv. · 18 h</span><strong>Retour en service</strong></div><p class="paragraph">Les états sont représentés avec une fin de consignation exclusive.</p>`:line?`<h3>Consignation de référence</h3><div class="ledger-row"><span>Début</span><strong>04 janv. · 08:00</strong></div><div class="ledger-row"><span>Fin</span><strong>04 janv. · 18:00</strong></div><div class="section-rule"><h3>Contrainte de coordination</h3><p class="paragraph">Examiner la disponibilité du circuit B avant de retenir un créneau commun. Les deux circuits ouverts isoleraient Poste02 à Poste05.</p></div><button class="btn-link" data-page="planning">Consulter le planning ${icon('arrow')}</button>`:`<h3>Consommation et reprise</h3><div class="charge-values"><div><span>Charge prévue</span><strong>${info[0]}<small>MW</small></strong></div><div><span>Reprise hiver</span><strong>${info[1]}<small>MW</small></strong></div></div><div class="capacity-graph"><span style="width:${Math.min(100,info[1]/info[0]*100)}%"></span></div><div class="capacity-caption"><span>Reprise théorique</span><span>${deficit} MW de déficit</span></div><p class="paragraph">${deficit?`La reprise couvre ${Math.min(info[0],info[1])} MW de la charge prévue. ${deficit} MW restent à couvrir par un moyen complémentaire.`:'La capacité de reprise couvre la charge prévue dans le bilan théorique.'}</p><div class="section-rule"><h3>Chemin restant</h3><p class="paragraph">${mode()==='lost'?'Aucun chemin vers Poste01.':'Poste01 → circuit B → Poste02 → '+name}</p></div>${name==='Poste03'?`<button class="btn-link" data-action="rescue">Examiner les alternatives ${icon('arrow')}</button>`:''}`}
    </div>
    <div class="dossier-footer"><button class="btn btn-primary" data-action="new-work">${icon('plus')}Consigner un ouvrage</button><p>Schéma et capacités de démonstration</p></div>`;
}
function timeline() {
  return `<section class="time-console" aria-label="Navigation temporelle"><div class="time-console-header"><strong>Lundi 4 janvier ${state.period==='historique'?'2025':'2027'}</strong><div class="time-controls"><button data-action="previous-hour" aria-label="Une heure avant">${icon('left')}</button><span>${String(state.hour).padStart(2,'0')}:00</span><button data-action="next-hour" aria-label="Une heure après">${icon('right')}</button><button data-action="play" aria-label="${playback?'Mettre en pause':'Lire la journée'}">${icon(playback?'clock':'play')}</button></div></div><div class="time-track"><div class="time-ticks">${['00 h','04 h','08 h','12 h','16 h','20 h','24 h'].map(h=>`<span>${h}</span>`).join('')}</div><div class="time-baseline"><span class="period" style="width:${state.period==='historique'?16.67:41.67}%"></span></div><input type="range" min="0" max="23" step="1" value="${state.hour}" aria-label="Heure du 4 janvier"><p class="time-key">${state.period==='historique'?'Poste03–Poste05 en panne de 08 h à 12 h':'Circuit A consigné de 08 h à 18 h'}</p></div><div class="time-footer"><span>Historique 2025 / prévisionnel 2027</span><span>Heure de Paris · fin exclusive</span></div></section>`;
}
function comparisonPage() {
  const changed = (state.aHour<18)!==(state.bHour<18);
  return `<div class="compare-page"><div class="compare-top"><h1>Comparer deux situations</h1><div class="row"><label class="check"><input type="checkbox" id="compare-only" ${state.comparisonOnly?'checked':''}>Écarts uniquement</label><button class="btn btn-small" data-action="swap">${icon('swap')}Inverser A / B</button></div></div><div class="compare-grid">${[['A',state.aHour],['B',state.bHour]].map(([letter,hour])=>`<section class="compare-box"><header><div class="compare-letter"><b>${letter}</b><span>${hour<18?'Pendant les travaux':'Après rétablissement'}</span></div><input class="compare-date" data-compare-side="${letter}" type="datetime-local" aria-label="Date de la situation ${letter}" value="2027-01-04T${String(hour).padStart(2,'0')}:00"></header><div class="compare-map ${state.comparisonOnly?'emphasize-difference':''}"><div id="map-${letter}" class="map-root"></div><span class="comparison-hint">${hour<18?'Le circuit B reste le seul chemin vers la source':'Le circuit A est à nouveau disponible'}</span></div><footer><span class="tag ${hour<18?'tag-warning':'tag-success'}">${hour<18?'Vigilance N-1':'Disponible'}</span><span><b>${hour<18?1:0}</b>consigné</span><span><b>${hour<18?4:0}</b>postes exposés</span><span>0 isolé</span></footer></section>`).join('')}</div><section class="panel compare-ledger"><div class="panel-head"><h2>Ce qui change</h2><small>${changed?'1 ligne et 4 postes':'Aucun écart sur les états'}</small></div><div class="table-wrap"><table><thead><tr><th>Ouvrage</th><th>Situation A</th><th>Situation B</th><th>Conséquence</th></tr></thead><tbody>${changed?`<tr><td><span class="maintext">Poste01–Poste02 · A</span></td><td><span class="tag ${state.aHour<18?'tag-warning':'tag-success'}">${state.aHour<18?'Consigné':'En service'}</span></td><td><span class="tag ${state.bHour<18?'tag-warning':'tag-success'}">${state.bHour<18?'Consigné':'En service'}</span></td><td>Modification du chemin alternatif</td></tr><tr><td><span class="maintext">Poste02 à Poste05</span></td><td>${state.aHour<18?'Exposés à la perte de B':'Chemin alternatif disponible'}</td><td>${state.bHour<18?'Exposés à la perte de B':'Chemin alternatif disponible'}</td><td>4 postes concernés</td></tr>`:'<tr><td colspan="4" class="muted">Le réseau présente le même état aux deux heures sélectionnées.</td></tr>'}</tbody></table></div></section></div>`;
}
function planningPage() {
  const dates = state.week===0?'4 — 10 janvier 2027':state.week===1?'11 — 17 janvier 2027':'28 décembre — 3 janvier';
  const filteredWorks = works.map((work,index)=>({...work,index})).filter(work=>state.filter==='all'||(state.filter==='conflicts'?work.index===1:work.index>1));
  return `<div class="standard-page"><div class="page-title-row"><div><h1>Programme des travaux</h1><p>Consignations, coordination des créneaux et conséquences sur le réseau.</p></div><div class="row"><button class="btn" data-action="import">${icon('download')}Importer</button><button class="btn btn-primary" data-action="new-work">${icon('plus')}Planifier une intervention</button></div></div><div class="toolbar"><div class="inline-controls"><button class="icon-btn" data-action="week-prev" aria-label="Semaine précédente">${icon('left')}</button><span class="date-label">${dates}</span><button class="icon-btn" data-action="week-next" aria-label="Semaine suivante">${icon('right')}</button></div><div class="inline-controls"><select id="work-filter" aria-label="Filtrer les travaux"><option value="all" ${state.filter==='all'?'selected':''}>Toutes les interventions</option><option value="conflicts" ${state.filter==='conflicts'?'selected':''}>À coordonner</option><option value="planned" ${state.filter==='planned'?'selected':''}>Travaux prévus</option></select><button class="btn btn-small" data-action="week-current">Semaine de référence</button></div></div><section class="panel"><div class="panel-head"><h2>${state.week===0?'5 interventions · semaine 1':'Interventions de la semaine'}</h2><small>Planning fictif de démonstration</small></div>${state.week===0?`<div class="table-wrap"><table><thead><tr><th>Référence</th><th>Ouvrage</th><th>Début</th><th>Fin</th><th>État</th><th>Impact</th><th></th></tr></thead><tbody>${filteredWorks.map(work=>`<tr data-work="${work.index}" class="${work.draft?'warning-row':''}"><td class="table-number">${work.id}</td><td><span class="maintext">${work.line}</span><span class="subtext">${work.circuit}</span></td><td class="table-number">${work.start}</td><td class="table-number">${work.end}</td><td><span class="tag tag-${work.color}">${work.status}</span></td><td>${work.impact}</td><td class="table-actions">${icon('right')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-calendar">Aucune intervention dans le jeu fictif pour cette semaine.<br>Revenir à la semaine du 4 janvier pour examiner les scénarios préparés.</div>'}</section>${state.week===0?`<section class="alert-summary">${icon('info')}<div><h3>Un chevauchement à examiner</h3><p>Le circuit B est proposé de 12 h à 16 h pendant les travaux de A.<br>Les quatre postes aval seraient alors isolés de la source fictive.</p></div><button class="btn-link" data-work="1">Examiner ${icon('arrow')}</button></section><div class="planner-bottom"><section class="panel"><div class="panel-head"><h2>Répartition sur la semaine</h2><small>4 — 10 janvier</small></div><div class="compact-gantt"><div class="gantt-labels"><span></span>${['Lun. 04','Mar. 05','Mer. 06','Jeu. 07','Ven. 08','Sam. 09','Dim. 10'].map(d=>`<span>${d}</span>`).join('')}</div>${[['Circuit A',1,'orange'],['Circuit B',1,'red'],['DJTR03',4,''],['Poste03–05',6,'']].map(([label,day,color])=>`<div class="gantt-row2"><span>${label}</span><div class="gantt-grid"><span class="gantt-pill ${color}" style="grid-column:${day}"></span></div></div>`).join('')}</div></section><section class="panel"><div class="panel-head"><h2>Préparation du scénario</h2></div><div class="ledger"><div class="ledger-row"><span>Plage couverte</span><strong>Janvier — décembre 2027</strong></div><div class="ledger-row"><span>Horaires</span><strong>Europe / Paris</strong></div><div class="ledger-row"><span>Dernier contrôle</span><strong>5 ouvrages reconnus</strong></div><div class="ledger-row"><span>Proposition C-028</span><strong style="color:var(--amber)">À analyser</strong></div></div></section></div>`:''}<p class="mini-footer">Les propositions d’intervention servent à illustrer la coordination dans la maquette.</p></div>`;
}
function reportsPage() {
  const loss = state.reportMode==='lost';
  return `<div class="report-workspace"><section class="report-canvas"><div class="report-toolbar"><strong>Rapport de situation</strong><div class="row"><span>A4 · portrait</span><span>Page 1 / 4</span></div></div><div class="paper-wrap"><article class="paper" id="report-paper"><div class="paper-brand"><img src="assets/edf.svg" alt="EDF"><span>Systèmes énergétiques insulaires<br>Corse</span></div><div class="paper-rule"></div><h1>Situation du réseau<br>HTB Corse</h1><p class="paper-meta">Lundi 4 janvier 2027 · 10:00<br>${loss?'Simulation de la perte du circuit B':'Situation prévisionnelle de référence'}</p><div class="paper-stats"><div><b>${loss?2:1}</b>circuit${loss?'s indisponibles':' consigné'}</div><div><b>${loss?4:4}</b>postes ${loss?'isolés':'exposés N-1'}</div><div><b>${loss?'15 MW':0}</b>${loss?'déficit de reprise':'poste isolé'}</div></div><div class="paper-map" id="paper-map"></div><section id="report-constraints"><h2>Point de vigilance</h2><p class="body-text">${loss?'Les circuits A et B sont indisponibles. Poste02 à Poste05 n’ont plus de chemin vers la source fictive. Le déficit total de reprise atteint 15 MW.':'Le circuit A est consigné de 08 h à 18 h. Le circuit B maintient le chemin vers les quatre postes aval. Une perte supplémentaire de B isolerait ces postes.'}</p></section><section id="report-annexes"><h2>Annexes au dossier</h2><p class="body-text">État des ouvrages, contraintes actives, sous-schémas des postes et bilans de secours.</p></section><div class="paper-footer"><span>Prototype pédagogique · données fictives</span><span>1 / 4</span></div></article></div></section><aside class="report-options"><h1>Composer le dossier</h1><label class="field">Situation<select id="report-scenario"><option value="base" ${loss?'':'selected'}>Référence · 04 janv. 10 h</option><option value="lost" ${loss?'selected':''}>Simulation · perte de B</option></select></label><div class="report-control-block"><h2>Format du document</h2><div class="format-row">${[['pdf','PDF'],['docx','Word'],['html','HTML']].map(([value,label])=>`<label><input type="radio" name="format" value="${value}" ${reportChoice===value?'checked':''}>${label}</label>`).join('')}</div></div><div class="report-control-block"><h2>Sections du dossier</h2><label class="check"><input type="checkbox" data-report-section="map" checked>Carte du réseau</label><label class="check"><input type="checkbox" data-report-section="constraints" checked>Contraintes et alertes</label><label class="check"><input type="checkbox" data-report-section="schemas" checked>Sous-schémas</label><label class="check"><input type="checkbox" data-report-section="rescue" checked>Bilans de secours</label></div><button class="btn btn-primary" data-action="preview-report">${icon('download')}Préparer le document</button><p class="note">L’aperçu restitue la situation choisie. Les données de cette présentation sont fictives.</p><div class="report-control-block"><h2>Carte seule</h2><div class="row"><button class="btn btn-small" style="margin:0" data-action="export-svg">SVG</button><button class="btn btn-small" style="margin:0" data-action="export-png">PNG</button></div></div></aside></div>`;
}
function settingsPage() {
  return `<div class="settings-page"><div class="page-title-row"><div><h1>Configuration du référentiel</h1><p>Sources, saisons et hypothèses de l’analyse.</p></div><span class="tag tag-neutral">Jeu de démonstration</span></div><div class="settings-grid"><nav class="settings-index" aria-label="Sections des paramètres"><a href="#reference" class="active">Référentiel réseau</a><a href="#seasons">Saisonnalité</a><a href="#equipment">Équipements</a><a href="#sources">Sources et présentation</a></nav><form class="settings-main" id="configuration-form"><section class="settings-block" id="reference"><h2>Référentiel réseau</h2><p>Le poste source est la référence des chemins d’alimentation du modèle fictif.</p><div class="form-grid"><label class="field">Nom du référentiel<input name="network-name" value="Réseau HTB Corse — démonstration"></label><label class="field">Poste source<select name="source"><option>Poste01</option><option>Poste02</option><option>Poste03</option></select></label></div><div class="config-counts" style="margin-top:22px"><span><b>5</b>postes</span><span><b>6</b>lignes</span><span><b>90</b>kV</span></div></section><section class="settings-block" id="seasons"><h2>Limites saisonnières</h2><p>La date sélectionnée détermine la capacité de reprise été ou hiver.</p><div class="form-grid"><label class="field">Début de la saison été<select name="summer-start"><option>Avril</option><option selected>Mai</option><option>Juin</option><option>Juillet</option></select></label><label class="field">Fin de la saison été<select name="summer-end"><option>Septembre</option><option selected>Octobre</option><option>Novembre</option><option>Décembre</option></select></label></div></section><section class="settings-block" id="equipment"><h2>Équipements et analyse N-1</h2><p>Exemple d’équipement explicitement déclaré dans le référentiel.</p><div class="form-grid"><label class="field">Identifiant de l’équipement<input value="DJTR03" readonly></label><label class="field">Poste de rattachement<input value="Poste03" readonly></label></div><label class="check" style="margin-top:20px"><input type="checkbox" checked name="n1-lines">Simuler la perte supplémentaire des lignes</label><label class="check"><input type="checkbox" checked name="n1-breakers">Inclure les disjoncteurs de transformateur</label></section><section class="settings-block" id="sources"><h2>Sources et présentation</h2><p>Palette EDF 2025. Work Sans utilisée comme police de substitution pour la maquette.</p><div class="source-list">Contour corse · IGN ADMIN EXPRESS / data.gouv.fr · ODbL 1.0<br>Réseau et incidents · données synthétiques de démonstration</div><div class="setting-tokens"><span><i class="swatch" style="background:#001a70"></i>Bleu #001A70</span><span><i class="swatch" style="background:#fe5815"></i>Orange #FE5815</span><span>Work Sans / 12–32 px</span></div></section><div class="settings-controls"><span id="config-status" class="settings-status">Configuration de la maquette</span><div class="row"><button class="btn" type="button" data-action="validate-config">Vérifier</button><button class="btn btn-primary" type="button" data-action="save-config">Enregistrer</button></div></div></form></div></div>`;
}
function restoreSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem('htb-maquette-config') || 'null');
    if (!stored) return;
    for (const [name, value] of Object.entries(stored)) {
      const field = document.querySelector(`[name="${name}"]`);
      if (field) {
        if (field.type === 'checkbox') field.checked = value === 'on';
        else field.value = value;
      }
    }
  } catch {}
}
function selectPost(name) {
  state.selected = name;
  state.selectedLine = null;
  state.detailTab = 'situation';
  updateDossier();
}
function selectLine(name) {
  state.selectedLine = name;
  state.selected = null;
  state.detailTab = 'situation';
  updateDossier();
}
function selectCompare(name) {
  state.selected = name;
  maps.forEach(map => map.select(name));
  showToast(`${name} sélectionné dans les deux situations`);
}
function updateDossier() {
  document.querySelector('.dossier').innerHTML = state.selected || state.selectedLine ? assetDossier() : situationDossier();
  maps[0]?.select(state.selected || state.selectedLine);
}
function updateHour(hour) {
  state.hour = Math.max(0, Math.min(23, hour));
  const dossier = document.querySelector('.dossier');
  if (dossier) dossier.innerHTML = state.selected || state.selectedLine ? assetDossier() : situationDossier();
  maps[0]?.setMode(mode());
  const console = document.querySelector('.time-console');
  if (console) console.outerHTML = timeline();
}
function newWork(index = null) {
  openDialog(index===null?'Planifier une consignation':`Intervention ${works[index]?.id || 'C-028'}`, `
    <p>Étudier la disponibilité d’un ouvrage et son impact pendant un créneau donné.</p>
    <label class="field">Ouvrage<select id="work-asset"><option value="B">Poste01–Poste02 · circuit B</option><option value="A">Poste01–Poste02 · circuit A</option><option value="DJ">Poste03 · DJTR03</option></select></label>
    <div class="split"><label class="field">Début<input id="work-start" type="datetime-local" value="2027-01-04T${index===1?'12':'08'}:00"></label><label class="field">Fin<input id="work-end" type="datetime-local" value="2027-01-04T${index===1?'16':'18'}:00"></label></div>
    <label class="field">Motif<input id="work-reason" value="Intervention de démonstration"></label>
    <div id="work-result" aria-live="polite"></div>`,
    `<button class="btn" data-action="close-modal">Annuler</button><button class="btn btn-primary" data-action="evaluate-work">Analyser le créneau ${icon('arrow')}</button>`);
}
function evaluateWork() {
  const start = document.querySelector('#work-start').value;
  const end = document.querySelector('#work-end').value;
  const asset = document.querySelector('#work-asset').value;
  const result = document.querySelector('#work-result');
  if (!start || !end || end <= start) {
    result.innerHTML = '<div class="dialog-result"><h3>Créneau invalide</h3><p>La fin doit être postérieure au début.</p></div>';
    return;
  }
  const overlap = start < '2027-01-04T18:00' && end > '2027-01-04T08:00';
  result.innerHTML = `<div class="dialog-result"><h3>${asset==='DJ'?'Desserte locale interrompue':overlap&&asset==='B'?'Chevauchement des circuits A et B':'Créneau sans chevauchement supplémentaire'}</h3><p>${asset==='DJ'?'Le seul transformateur de Poste03 devient indisponible dans ce modèle.':overlap&&asset==='B'?'Quatre postes isolés. Déficit de reprise total de 15 MW. Un créneau après 18 h conserve le circuit A disponible.':'Les deux circuits ne sont pas ouverts simultanément dans ce créneau.'}</p><button class="btn-link" data-action="show-work-on-map" style="margin-top:12px">Examiner la situation ${icon('arrow')}</button></div>`;
}
function download(data, type, filename) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function reportDialog() {
  openDialog('Dossier prêt à prévisualiser', `<p>Situation du 4 janvier 2027 à 10 h. Le format ${reportChoice==='docx'?'Word':reportChoice.toUpperCase()} est sélectionné.</p><div class="ledger"><div class="ledger-row"><span>Situation</span><strong>${state.reportMode==='lost'?'Perte de B simulée':'Référence prévisionnelle'}</strong></div><div class="ledger-row"><span>État et contraintes</span><strong>Inclus dans le dossier</strong></div><div class="ledger-row"><span>Annexes</span><strong>Schémas et secours</strong></div></div><p>Le téléchargement ci-dessous fournit l’aperçu HTML de cette maquette.</p>`, `<button class="btn" data-action="close-modal">Fermer</button><button class="btn btn-primary" data-action="download-report">Télécharger l’aperçu ${icon('download')}</button>`);
}
function about() {
  openDialog('Maquettes EDF Corse', `<p>Cinq écrans reliés pour explorer la visualisation et la préparation des interventions sur un réseau HTB fictif.</p><div class="source-list"><b>Identité visuelle</b><br>Guide EDF 2025 · bleu #001A70 · orange #FE5815<br>Work Sans, police de substitution pour cet aperçu.<br><br><b>Cartographie</b><br>Fond Esri et contributeurs. Contour administratif IGN / data.gouv.fr sous ODbL 1.0.<br><br><a href="https://dalkiapolska.com/system/files/2021/2025_edf_graphic-guidelines-2.pdf" target="_blank" rel="noopener">Consulter les références graphiques ↗</a></div>`);
}

document.addEventListener('submit', event => {
  if (event.target.id !== 'search-form') return;
  event.preventDefault();
  const value = document.querySelector('#asset-search').value.trim();
  if (/^Poste0[1-5]$/i.test(value)) selectPost(value.replace(/^poste/i,'Poste'));
  else if (/circuit [ab]/i.test(value)) selectLine(`Poste01-Poste02_${value.slice(-1).toUpperCase()}`);
  else showToast('Choisir un poste de Poste01 à Poste05, ou un circuit A / B.');
});
document.addEventListener('click', event => {
  const pageLink = event.target.closest('[data-page]');
  if (pageLink) {
    event.preventDefault();
    goTo(pageLink.dataset.page);
    return;
  }
  const post = event.target.closest('[data-select-poste]');
  if (post) { selectPost(post.dataset.selectPoste); return; }
  const line = event.target.closest('[data-select-line]');
  if (line) { selectLine(line.dataset.selectLine); return; }
  const detailTab = event.target.closest('[data-detail-tab]');
  if (detailTab) { state.detailTab = detailTab.dataset.detailTab; updateDossier(); return; }
  const period = event.target.closest('[data-period]');
  if (period) {
    state.period = period.dataset.period;
    maps[0]?.setMode(mode());
    updateDossier();
    document.querySelector('.time-console').outerHTML = timeline();
    return;
  }
  const work = event.target.closest('[data-work]');
  if (work) { newWork(Number(work.dataset.work)); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  const actions = {
    'about': about,
    'close-modal': () => modal.close(),
    'new-work': () => newWork(),
    'evaluate-work': evaluateWork,
    'clear-selection': () => { state.selected=null; state.selectedLine=null; updateDossier(); },
    'loss': () => { state.loss=!state.loss; state.hour=10; updateHour(10); showToast(state.loss?'Perte de B simulée · quatre postes isolés':'Perte simulée retirée'); },
    'next-hour': () => updateHour((state.hour+1)%24),
    'previous-hour': () => updateHour(Math.max(0,state.hour-1)),
    'zoom-in': () => maps[0]?.map.zoomIn(.4),
    'zoom-out': () => maps[0]?.map.zoomOut(.4),
    'recenter': () => maps[0]?.map.fitBounds([[41.35,8.45],[43.05,9.65]], {padding:[50,50]}),
    'layers': () => { state.layers=!state.layers; render(); },
    'swap': () => { [state.aHour,state.bHour]=[state.bHour,state.aHour]; render(); },
    'week-prev': () => { state.week=Math.max(-1,state.week-1); render(); },
    'week-next': () => { state.week=Math.min(1,state.week+1); render(); },
    'week-current': () => { state.week=0; render(); },
    'preview-report': reportDialog,
  };
  if (actions[action]) actions[action]();
  if (action === 'play') {
    if (playback) stopPlayback();
    else playback=setInterval(()=>updateHour((state.hour+1)%24),1600);
    document.querySelector('.time-console').outerHTML=timeline();
  }
  if (action === 'show-work-on-map') {
    const hour = Number(document.querySelector('#work-start').value.slice(11,13));
    state.loss = document.querySelector('#work-asset').value==='B' && hour<18;
    state.hour=hour;
    modal.close();
    goTo('reseau');
  }
  if (action === 'expand-schema') openDialog('Poste03 · schéma interne',`${smallSchema()}<p class="hypothesis">Architecture hypothétique du modèle de démonstration.</p>`,'','schema-dialog');
  if (action === 'rescue') openDialog('Reprise de Poste03',`<p>La charge prévue est de 20 MW. Chaque alternative fictive est étudiée séparément.</p><table><thead><tr><th>Alternative</th><th>Reprise</th><th>Déficit</th></tr></thead><tbody><tr><td>Transfert HTA fictif<br><span class="subtext">Capacité cible 22 MW</span></td><td>20 MW</td><td>0 MW</td></tr><tr><td>Production mobile fictive<br><span class="subtext">Capacité cible 12 MW</span></td><td>12 MW</td><td>8 MW</td></tr></tbody></table><p style="margin-top:20px">Raccordement et disponibilité simultanée à examiner dans le scénario métier.</p>`);
  if (action === 'import') openDialog('Contrôler un planning',`<p>Prévisualiser les ouvrages et les dates avant d’intégrer un fichier.</p><div class="upload-zone"><p>Choisir un planning CSV ou Excel</p><input type="file" accept=".csv,.xlsx" aria-label="Fichier du planning"></div><div id="import-result"></div>`,`<button class="btn" data-action="close-modal">Annuler</button><button class="btn btn-primary" data-action="sample-import">Voir l’exemple</button>`);
  if (action === 'sample-import') document.querySelector('#import-result').innerHTML='<div class="dialog-result"><h3>2 interventions reconnues</h3><p>Circuit B · 04 janvier, 12 h à 16 h<br>Poste02–Poste03 · 05 janvier, 09 h à 17 h<br><br>La première intervention chevauche les travaux de A.</p></div>';
  if (action === 'download-report') {
    const report=document.querySelector('#report-paper').cloneNode(true);
    const map=report.querySelector('#paper-map');
    if (map) map.replaceWith(Object.assign(document.createElement('p'),{textContent:'Carte du réseau corse · aperçu disponible dans la maquette.'}));
    download(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Aperçu HTB Corse</title><style>body{font-family:Arial;max-width:720px;margin:50px auto;color:#001a70;line-height:1.6}img{width:80px}.paper-stats{display:flex;gap:40px;margin:25px 0}.paper-stats b{display:block;font-size:30px}</style>${report.innerHTML}`,'text/html','maquette-rapport-htb-corse.html');
    modal.close();
    showToast('Aperçu HTML téléchargé');
  }
  if (action === 'export-svg' || action === 'export-png') {
    import('./map.js').then(({networkMap})=>{
      const svg=networkMap({mode:state.reportMode,id:'export'});
      if(action==='export-svg'){download(svg,'image/svg+xml','maquette-reseau-corse.svg');return;}
      const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
      const image=new Image();
      image.onload=()=>{const canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1300;canvas.getContext('2d').drawImage(image,0,0,1240,1300);canvas.toBlob(blob=>download(blob,'image/png','maquette-reseau-corse.png'));URL.revokeObjectURL(url);};
      image.src=url;
    });
  }
  if (action === 'validate-config' || action === 'save-config') {
    const values=Object.fromEntries(new FormData(document.querySelector('#configuration-form')));
    if(action==='save-config')localStorage.setItem('htb-maquette-config',JSON.stringify(values));
    document.querySelector('#config-status').textContent=action==='save-config'?'Enregistré dans la maquette':'Source et équipement reconnus';
    document.querySelector('#config-status').style.color='var(--green)';
    showToast(action==='save-config'?'Configuration de maquette enregistrée':'Configuration vérifiée');
  }
});
document.addEventListener('change', event => {
  if (event.target.id==='network-date') updateHour(Number(event.target.value.slice(11,13)));
  if (event.target.matches('[aria-label="Heure du 4 janvier"]')) updateHour(Number(event.target.value));
  if (event.target.dataset.compareSide) {
    state[event.target.dataset.compareSide==='A'?'aHour':'bHour']=Number(event.target.value.slice(11,13));
    render();
  }
  if (event.target.id==='work-filter') { state.filter=event.target.value; render(); }
  if (event.target.id==='compare-only') {
    state.comparisonOnly=event.target.checked;
    document.querySelectorAll('.compare-map').forEach(element=>element.classList.toggle('emphasize-difference',state.comparisonOnly));
    showToast(state.comparisonOnly?'Lecture centrée sur le circuit A et les postes aval':'Tous les ouvrages sont affichés');
  }
  if (event.target.id==='report-scenario') { state.reportMode=event.target.value; render(); }
  if (event.target.name==='format') reportChoice=event.target.value;
  if (event.target.dataset.reportSection) {
    const target=event.target.dataset.reportSection;
    if(target==='map')document.querySelector('.paper-map').classList.toggle('hidden',!event.target.checked);
    if(target==='constraints')document.querySelector('#report-constraints').classList.toggle('hidden',!event.target.checked);
    if(target==='schemas'||target==='rescue')document.querySelector('#report-annexes').classList.toggle('hidden',!event.target.checked);
  }
  if (event.target.dataset.layer==='terrain') maps[0]?.setTerrainVisible(event.target.checked);
  if (event.target.dataset.layer==='lines') maps[0]?.setNetworkVisible(event.target.checked);
  if (event.target.dataset.layer==='labels')showToast('Le nom de l’ouvrage sélectionné est affiché sur la carte');
});
window.addEventListener('popstate',()=>{state.page=new URLSearchParams(location.search).get('page')||'reseau';render();});
modal.addEventListener('click',event=>{if(event.target===modal){const box=modal.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)modal.close();}});
render();
