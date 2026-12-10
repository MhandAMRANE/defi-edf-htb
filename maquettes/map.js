const response = await fetch('./assets/corse.geojson');
if (!response.ok) throw new Error('Le contour de la Corse est indisponible.');
const geography = await response.json();
const polygons = geography.features.flatMap((feature) => feature.geometry.type === 'MultiPolygon' ? feature.geometry.coordinates : [feature.geometry.coordinates]);
const points = polygons.flat(2);
const cosineLatitude = Math.cos(42 * Math.PI / 180);
const bounds = {
  west: Math.min(...points.map(([lon]) => lon)),
  east: Math.max(...points.map(([lon]) => lon)),
  south: Math.min(...points.map(([, lat]) => lat)),
  north: Math.max(...points.map(([, lat]) => lat)),
};
const scale = Math.min(440 / ((bounds.east - bounds.west) * cosineLatitude), 551 / (bounds.north - bounds.south));
const centreLongitude = (bounds.west + bounds.east) / 2;
const centreLatitude = (bounds.south + bounds.north) / 2;
const project = ([lon, lat]) => [310 + (lon - centreLongitude) * scale * cosineLatitude, 315 - (lat - centreLatitude) * scale];
const n = (value) => Number(value.toFixed(2));
const point = (coordinates) => project(coordinates).map(n).join(',');
const path = polygons.map((polygon) => polygon.map((ring) => ring.map((coordinates, index) => `${index ? 'L' : 'M'}${point(coordinates)}`).join(' ') + 'Z').join(' ')).join(' ');
const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const navy = '#001a70';
const orange = '#d05b13';
const red = '#b83335';
const green = '#267152';
const posts = [
  { name: 'Poste01', coordinates: [9.3, 42.65] },
  { name: 'Poste02', coordinates: [9.15, 42.4] },
  { name: 'Poste03', coordinates: [9.3, 42.15] },
  { name: 'Poste04', coordinates: [8.9, 42.12] },
  { name: 'Poste05', coordinates: [9.25, 41.85] },
];
const links = [
  { name: 'Poste01-Poste02_A', from: 0, to: 1, circuit: 'A', offset: 4 },
  { name: 'Poste01-Poste02_B', from: 0, to: 1, circuit: 'B', offset: -4 },
  { name: 'Poste02-Poste03', from: 1, to: 2 },
  { name: 'Poste03-Poste04', from: 2, to: 3 },
  { name: 'Poste04-Poste02', from: 3, to: 1 },
  { name: 'Poste03-Poste05', from: 2, to: 4 },
];
const locations = [
  { name: 'Bastia', coordinates: [9.4509, 42.6973], dx: 9, dy: -5 },
  { name: 'Corte', coordinates: [9.1504, 42.3064], dx: -10, dy: 5, anchor: 'end' },
  { name: 'Ajaccio', coordinates: [8.7386, 41.9192], dx: -10, dy: 4, anchor: 'end' },
  { name: 'Bonifacio', coordinates: [9.159, 41.3874], dx: 9, dy: 4 },
];

export function networkMap({ mode = 'base', selected = null, id = 'main', labels = false } = {}) {
  const selection = typeof selected === 'string' ? selected : selected?.nom ?? selected?.name ?? null;
  const prefix = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
  const restored = mode === 'restored';
  const lost = mode === 'lost';
  const result = links.map((link) => {
    const [x1, y1] = project(posts[link.from].coordinates);
    const [x2, y2] = project(posts[link.to].coordinates);
    const length = Math.hypot(x2 - x1, y2 - y1) || 1;
    const dx = (y1 - y2) / length * (link.offset || 0);
    const dy = (x2 - x1) / length * (link.offset || 0);
    const coordinates = `${n(x1 + dx)},${n(y1 + dy)} ${n(x2 + dx)},${n(y2 + dy)}`;
    const consigned = link.circuit === 'A' && !restored;
    const failed = lost && !!link.circuit;
    const color = failed ? red : consigned ? orange : navy;
    const active = selection === link.name;
    const dash = consigned || failed ? '7 5' : '';
    return `<g class="network-link" data-state="${failed ? 'perte' : consigned ? 'consigne' : 'en_service'}">
      ${active ? `<polyline points="${coordinates}" fill="none" stroke="white" stroke-width="10"/><polyline points="${coordinates}" fill="none" stroke="${color}" stroke-opacity=".2" stroke-width="13"/>` : ''}
      <polyline points="${coordinates}" fill="none" stroke="${color}" stroke-width="${consigned || failed ? 3 : 2.2}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linecap="round"/>
      <polyline class="map-target" data-line="${link.name}" role="button" tabindex="0" aria-label="Sélectionner la ligne ${link.name}" points="${coordinates}" fill="none" stroke="transparent" stroke-width="13" style="cursor:pointer"><title>${link.name}</title></polyline>
    </g>`;
  }).join('');
  const nodes = posts.map((post, index) => {
    const [x, y] = project(post.coordinates).map(n);
    const active = selection === post.name;
    const color = index === 0 ? navy : lost ? red : restored ? green : orange;
    const nameVisible = active || labels;
    const leftLabel = index === 3;
    return `<g class="network-post map-target" data-poste="${post.name}" role="button" tabindex="0" aria-label="Sélectionner ${post.name}" style="cursor:pointer">
      <title>${post.name}</title>
      ${active ? `<circle cx="${x}" cy="${y}" r="16" fill="${color}" opacity=".1"/><circle cx="${x}" cy="${y}" r="12" stroke="${color}" stroke-width="1" fill="none"/>` : ''}
      <circle cx="${x}" cy="${y}" r="7" fill="white" stroke="${color}" stroke-width="2.5"/>
      ${index === 0 ? `<circle cx="${x}" cy="${y}" r="2.5" fill="${navy}"/>` : ''}
      ${nameVisible ? `<g transform="translate(${leftLabel ? x - 112 : x + 17},${y - 14})"><rect x="0" y="0" width="94" height="28" rx="3" fill="white" stroke="#d7dee6"/><text x="12" y="18" font-size="12" font-weight="600" fill="${navy}">${post.name}</text></g>` : ''}
    </g>`;
  }).join('');
  const towns = locations.map((location) => {
    const [x, y] = project(location.coordinates).map(n);
    return `<g fill="#727c86"><circle cx="${x}" cy="${y}" r="1.7"/><text x="${x + location.dx}" y="${y + location.dy}" text-anchor="${location.anchor || 'start'}" font-size="10.5">${location.name}</text></g>`;
  }).join('');
  return `<svg class="corse-network-map" viewBox="0 0 620 650" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Carte du réseau fictif HTB en Corse" style="display:block;width:100%;height:100%;font-family:inherit">
    <defs><clipPath id="${prefix}-corse"><path d="${path}"/></clipPath></defs>
    <rect width="620" height="650" fill="#eaf0f3"/>
    <path d="${path}" fill="#fafaf4" stroke="#c5cec8" stroke-width="1.25" fill-rule="evenodd"/>
    <g fill="#8b9ca8" font-size="10" letter-spacing="1.4"><text x="54" y="283" transform="rotate(-10 54 283)">MER MÉDITERRANÉE</text><text x="435" y="395" transform="rotate(7 435 395)">MER TYRRHÉNIENNE</text></g>
    ${towns}
    <g stroke-linejoin="round">${result}${nodes}</g>
    <g transform="translate(32 594)" fill="${navy}"><path d="M0 22V0M-4 6L0 0L4 6" stroke="${navy}" stroke-width="1" fill="none"/><text x="-4" y="-7" font-size="10">N</text></g>
    <g transform="translate(60 600)" fill="#6c7a86" font-size="9"><path d="M0 0V5H58V0M29 5V1" stroke="#7c8b96" fill="none"/><text x="0" y="17">0</text><text x="38" y="17">20 km</text></g>
    <text x="588" y="630" text-anchor="end" font-size="9" fill="#6f7a83">Fond IGN / data.gouv.fr · ODbL 1.0</text>
  </svg>`;
}

export function smallSchema() {
  return `<svg viewBox="0 0 620 240" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Sous-schéma hypothétique de Poste03, deux jeux de barres et un transformateur" style="width:100%;display:block;font-family:inherit">
    <g stroke="${navy}" fill="none" stroke-width="2">
      <path d="M103 80H529M103 112H529" stroke-width="4"/>
      <path d="M175 36V80M310 36V112M450 36V80M109 80H88V112H109M309 112V187"/>
      <rect x="169" y="52" width="12" height="12" fill="${navy}"/>
      <rect x="304" y="52" width="12" height="12" fill="${navy}"/>
      <rect x="444" y="52" width="12" height="12" fill="${navy}"/>
      <rect x="82" y="90" width="12" height="12" fill="${navy}"/>
      <g data-equipment="DJTR03" role="button" tabindex="0" aria-label="Consulter le disjoncteur DJTR03" style="cursor:pointer"><rect x="293" y="126" width="33" height="35" fill="transparent" stroke="none"/><rect x="303" y="136" width="12" height="12" fill="${navy}"/></g>
      <circle cx="309" cy="178" r="11" fill="white"/><circle cx="309" cy="193" r="11" fill="white"/>
      <path d="M309 204V214M299 214H319"/>
    </g>
    <g fill="#526172" font-size="10.5" text-anchor="middle">
      <text x="175" y="23">Vers Poste02</text><text x="310" y="23">Vers Poste04</text><text x="450" y="23">Vers Poste05</text>
      <text x="546" y="84" text-anchor="start">JB 01</text><text x="546" y="116" text-anchor="start">JB 02</text>
      <text x="331" y="146" text-anchor="start">DJTR03</text><text x="338" y="189" text-anchor="start">TR03 · 90 / 20 kV</text>
      <text x="87" y="143">Couplage</text>
    </g>
    <text x="18" y="235" font-size="10" fill="#79838f">Schéma interne hypothétique</text>
  </svg>`;
}
