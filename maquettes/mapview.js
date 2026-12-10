import * as L from './assets/leaflet/leaflet-src.esm.js';

const COLORS = { navy: '#001a70', orange: '#c76a1b', red: '#b83335', green: '#267152' };
const POSTS = [
  { name: 'Poste01', position: [42.65, 9.3] },
  { name: 'Poste02', position: [42.4, 9.15] },
  { name: 'Poste03', position: [42.15, 9.3] },
  { name: 'Poste04', position: [42.12, 8.9] },
  { name: 'Poste05', position: [41.85, 9.25] },
];
const LINES = [
  { name: 'Poste01-Poste02_A', from: 0, to: 1, circuit: 'A', offset: 0.006 },
  { name: 'Poste01-Poste02_B', from: 0, to: 1, circuit: 'B', offset: -0.006 },
  { name: 'Poste02-Poste03', from: 1, to: 2 },
  { name: 'Poste03-Poste04', from: 2, to: 3 },
  { name: 'Poste04-Poste02', from: 3, to: 1 },
  { name: 'Poste03-Poste05', from: 2, to: 4 },
];
let contourPromise;
function contour() {
  contourPromise ??= fetch('./assets/corse.geojson').then((response) => {
    if (!response.ok) throw new Error('Contour corse indisponible');
    return response.json();
  }).catch((error) => {
    contourPromise = null;
    throw error;
  });
  return contourPromise;
}

function positions(line) {
  const [lat1, lon1] = POSTS[line.from].position;
  const [lat2, lon2] = POSTS[line.to].position;
  const cosine = Math.cos(42 * Math.PI / 180);
  const latitude = lat2 - lat1;
  const longitude = (lon2 - lon1) * cosine;
  const length = Math.hypot(latitude, longitude) || 1;
  const offset = line.offset || 0;
  const dy = -longitude / length * offset;
  const dx = latitude / length * offset / cosine;
  return [[lat1 + dy, lon1 + dx], [lat2 + dy, lon2 + dx]];
}

export function mountMap(element, { mode = 'base', selected = null, onPoste = () => {}, onLine = () => {} } = {}) {
  let currentMode = mode;
  let currentSelection = typeof selected === 'string' ? selected : selected?.nom ?? null;
  let destroyed = false;
  let activeTooltip = null;
  const map = L.map(element, {
    zoomSnap: 0.1,
    zoomDelta: 0.5,
    minZoom: 7,
    maxZoom: 13,
    zoomControl: false,
    attributionControl: true,
    scrollWheelZoom: true,
    preferCanvas: false,
  });
  element.style.background = '#eaf0f3';
  map.attributionControl.setPrefix('<a href="https://leafletjs.com/" target="_blank" rel="noopener noreferrer">Leaflet</a>');
  const primaryMap = element.id === 'network-map';
  map.fitBounds([[41.35, 8.45], [43.05, 9.65]], {
    paddingTopLeft: primaryMap ? [45, 80] : [25, 30],
    paddingBottomRight: primaryMap ? [45, 215] : [25, 40],
    animate: false,
  });
  for (const [name, zIndex] of [['local-contour', 190], ['network-selection', 405], ['network-lines', 410], ['network-targets', 415], ['network-nodes', 420]]) {
    map.createPane(name);
    map.getPane(name).style.zIndex = String(zIndex);
  }
  map.getPane('network-selection').style.pointerEvents = 'none';
  map.getPane('local-contour').style.pointerEvents = 'none';

  const terrainLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 13,
    className: 'terrain-map',
    attribution: 'Fond topographique © Esri et contributeurs · IGN',
    updateWhenIdle: true,
  }).addTo(map);
  contour().then((data) => {
    if (destroyed) return;
    L.geoJSON(data, {
      pane: 'local-contour',
      interactive: false,
      style: { color: '#b6c3bd', weight: 1, fillColor: '#f5f5ec', fillOpacity: 1 },
      attribution: '<a href="https://www.data.gouv.fr/datasets/contours-administratifs" target="_blank" rel="noopener noreferrer">Contour Corse · IGN / data.gouv.fr</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">ODbL 1.0</a>',
    }).addTo(map);
  }).catch(() => {
    // Les tuiles restent disponibles lorsque le contour local ne peut être chargé.
  });

  const linesLayer = L.layerGroup().addTo(map);
  const targetsLayer = L.layerGroup().addTo(map);
  const nodesLayer = L.layerGroup().addTo(map);
  const selectionLayer = L.layerGroup().addTo(map);
  const shapes = new Map();

  function select(name) {
    if (destroyed) return;
    currentSelection = name;
    selectionLayer.clearLayers();
    if (activeTooltip) {
      activeTooltip.unbindTooltip();
      activeTooltip = null;
    }
    const post = POSTS.find((candidate) => candidate.name === name);
    if (post) {
      L.circleMarker(post.position, {
        pane: 'network-selection', radius: 13, weight: 1.5, color: COLORS.navy,
        opacity: 0.6, fillColor: COLORS.navy, fillOpacity: 0.12, interactive: false,
      }).addTo(selectionLayer);
    }
    const line = LINES.find((candidate) => candidate.name === name);
    if (line) {
      L.polyline(positions(line), {
        pane: 'network-selection', color: COLORS.navy, weight: 11, opacity: 0.18,
        lineCap: 'round', interactive: false,
      }).addTo(selectionLayer);
    }
    const shape = shapes.get(name);
    if (shape) {
      activeTooltip = shape;
      shape.bindTooltip(name, {
        permanent: true, direction: 'right', offset: [12, 0],
        className: 'map-selection-label', opacity: 1, interactive: false,
      }).openTooltip();
    }
  }

  function drawNetwork() {
    if (activeTooltip) activeTooltip.unbindTooltip();
    activeTooltip = null;
    linesLayer.clearLayers();
    targetsLayer.clearLayers();
    nodesLayer.clearLayers();
    shapes.clear();
    const lost = currentMode === 'lost';
    const historical = currentMode === 'historical';
    const restored = currentMode === 'restored' || historical;
    for (const line of LINES) {
      const consigned = line.circuit === 'A' && !restored;
      const failed = (lost && !!line.circuit) || (historical && line.name === 'Poste03-Poste05');
      const color = failed ? COLORS.red : consigned ? COLORS.orange : COLORS.navy;
      L.polyline(positions(line), {
        pane: 'network-lines', color, weight: line.circuit ? 3 : 2,
        className: line.circuit === 'A' ? '' : 'leaflet-network-muted',
        dashArray: failed || consigned ? '7 6' : null,
        lineCap: 'round', opacity: 1, interactive: false,
      }).addTo(linesLayer);
      const target = L.polyline(positions(line), {
        pane: 'network-targets', weight: 14, color: 'transparent', opacity: 0,
        interactive: true, bubblingMouseEvents: false,
      }).addTo(targetsLayer);
      target.on('click', () => { select(line.name); onLine(line.name); });
      target.on('add', () => labelTarget(target, `Sélectionner la ligne ${line.name}`));
      labelTarget(target, `Sélectionner la ligne ${line.name}`);
      shapes.set(line.name, target);
    }
    POSTS.forEach((post, index) => {
      const isolated = lost || (historical && post.name === 'Poste05');
      const color = index === 0 ? COLORS.navy : isolated ? COLORS.red : restored ? COLORS.green : COLORS.orange;
      const marker = L.circleMarker(post.position, {
        pane: 'network-nodes', radius: 5, color, weight: 2.5,
        className: index === 0 ? 'leaflet-network-muted' : '',
        fillColor: 'white', fillOpacity: 1, opacity: 1,
        interactive: true, bubblingMouseEvents: false,
      }).addTo(nodesLayer);
      marker.on('click', () => { select(post.name); onPoste(post.name); });
      marker.on('add', () => labelTarget(marker, `Sélectionner ${post.name}`));
      labelTarget(marker, `Sélectionner ${post.name}`);
      shapes.set(post.name, marker);
    });
    select(currentSelection);
  }

  function labelTarget(layer, label) {
    const target = layer.getElement();
    if (!target) return;
    target.setAttribute('role', 'button');
    target.setAttribute('tabindex', '0');
    target.setAttribute('aria-label', label);
    target.style.cursor = 'pointer';
    if (target.dataset.mapKeyboardBound) return;
    target.dataset.mapKeyboardBound = 'true';
    target.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        layer.fire('click');
      }
    });
  }

  drawNetwork();
  const observer = new ResizeObserver(() => {
    if (!destroyed) map.invalidateSize({ pan: false });
  });
  observer.observe(element);
  return {
    map,
    setMode(nextMode) {
      if (destroyed) return;
      currentMode = ['base', 'lost', 'restored', 'historical'].includes(nextMode) ? nextMode : 'base';
      drawNetwork();
    },
    select,
    setNetworkVisible(visible) {
      if (destroyed) return;
      for (const layer of [linesLayer, targetsLayer, nodesLayer, selectionLayer]) {
        if (visible) map.addLayer(layer);
        else map.removeLayer(layer);
      }
      if (visible) select(currentSelection);
    },
    setTerrainVisible(visible) {
      if (!destroyed) terrainLayer.setOpacity(visible ? 1 : 0);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      observer.disconnect();
      map.remove();
    },
  };
}
