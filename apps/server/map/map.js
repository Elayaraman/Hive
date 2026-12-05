const demo = location.href === 'about:srcdoc' || location.search === '?demo';
const map = L.map('map', { preferCanvas: true, maxZoom: 19 }).setView([12.977, 77.601], 16);
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution(
  '© <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/">Fix map</a>',
);
const base = L.layerGroup().addTo(map);
const labels = L.layerGroup().addTo(base);
const overlay = L.layerGroup().addTo(map);
map.createPane('journey').style.zIndex = 470;
const pen = L.canvas({ pane: 'journey' });
const bounds = L.latLngBounds([12.955, 77.575], [12.99, 77.621]);
const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 });
let streets, fitPoints, routeKey, signature, previous;
let follow = true;
tiles.on('tileerror', () => {
  const hint = document.getElementById('hint');
  hint.textContent = 'Streets unavailable · tap to retry';
  hint.hidden = false;
  hint.onclick = () => {
    tiles.redraw();
    hint.hidden = true;
  };
});
tiles.on('tileload', () => {
  document.getElementById('hint').hidden = true;
});
map.on('dragstart', () => {
  follow = false;
});

function drawLabels() {
  labels.clearLayers();
  document.getElementById('hint').hidden = demo || map.hasLayer(tiles) || bounds.contains(map.getCenter());
  if (!streets || map.hasLayer(tiles)) return;
  const visible = map.getBounds(),
    used = [];
  for (const [name, kind, pos] of streets.labels) {
    if (!visible.contains(pos) || name.length > 32 || (kind === 'police' && map.getZoom() < 17)) continue;
    const point = map.latLngToContainerPoint(pos);
    const width = name.length * 7 + 12;
    if (used.some(([p, w]) => Math.abs(point.y - p.y) < 36 && Math.abs(point.x - p.x) < (w + width) / 2 + 15))
      continue;
    used.push([point, width]);
    const text = document.createElement('span');
    text.textContent = (kind === 'metro' ? 'Ⓜ ' : '') + name;
    L.marker(pos, {
      interactive: false,
      keyboard: false,
      zIndexOffset: -1000,
      icon: L.divIcon({ className: 'place ' + kind, html: text, iconSize: [width, 16] }),
    }).addTo(labels);
  }
}

if (!demo)
  fetch('bengaluru.json')
    .then((r) => r.json())
    .then((data) => {
      streets = data;
      for (const [kind, color] of [
        ['park', '#b9dec4'],
        ['water', '#b1d6ea'],
      ]) {
        L.polygon(
          data[kind].map((poly) => [poly]),
          { stroke: false, fillColor: color, fillOpacity: 1, interactive: false },
        ).addTo(base);
      }
      const roads = [
        ['path', 1.6, '#fbfaf4'],
        ['lane', 4, 'white'],
        ['road', 7, 'white'],
        ['major', 9, '#fff8cb'],
      ].map(([kind, size, color]) => {
        const line = L.polyline(data[kind], { color, interactive: false }).addTo(base);
        return { line, size };
      });
      function resize() {
        const scale = 1.6 ** (map.getZoom() - 16);
        roads.forEach(({ line, size }) => line.setStyle({ weight: Math.max(0.55, size * scale) }));
      }
      map.on('zoomend', resize);
      resize();
      drawLabels();
    })
    .catch(() => {
      document.getElementById('hint').hidden = false;
    });
map.on('moveend', drawLabels);
document.getElementById('streets').onclick = function () {
  if (map.hasLayer(tiles)) {
    tiles.remove();
    base.addTo(map);
    this.textContent = 'Online streets';
  } else if (confirm('Load online street tiles? OpenStreetMap will receive the area you view.')) {
    base.remove();
    tiles.addTo(map);
    this.textContent = 'Offline';
  }
  drawLabels();
};

if (demo) {
  document.getElementById('streets').hidden = true;
  document.getElementById('map').style.background =
    'radial-gradient(#b5ccc9 1px, transparent 1px) 0 0 / 19px 19px #eaf2f0';
  L.control.scale({ imperial: false }).addTo(map);
}
let pin;
function picker(center) {
  map.setView(center || [20, 0], center ? 15 : 2);
  if (center) putPin(L.latLng(center), false);
  document.getElementById('fit').hidden = true;
  if (!map.hasLayer(tiles)) {
    base.remove();
    tiles.addTo(map);
    document.getElementById('streets').hidden = true;
    map.getContainer().style.cursor = 'crosshair';
    map.on('click', (e) => putPin(e.latlng));
  }
}
function putPin(point, emit = true) {
  const pos = point.wrap();
  if (pin) pin.remove();
  pin = L.marker(point, {
    draggable: true,
    icon: L.divIcon({ className: 'destination', html: '⚑', iconSize: [36, 36] }),
  }).addTo(map);
  pin.on('dragend', () => putPin(pin.getLatLng()));
  if (!emit) return;
  const payload = { picked: [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))] };
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(payload));
  else window.parent.postMessage(payload, window.parent.location.origin);
}

function fit() {
  if (fitPoints?.length) map.fitBounds(fitPoints, { padding: [42, 46], maxZoom: 17, animate: false });
  follow = true;
}
document.getElementById('fit').onclick = fit;

function render(data) {
  if (data.pick) return picker(data.center);
  const { path = [], points = [], mine = [], preview = false } = data;
  const current = points[0];
  const key = JSON.stringify([path, !!mine.length]);
  const changed = JSON.stringify([points, mine, preview]);
  if (key === routeKey && changed === signature) return;
  signature = changed;
  overlay.clearLayers();
  const trail = points.map((p) => [p.latitude, p.longitude]);
  function line(coords, color, weight, dashArray) {
    L.polyline(coords, { color, weight, dashArray, interactive: false, renderer: pen }).addTo(overlay);
  }
  function marker(at, tag, title, size, icon) {
    L.marker(at, {
      title,
      zIndexOffset: tag === 'here' ? 200 : 100,
      icon: L.divIcon({ className: tag, html: icon, iconSize: [size, size] }),
    })
      .bindTooltip(title)
      .addTo(overlay);
  }
  if (path.length) {
    line(path, 'white', 9);
    line(path, '#6978d6', 5, '6 7');
    marker(path[0], 'start', 'Route start', 15, '');
    marker(path.at(-1), 'destination', 'Destination', 36, '⚑');
  }
  if (current) {
    if (current.accuracy)
      L.circle(trail[0], {
        renderer: pen,
        radius: current.accuracy,
        color: '#405cdb',
        weight: 1,
        interactive: false,
      }).addTo(overlay);
    line(trail, 'white', 9);
    line(trail, '#354edd', 5);
    marker(trail[0], 'here', preview ? 'Start point' : 'Latest fix', 26, '');
    if (!path.length && trail.length > 1) marker(trail.at(-1), 'start', 'First recent fix', 15, '');
  }
  const own = mine.map((p) => [p.latitude, p.longitude]);
  if (own.length) {
    line(own, 'white', 9);
    line(own, '#087469', 5);
    marker(own[0], 'mine', demo ? 'Second person' : 'You', 30, '');
  }
  fitPoints = path.concat(trail, own);
  const focus = document.getElementById('focus');
  focus.hidden = !trail.length;
  focus.onclick = () => {
    map.setView(trail[0], 16);
    follow = true;
  };
  if (key !== routeKey || (!previous && current)) fit();
  else if (follow && current && !map.getBounds().pad(-0.12).contains(trail[0])) map.panTo(trail[0]);
  if (!routeKey && (!demo || data.streets || location.search === '?demo')) {
    base.remove();
    tiles.addTo(map);
    document.getElementById('streets').textContent = 'Offline';
    drawLabels();
  }
  previous = current;
  routeKey = key;
}
function message(event) {
  if (!window.ReactNativeWebView && event.source !== window.parent) return;
  render(typeof event.data === 'string' ? JSON.parse(event.data) : event.data);
}
window.addEventListener('message', message);
document.addEventListener('message', message);
new ResizeObserver(() => {
  map.invalidateSize();
  if (follow) fit();
}).observe(document.getElementById('map'));
