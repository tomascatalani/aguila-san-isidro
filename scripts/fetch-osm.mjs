#!/usr/bin/env node
// Hornea los datos del mapa de San Isidro para el juego.
//   node scripts/fetch-osm.mjs            (baja lo que falte a scripts/.cache y procesa)
//   node scripts/fetch-osm.mjs --offline  (solo procesa lo que ya está en caché)
// Fuentes: OpenStreetMap (ODbL) vía API 0.6 en celdas chicas; elevación AWS Terrain Tiles (terrarium).
// Salida: public/data/meta.json, roads.json, height.bin y chunks/<ix>_<iz>.json (coordenadas locales en metros).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadCells, httpGet } from './osm-download.mjs';
import { decodePng } from './png.mjs';
import { bakeLandcover } from './landcover.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CACHE = path.join(HERE, '.cache');
const OUT = path.join(ROOT, 'public', 'data');
const OFFLINE = process.argv.includes('--offline');

// ---------- Coordenadas: leemos ORIGIN y BOUNDS de src/core/geo.ts para no desincronizarnos ----------
const geoSrc = fs.readFileSync(path.join(ROOT, 'src/core/geo.ts'), 'utf8');
const num = (re) => Number(geoSrc.match(re)[1]);
const ORIGIN = { lat: num(/ORIGIN\s*=\s*{\s*lat:\s*([-\d.]+)/), lon: num(/ORIGIN\s*=\s*{[^}]*lon:\s*([-\d.]+)/) };
const BOUNDS = {
  south: num(/south:\s*([-\d.]+)/), north: num(/north:\s*([-\d.]+)/),
  west: num(/west:\s*([-\d.]+)/), east: num(/east:\s*([-\d.]+)/),
};
const R = 6378137, DEG = Math.PI / 180;
const toLocal = (lat, lon) => [(lon - ORIGIN.lon) * DEG * R * Math.cos(ORIGIN.lat * DEG), -(lat - ORIGIN.lat) * DEG * R];
const r1 = (v) => Math.round(v * 10) / 10;

// PRNG determinista (los datos salen iguales en cada corrida)
let seed = 1234567;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rr = (a, b) => a + (b - a) * rnd();

// ---------- 1. Descarga ----------
const cellFiles = OFFLINE ? fs.readdirSync(path.join(CACHE, 'osm')).filter((f) => f.endsWith('.xml')).map((f) => path.join(CACHE, 'osm', f))
  : [
    ...(await downloadCells(BOUNDS, 0.005, path.join(CACHE, 'osm'))),
    // franja del río al este (agua/costa) para el horizonte del vuelo
    ...(await downloadCells({ south: BOUNDS.south - 0.01, north: BOUNDS.north + 0.01, west: BOUNDS.east, east: BOUNDS.east + 0.02 }, 0.01, path.join(CACHE, 'osm'))),
  ];

// ---------- 2. Parseo XML ----------
const nodes = new Map(); const ways = new Map(); const rels = new Map();
const attr = (s, k) => { const m = s.match(new RegExp(`\\b${k}="([^"]*)"`)); return m ? m[1] : undefined; };
const parseTags = (body) => { const t = {}; if (body) for (const m of body.matchAll(/<tag k="([^"]*)" v="([^"]*)"/g)) t[m[1]] = m[2].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"); return t; };
for (const f of cellFiles) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/<(node|way|relation)\s([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g)) {
    const [, type, at, , body] = m; const id = attr(at, 'id');
    if (type === 'node') { if (!nodes.has(id)) { const tags = parseTags(body); nodes.set(id, { ll: [+attr(at, 'lat'), +attr(at, 'lon')], tags: Object.keys(tags).length ? tags : null }); } }
    else if (type === 'way') { if (!ways.has(id)) ways.set(id, { refs: [...body.matchAll(/<nd ref="(\d+)"/g)].map((x) => x[1]), tags: parseTags(body) }); }
    else if (!rels.has(id)) rels.set(id, { members: [...body.matchAll(/<member type="(\w+)" ref="(\d+)" role="([^"]*)"/g)].map((x) => ({ type: x[1], ref: x[2], role: x[3] })), tags: parseTags(body) });
  }
}
console.log(`OSM: ${nodes.size} nodos, ${ways.size} ways, ${rels.size} relaciones`);
for (const n of nodes.values()) n.p = toLocal(n.ll[0], n.ll[1]);
const wayPts = (w) => { const out = []; for (const r of w.refs) { const n = nodes.get(r); if (n) out.push(n.p); } return out; };

// Cierra rings de multipolígonos uniendo ways por extremos
function assembleRings(wayIds) {
  const segs = wayIds.map((id) => ways.get(id)).filter(Boolean).map((w) => w.refs.slice());
  const rings = [];
  while (segs.length) {
    let cur = segs.shift();
    let guard = 0;
    while (cur[0] !== cur[cur.length - 1] && guard++ < 1000) {
      const end = cur[cur.length - 1];
      const i = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (i < 0) break;
      const s = segs.splice(i, 1)[0];
      cur = cur.concat(s[0] === end ? s.slice(1) : s.reverse().slice(1));
    }
    const pts = cur.map((r) => nodes.get(r)?.p).filter(Boolean);
    if (pts.length >= 4) rings.push(pts);
  }
  return rings;
}

// Features de área: [{tags, outer:[ring], inner:[ring]}]
const areas = [];
for (const [id, w] of ways) {
  if (w.refs.length >= 4 && w.refs[0] === w.refs[w.refs.length - 1] && w.tags.area !== 'no') {
    areas.push({ id: 'w' + id, tags: w.tags, outer: [wayPts(w)], inner: [] });
  }
}
for (const [id, r] of rels) {
  if (r.tags.type !== 'multipolygon') continue;
  const outerIds = r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.ref);
  const innerIds = r.members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => m.ref);
  let tags = r.tags;
  if (Object.keys(tags).length <= 1 && outerIds.length === 1) tags = { ...ways.get(outerIds[0])?.tags, ...tags };
  areas.push({ id: 'r' + id, tags, outer: assembleRings(outerIds), inner: assembleRings(innerIds) });
}

// ---------- Geometría utilitaria ----------
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; }
function centroid(r) { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; }
function pointInRing(x, z, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; }
function cleanRing(r) {
  const out = [];
  for (const p of r) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.25) out.push(p); }
  if (out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.25) out.pop(); }
  // quitar colineales
  for (let i = 0; i < out.length && out.length > 3;) {
    const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 0.05 * Math.hypot(c[0] - a[0], c[1] - a[1])) out.splice(i, 1); else i++;
  }
  return out;
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]]; let dmax = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i][0], pts[i][1], a, b); if (d > dmax) { dmax = d; idx = i; } }
  if (dmax <= eps) return [a, b];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
}
function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}

// ---------- Extensión local ----------
const [bx0, bz1] = toLocal(BOUNDS.south, BOUNDS.west); const [bx1, bz0] = toLocal(BOUNDS.north, BOUNDS.east);
const EXT = { x0: Math.floor(bx0), z0: Math.floor(bz0), x1: Math.ceil(bx1), z1: Math.ceil(bz1) };
console.log('Extensión local (m):', EXT);
const inBounds = (x, z) => x >= EXT.x0 && x <= EXT.x1 && z >= EXT.z0 && z <= EXT.z1;

// ---------- Ráster de ocupación (1 m) ----------
const BLD = 1, ROAD = 2, WATER = 4, NOHOUSE = 8, NOTREE = 16, TREE = 32, RAIL = 64;
const GW = EXT.x1 - EXT.x0, GH = EXT.z1 - EXT.z0;
const grid = new Uint8Array(GW * GH);
const gi = (x, z) => { const ix = Math.floor(x - EXT.x0), iz = Math.floor(z - EXT.z0); return ix < 0 || iz < 0 || ix >= GW || iz >= GH ? -1 : iz * GW + ix; };
const gget = (x, z) => { const i = gi(x, z); return i < 0 ? 255 : grid[i]; };
function fillRings(rings, flag) {
  let zmin = Infinity, zmax = -Infinity;
  for (const r of rings) for (const p of r) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); }
  const iz0 = Math.max(0, Math.floor(zmin - EXT.z0)), iz1 = Math.min(GH - 1, Math.ceil(zmax - EXT.z0));
  for (let iz = iz0; iz <= iz1; iz++) {
    const z = EXT.z0 + iz + 0.5; const xs = [];
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, zi] = r[i], [xj, zj] = r[j];
      if ((zi > z) !== (zj > z)) xs.push(xi + ((z - zi) * (xj - xi)) / (zj - zi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.round(xs[k] - EXT.x0)), b = Math.min(GW - 1, Math.round(xs[k + 1] - EXT.x0) - 1);
      for (let ix = a; ix <= b; ix++) grid[iz * GW + ix] |= flag;
    }
  }
}
function fillLine(pts, half, flag) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - half - EXT.x0)), x1 = Math.min(GW - 1, Math.ceil(Math.max(a[0], b[0]) + half - EXT.x0));
    const z0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - half - EXT.z0)), z1 = Math.min(GH - 1, Math.ceil(Math.max(a[1], b[1]) + half - EXT.z0));
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++)
      if (segDist(EXT.x0 + ix + 0.5, EXT.z0 + iz + 0.5, a, b) <= half) grid[iz * GW + ix] |= flag;
  }
}
function fillDisk(x, z, rad, flag) {
  for (let dz = -Math.ceil(rad); dz <= Math.ceil(rad); dz++) for (let dx = -Math.ceil(rad); dx <= Math.ceil(rad); dx++)
    if (dx * dx + dz * dz <= rad * rad) { const i = gi(x + dx, z + dz); if (i >= 0) grid[i] |= flag; }
}
function rectFree(cx, cz, ux, uz, hw, hd, mask) { // rectángulo orientado (u = eje frente)
  const vx = -uz, vz = ux;
  for (let a = -hw; a <= hw; a += 0.8) for (let b = -hd; b <= hd; b += 0.8) {
    if (gget(cx + ux * a + vx * b, cz + uz * a + vz * b) & mask) return false;
  }
  return true;
}

// ---------- 3. Clasificación ----------
const ROAD_W = { motorway: 22, trunk: 18, primary: 14, secondary: 11, tertiary: 9, unclassified: 7, residential: 7.5, living_street: 5, service: 4, pedestrian: 5, footway: 2, path: 1.6, cycleway: 2, track: 3, steps: 2 };
const KINDS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'cycleway', 'track', 'steps', 'rail', 'light_rail'];
const STREET_TREES = new Set(['residential', 'tertiary', 'secondary', 'unclassified', 'living_street', 'primary']);
const HOUSE_ROADS = new Set(['residential', 'tertiary', 'secondary', 'unclassified', 'living_street', 'primary']);

const roadsOut = []; // {kind, w, pts}
for (const [id, w] of ways) {
  const hw = w.tags.highway; const rw = w.tags.railway;
  if (hw && ROAD_W[hw] !== undefined && w.tags.area !== 'yes') {
    let width = ROAD_W[hw];
    if (w.tags.width && !isNaN(parseFloat(w.tags.width))) width = Math.min(40, parseFloat(w.tags.width));
    else if (w.tags.lanes && ['primary', 'secondary', 'tertiary', 'trunk'].includes(hw)) width = Math.max(width, Number(w.tags.lanes) * 3.3 || width);
    const pts = wayPts(w);
    if (pts.length >= 2) roadsOut.push({ id, kind: hw, w: width, pts, name: w.tags.name, tunnel: w.tags.tunnel === 'yes', bridge: w.tags.bridge === 'yes' });
  } else if ((rw === 'rail' || rw === 'light_rail') && w.tags.service !== 'yard') {
    const pts = wayPts(w);
    if (pts.length >= 2) roadsOut.push({ id, kind: rw, w: 3.4, pts, name: w.tags.name });
  }
}

const NOHOUSE_TAGS = (t) => ['park', 'garden', 'pitch', 'track', 'golf_course', 'stadium', 'sports_centre', 'playground', 'common', 'marina', 'horse_riding', 'nature_reserve', 'swimming_pool', 'dog_park'].includes(t.leisure)
  || ['grass', 'railway', 'cemetery', 'recreation_ground', 'forest', 'meadow', 'religious', 'churchyard', 'industrial', 'village_green', 'allotments', 'plant_nursery', 'construction', 'education'].includes(t.landuse)
  || ['school', 'hospital', 'university', 'college', 'parking', 'kindergarten', 'place_of_worship', 'clinic', 'fuel', 'townhall', 'police', 'fire_station', 'marketplace'].includes(t.amenity)
  || ['wood', 'water', 'wetland', 'scrub', 'grassland', 'beach', 'sand', 'heath'].includes(t.natural) || t.waterway === 'riverbank' || t.place === 'square' || t.highway === 'pedestrian';
const NOTREE_TAGS = (t) => ['pitch', 'track', 'swimming_pool', 'stadium', 'marina'].includes(t.leisure) || t.amenity === 'parking' || t.landuse === 'railway' || t.natural === 'water' || t.place === 'square';

const waterPolys = []; // {ring, kind: 0 agua, 1 pileta}
const bigWater = []; // lagunas/dársenas grandes: el terreno baja bajo el nivel del agua
const treeAreas = [];  // {rings, density, conifer}
let coastWays = [];
for (const a of areas) {
  const t = a.tags; const rings = a.outer.concat(a.inner);
  if (!a.outer.length) continue;
  if (NOHOUSE_TAGS(t)) fillRings(rings, NOHOUSE);
  if (NOTREE_TAGS(t)) fillRings(rings, NOTREE);
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.leisure === 'swimming_pool' || t.water) {
    if (t.natural === 'water' || t.waterway === 'riverbank' || t.leisure === 'swimming_pool') {
      for (const r of a.outer) { const c = cleanRing(r); if (c.length >= 3 && Math.abs(ringArea(c)) < 2e6) waterPolys.push({ ring: c, kind: t.leisure === 'swimming_pool' ? 1 : 0 }); }
      fillRings(rings, WATER);
      for (const r of a.outer) if (Math.abs(ringArea(r)) > 3000 && t.leisure !== 'swimming_pool') bigWater.push(r);
    }
  }
  if (t.natural === 'wood' || t.landuse === 'forest') treeAreas.push({ rings, density: 1 / 45, conifer: 0.15 });
  else if (['park', 'garden', 'common', 'nature_reserve', 'dog_park'].includes(t.leisure) || ['village_green', 'cemetery', 'churchyard'].includes(t.landuse)) treeAreas.push({ rings, density: 1 / 160, conifer: 0.08, solid: true });
  else if (t.landuse === 'grass' || t.landuse === 'recreation_ground' || t.leisure === 'golf_course') treeAreas.push({ rings, density: 1 / 700, conifer: 0.05 });
  else if (t.natural === 'scrub' || t.natural === 'wetland') treeAreas.push({ rings, density: 1 / 120, conifer: 0 });
}
for (const w of ways.values()) if (w.tags.natural === 'coastline') coastWays.push(wayPts(w));
// Áreas verdes y plazas secas para pintar a nivel de calle: kind 0 pasto, 1 cancha, 2 piso de plaza
const greens = [];
for (const a of areas) {
  const t = a.tags;
  const kind = ['park', 'garden', 'village_green', 'common', 'dog_park', 'playground'].includes(t.leisure) || ['grass', 'village_green', 'recreation_ground', 'meadow'].includes(t.landuse) ? 0
    : t.leisure === 'pitch' ? 1 : (t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes')) ? 2 : -1;
  if (kind < 0) continue;
  for (const r of a.outer) { const c = cleanRing(r); const ar = Math.abs(ringArea(c)); if (c.length >= 3 && ar > 30 && ar < 400000) greens.push({ ring: c, kind }); }
}
let plazaRing = null;
console.log(`Costa: ${coastWays.length} ways; agua: ${waterPolys.length} polígonos`);

// ---------- 4. Edificios OSM ----------
const buildings = []; // {ring, h, minH, kind, roof}
const KIND_IDX = { house: 0, apartments: 1, commercial: 2, industrial: 3, civic: 4, roof: 5, church: 6 };
function buildingKind(b) {
  if (['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'villa', 'residential', 'hut', 'cabin'].includes(b)) return 'house';
  if (b === 'apartments' || b === 'dormitory' || b === 'hotel') return 'apartments';
  if (['commercial', 'retail', 'office', 'supermarket', 'kiosk', 'train_station', 'transportation'].includes(b)) return 'commercial';
  if (['industrial', 'warehouse', 'garage', 'garages', 'shed', 'stable', 'greenhouse', 'service', 'parking', 'barn', 'farm_auxiliary'].includes(b)) return 'industrial';
  if (['church', 'chapel', 'cathedral'].includes(b)) return 'church';
  if (b === 'grandstand') return 'civic';
  if (['roof', 'carport'].includes(b)) return 'roof';
  if (['school', 'hospital', 'university', 'public', 'government', 'civic', 'college', 'kindergarten'].includes(b)) return 'civic';
  return 'yes';
}
let cathedral = null;
for (const a of areas) {
  const t = a.tags; const b = t.building;
  if (!b || b === 'no' || t['building:part']) continue;
  if (/catedral/i.test(t.name || '')) { cathedral = { ring: cleanRing(a.outer[0]), tags: t }; continue; }
  for (const ring0 of a.outer) {
    const ring = cleanRing(ring0); if (ring.length < 3) continue;
    const area = Math.abs(ringArea(ring)); if (area < 6) continue;
    let kind = buildingKind(b);
    const levels = parseFloat(t['building:levels']);
    let h = parseFloat(t.height);
    if (isNaN(h)) {
      if (!isNaN(levels)) h = levels * 3 + (kind === 'house' ? 1 : 0.5);
      else if (kind === 'house') h = rr(5.5, 8);
      else if (kind === 'apartments') h = rr(12, 24);
      else if (kind === 'commercial') h = area > 2000 ? rr(8, 11) : rr(6, 9);
      else if (kind === 'industrial') h = b === 'shed' || b === 'garage' ? 3 : rr(6, 9);
      else if (kind === 'civic') h = rr(8, 11);
      else if (kind === 'church') h = 14;
      else if (kind === 'roof') h = 3.5;
      else h = area < 150 ? rr(5, 7) : area < 500 ? rr(6, 8.5) : rr(7, 10);
    }
    if (kind === 'yes') kind = area < 300 ? 'house' : 'commercial';
    // San Isidro es de casas bajas: lo de 1–2 plantas (o sin dato y huella chica) se dibuja como casa con techo inclinado;
    // lo de 3+ plantas, como departamentos. Los comercios bajos quedan como comercio (vidriera + toldo).
    const lv = !isNaN(levels) ? levels : !isNaN(parseFloat(t.height)) ? parseFloat(t.height) / 3 : NaN;
    if (['house', 'commercial', 'apartments', 'civic'].includes(kind)) {
      if ((lv <= 2 || (isNaN(lv) && area < 350)) && area < 450 && !(kind === 'commercial' && (t.shop || area > 250)) && kind !== 'civic') {
        kind = 'house'; const fl = !isNaN(lv) ? Math.max(1, Math.round(lv)) : (rnd() < 0.45 ? 2 : 1); h = fl === 1 ? 2.9 : fl * 2.8;
      } else if (kind === 'house' && area >= 450) { kind = 'civic';
      } else if (lv >= 3 && kind !== 'civic') { kind = 'apartments'; h = !isNaN(parseFloat(t.height)) ? parseFloat(t.height) : lv * 2.9 + 0.6; }
    }
    let minH = parseFloat(t.min_height); if (isNaN(minH)) minH = !isNaN(parseFloat(t['building:min_level'])) ? parseFloat(t['building:min_level']) * 3 : 0;
    const roof = t['roof:shape'] === 'flat' && kind !== 'house' ? 0 : (kind === 'house' || kind === 'church' || t['roof:shape'] === 'gabled' || t['roof:shape'] === 'hipped' || (kind === 'civic' && area < 900)) ? 1 : 0;
    buildings.push({ ring, h: Math.min(h, 120), minH, kind, roof });
    fillRings([ring], BLD);
  }
}
// partes sueltas de la iglesia alrededor de la Catedral: el modelo procedural ya las incluye
if (cathedral) {
  const [ccx, ccz] = centroid(cathedral.ring);
  const keep = buildings.filter((b) => { if (b.kind !== 'church') return true; const [x, z] = centroid(b.ring); return Math.hypot(x - ccx, z - ccz) > 38; });
  buildings.length = 0; buildings.push(...keep);
}
console.log(`Edificios OSM: ${buildings.length}${cathedral ? ' (catedral encontrada)' : ''}`);

// Rasterizar calles, vías y agua costera antes de rellenar
for (const r of roadsOut) {
  if (r.tunnel) continue;
  const isRail = r.kind === 'rail' || r.kind === 'light_rail';
  const half = isRail ? 4 : r.w / 2 + (['footway', 'path', 'cycleway', 'steps'].includes(r.kind) ? 0.3 : 1.2);
  fillLine(r.pts, half, isRail ? RAIL : ROAD);
}

// ---------- 5. Agua del río (costa) en ráster de 10 m + elevación ----------
const HSTEP = 10, HMARGIN = 1000;
const HX0 = Math.floor((EXT.x0 - HMARGIN) / 100) * 100, HZ0 = Math.floor((EXT.z0 - HMARGIN) / 100) * 100; // alineada con los chunks de 500 m
const HNX = 2 * Math.ceil((EXT.x1 + HMARGIN - HX0) / (2 * HSTEP)) + 1, HNZ = 2 * Math.ceil((EXT.z1 + HMARGIN - HZ0) / (2 * HSTEP)) + 1; // impar: se submuestrea a 20 m
const waterMask = new Uint8Array(HNX * HNZ);
const bigMask = new Uint8Array(HNX * HNZ);
{
  // (el río se detecta más abajo desde la elevación: en OSM el Río de la Plata no es 'coastline' sino un polígono de agua enorme)
  // dársenas, lagunas y brazos de agua mapeados como polígonos
  for (const r of bigWater) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    for (let j = Math.max(0, Math.floor((z0 - HZ0) / HSTEP)); j <= Math.min(HNZ - 1, Math.ceil((z1 - HZ0) / HSTEP)); j++)
      for (let i = Math.max(0, Math.floor((x0 - HX0) / HSTEP)); i <= Math.min(HNX - 1, Math.ceil((x1 - HX0) / HSTEP)); i++)
        if (pointInRing(HX0 + i * HSTEP, HZ0 + j * HSTEP, r)) bigMask[j * HNX + i] = 1;
  }
  let wc = 0; for (const v of waterMask) wc += v; console.log(`Celdas de río: ${wc} de ${waterMask.length}`);
}
// Elevación: terrarium z15, muestreo bilineal, "apertura" morfológica (quita árboles/edificios del DSM) y suavizado.
const WATER_Y = 0.5;
const heights = new Float32Array(HNX * HNZ);
{
  const Z = 15, N = 2 ** Z;
  const tileXY = (lat, lon) => [((lon + 180) / 360) * N, ((1 - Math.log(Math.tan(lat * DEG) + 1 / Math.cos(lat * DEG)) / Math.PI) / 2) * N];
  const tiles = new Map();
  const dir = path.join(CACHE, 'terrarium'); fs.mkdirSync(dir, { recursive: true });
  async function getTile(tx, ty) {
    const key = `${tx}_${ty}`; if (tiles.has(key)) return tiles.get(key);
    const f = path.join(dir, `${Z}_${key}.png`);
    if (!fs.existsSync(f)) {
      if (OFFLINE) { tiles.set(key, null); return null; }
      const code = await httpGet(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`, f);
      if (code !== 200) { fs.rmSync(f, { force: true }); tiles.set(key, null); return null; }
    }
    const png = decodePng(fs.readFileSync(f)); tiles.set(key, png); return png;
  }
  const raw = new Float32Array(HNX * HNZ);
  const lonPerM = 1 / (DEG * R * Math.cos(ORIGIN.lat * DEG)), latPerM = 1 / (DEG * R);
  for (let j = 0; j < HNZ; j++) for (let i = 0; i < HNX; i++) {
    const x = HX0 + i * HSTEP, z = HZ0 + j * HSTEP;
    const lat = ORIGIN.lat - z * latPerM, lon = ORIGIN.lon + x * lonPerM;
    const [fx, fy] = tileXY(lat, lon);
    const tx = Math.floor(fx), ty = Math.floor(fy);
    const png = await getTile(tx, ty);
    if (!png) { raw[j * HNX + i] = 10; continue; }
    const px = Math.min(255, Math.floor((fx - tx) * 256)), py = Math.min(255, Math.floor((fy - ty) * 256));
    const o = (py * 256 + px) * png.ch;
    raw[j * HNX + i] = png.data[o] * 256 + png.data[o + 1] + png.data[o + 2] / 256 - 32768;
  }
  const filt = (src, rad, fn) => { // filtro separable min/max/mean
    const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let j = 0; j < HNZ; j++) for (let i = 0; i < HNX; i++) { let acc = fn === 'min' ? Infinity : fn === 'max' ? -Infinity : 0, n = 0; for (let k = -rad; k <= rad; k++) { const ii = Math.min(HNX - 1, Math.max(0, i + k)); const v = src[j * HNX + ii]; if (fn === 'min') acc = Math.min(acc, v); else if (fn === 'max') acc = Math.max(acc, v); else { acc += v; n++; } } tmp[j * HNX + i] = fn === 'mean' ? acc / n : acc; }
    for (let j = 0; j < HNZ; j++) for (let i = 0; i < HNX; i++) { let acc = fn === 'min' ? Infinity : fn === 'max' ? -Infinity : 0, n = 0; for (let k = -rad; k <= rad; k++) { const jj = Math.min(HNZ - 1, Math.max(0, j + k)); const v = tmp[jj * HNX + i]; if (fn === 'min') acc = Math.min(acc, v); else if (fn === 'max') acc = Math.max(acc, v); else { acc += v; n++; } } out[j * HNX + i] = fn === 'mean' ? acc / n : acc; }
    return out;
  };
  let h = filt(filt(raw, 3, 'min'), 3, 'max'); // apertura ~30 m
  h = filt(filt(h, 2, 'mean'), 2, 'mean');
  // Río: región baja (DEM ≈ nivel del agua) conectada con el borde de la grilla, por inundación.
  {
    const LOWT = WATER_Y + 0.8;
    const q = []; const seen = new Uint8Array(h.length);
    const push = (k) => { if (!seen[k] && h[k] < LOWT) { seen[k] = 1; q.push(k); } };
    for (let i = 0; i < HNX; i++) { push(i); push((HNZ - 1) * HNX + i); }
    for (let j = 0; j < HNZ; j++) { push(j * HNX); push(j * HNX + HNX - 1); }
    while (q.length) {
      const k = q.pop(); waterMask[k] = 1;
      const i = k % HNX, j = (k / HNX) | 0;
      if (i > 0) push(k - 1); if (i < HNX - 1) push(k + 1); if (j > 0) push(k - HNX); if (j < HNZ - 1) push(k + HNX);
    }
    // islotes de ruido (< 4000 m²) rodeados de agua: agua
    const lab = new Int32Array(h.length).fill(-1);
    for (let s0 = 0; s0 < h.length; s0++) {
      if (waterMask[s0] || lab[s0] >= 0) continue;
      const comp = [s0]; lab[s0] = s0; let touchesEdge = false;
      for (let c = 0; c < comp.length && comp.length <= 40; c++) {
        const k = comp[c]; const i = k % HNX, j = (k / HNX) | 0;
        if (i === 0 || j === 0 || i === HNX - 1 || j === HNZ - 1) touchesEdge = true;
        for (const n of [i > 0 ? k - 1 : -1, i < HNX - 1 ? k + 1 : -1, j > 0 ? k - HNX : -1, j < HNZ - 1 ? k + HNX : -1])
          if (n >= 0 && !waterMask[n] && lab[n] < 0) { lab[n] = s0; comp.push(n); }
      }
      if (comp.length <= 40 && !touchesEdge) for (const k of comp) waterMask[k] = 1;
    }
  }
  // dársenas/lagunas en la zona baja (cerca del nivel del río) pasan a ser agua
  for (let k = 0; k < h.length; k++) if (bigMask[k] && h[k] < WATER_Y + 8) waterMask[k] = 1;
  for (let k = 0; k < h.length; k++) heights[k] = waterMask[k] ? WATER_Y - 3 : Math.max(WATER_Y + 0.7, h[k]);
  // suavizar el borde costero
  const hs = filt(heights, 1, 'mean');
  for (let k = 0; k < h.length; k++) heights[k] = waterMask[k] ? Math.min(hs[k], WATER_Y - 0.5) : Math.max(hs[k], WATER_Y + 0.4);
}
// también marcar el ráster de 1 m
for (let iz = 0; iz < GH; iz += 1) for (let ix = 0; ix < GW; ix += 1) {
  const hx = Math.round((EXT.x0 + ix - HX0) / HSTEP), hz = Math.round((EXT.z0 + iz - HZ0) / HSTEP);
  if (waterMask[hz * HNX + hx]) grid[iz * GW + ix] |= WATER;
}

// Grilla final de 20 m (una muestra de cada dos) con interpolación por TRIÁNGULOS (diagonal (i+1,j)-(i,j+1)):
// exactamente la misma superficie que dibuja el runtime, así el suelo visible y el de juego coinciden.
const HS2 = HSTEP * 2, HNX2 = (HNX + 1) / 2, HNZ2 = (HNZ + 1) / 2;
const heights2 = new Float32Array(HNX2 * HNZ2);
for (let j = 0; j < HNZ2; j++) for (let i = 0; i < HNX2; i++) heights2[j * HNX2 + i] = Math.round(heights[2 * j * HNX + 2 * i] * 10) / 10;
const groundAt = (x, z) => {
  const fx = Math.max(0, Math.min(HNX2 - 1.001, (x - HX0) / HS2)), fz = Math.max(0, Math.min(HNZ2 - 1.001, (z - HZ0) / HS2));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = heights2[j * HNX2 + i], b = heights2[j * HNX2 + i + 1], c = heights2[(j + 1) * HNX2 + i], d = heights2[(j + 1) * HNX2 + i + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
};
const slopeAt = (x, z) => Math.hypot(groundAt(x + 5, z) - groundAt(x - 5, z), groundAt(x, z + 5) - groundAt(x, z - 5)) / 10;

// Margen de la catedral y plazas importantes: sin relleno procedural
if (cathedral) { fillRings([cathedral.ring], BLD); const [cx, cz] = centroid(cathedral.ring); fillDisk(cx, cz, 45, NOHOUSE); }

// ---------- 6. Relleno procedural: casas a lo largo de las calles ----------
// OSM tiene pocos edificios en San Isidro; completamos las manzanas con casas/lotes verosímiles.
const procHouses = []; const backyardTrees = []; let pools = 0;
const centerDist = (x, z) => Math.hypot(x - (cathedral ? centroid(cathedral.ring)[0] : 0), z - (cathedral ? centroid(cathedral.ring)[1] : 0));
for (const r of roadsOut) {
  if (!HOUSE_ROADS.has(r.kind) || r.tunnel || r.bridge) continue;
  const pts = r.pts;
  for (const side of [1, -1]) {
    let carry = rr(2, 8);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; const nx = -uz * side, nz = ux * side;
      let s = carry;
      while (s < L - 4) {
        const cd = centerDist(a[0] + ux * s, a[1] + uz * s);
        const main = r.kind === 'primary' || r.kind === 'secondary';
        const urban = cd < 700 || (main && cd < 1800);
        const front = urban ? rr(8, 12) : rr(10, 18);
        const px = a[0] + ux * (s + front / 2), pz = a[1] + uz * (s + front / 2);
        s += front;
        if (!inBounds(px, pz) || slopeAt(px, pz) > 0.25) continue;
        const tall = main && cd < 700 && rnd() < 0.12;
        const commercial = !tall && main && urban && rnd() < 0.55;
        const width = tall ? front * rr(0.9, 1.0) : commercial ? front * rr(0.92, 1.0) : front * rr(0.5, 0.7);
        const depth = tall ? rr(14, 22) : commercial ? rr(12, 22) : rr(8, 12);
        const setback = r.w / 2 + 3 + (commercial || tall ? 0.3 : rr(2, 6));
        const cx = px + nx * (setback + depth / 2), cz = pz + nz * (setback + depth / 2);
        if (!rectFree(cx, cz, ux, uz, width / 2 + 0.6, depth / 2 + 0.6, BLD | ROAD | WATER | NOHOUSE | RAIL)) continue;
        if (rnd() < (urban ? 0.04 : 0.1)) continue; // terreno baldío
        const hw = width / 2, hd = depth / 2, vx = nx, vz = nz;
        const ring = [[cx - ux * hw - vx * hd, cz - uz * hw - vz * hd], [cx + ux * hw - vx * hd, cz + uz * hw - vz * hd], [cx + ux * hw + vx * hd, cz + uz * hw + vz * hd], [cx - ux * hw + vx * hd, cz - uz * hw + vz * hd]];
        let h, kind, roof = 0;
        if (tall) { h = Math.round(rr(4, 11)) * 3 + 1; kind = 'apartments'; }
        else if (commercial) { h = rnd() < 0.5 ? rr(4, 4.5) : rnd() < 0.7 ? rr(7, 8) : rr(10, 11); kind = 'commercial'; roof = 0; }
        else { h = rnd() < 0.65 ? 2.9 : 5.6; kind = 'house'; roof = 1; }
        fillRings([ring], BLD);
        // bits de 'roof': 1 techo inclinado, 2 el lado 0-1 da a la calle, 4 anexo (garaje/ala); bits 8+: jardín al frente (m)
        const garden = Math.max(0, Math.min(31, Math.round(setback - (r.w / 2 + 2.75))));
        procHouses.push({ ring, h, minH: 0, kind, roof: roof | 2 | (garden << 8), front: true });
        // ala/garaje de una planta al costado, un poco retirado
        if (kind === 'house' && rnd() < 0.55) {
          const sd = rnd() < 0.5 ? 1 : -1, aw = rr(3.2, 4.4), ad = rr(5.5, Math.min(8.5, depth)), back = rr(0.8, 2.5);
          const acx = cx + ux * sd * (hw + aw / 2 + 0.05) + nx * (back - (depth - ad) / 2), acz = cz + uz * sd * (hw + aw / 2 + 0.05) + nz * (back - (depth - ad) / 2);
          if (rectFree(acx, acz, ux, uz, aw / 2 + 0.3, ad / 2 + 0.3, BLD | ROAD | WATER | NOHOUSE | RAIL)) {
            const ahw = aw / 2, ahd = ad / 2;
            const ar = [[acx - ux * ahw - nx * ahd, acz - uz * ahw - nz * ahd], [acx + ux * ahw - nx * ahd, acz + uz * ahw - nz * ahd], [acx + ux * ahw + nx * ahd, acz + uz * ahw + nz * ahd], [acx - ux * ahw + nx * ahd, acz - uz * ahw + nz * ahd]];
            fillRings([ar], BLD);
            procHouses.push({ ring: ar, h: 2.7, minH: 0, kind: 'house', roof: (rnd() < 0.45 ? 1 : 0) | 2 | 4, front: true });
          }
        }
        // fondo del lote: árboles y quizás pileta
        if (!commercial && !tall) {
          const back = setback + depth + rr(3, 10);
          if (rnd() < 0.22) {
            const pcx = px + nx * (back + 2.5), pcz = pz + nz * (back + 2.5);
            if (rectFree(pcx, pcz, ux, uz, 2.5, 4.5, BLD | ROAD | WATER | NOHOUSE | RAIL)) {
              const pw = rr(3, 4) / 2, pl = rr(6, 9) / 2;
              const pr = [[pcx - ux * pw - nx * pl, pcz - uz * pw - nz * pl], [pcx + ux * pw - nx * pl, pcz + uz * pw - nz * pl], [pcx + ux * pw + nx * pl, pcz + uz * pw + nz * pl], [pcx - ux * pw + nx * pl, pcz - uz * pw + nz * pl]];
              waterPolys.push({ ring: pr, kind: 1 }); fillRings([pr], WATER | NOTREE); pools++;
            }
          }
          const nt = Math.floor(rr(0, 3.2));
          for (let k = 0; k < nt; k++) backyardTrees.push([px + ux * rr(-front / 2, front / 2) + nx * (back + rr(2, 16)), pz + uz * rr(-front / 2, front / 2) + nz * (back + rr(2, 16))]);
        }
      }
      carry = s - L;
    }
  }
}
console.log(`Casas procedurales: ${procHouses.length}, piletas: ${pools}`);

// ---------- 7. Árboles ----------
const trees = []; // [x, z, h, species]  species: 0 latifoliada, 1 oscura (tipa/ombú), 2 jacarandá, 3 conífera, 4 palmera
function tryTree(x, z, opts = {}) {
  if (!inBounds(x, z)) return false;
  const f = gget(x, z);
  if (f & (BLD | WATER | RAIL | TREE | NOTREE)) return false;
  if (!opts.onRoad && (f & ROAD)) return false;
  const big = rnd();
  const h = opts.h ?? (big < 0.15 ? rr(14, 20) : big < 0.6 ? rr(9, 14) : rr(5, 9));
  let sp = rnd() < 0.035 ? 2 : rnd() < 0.3 ? 1 : 0;
  if (opts.conifer && rnd() < opts.conifer) sp = 3;
  if (rnd() < 0.012) sp = 4;
  // +8: tronco sólido en el juego (árboles de vereda, mapeados y de plazas/parques; no bosques ni fondos de lote)
  trees.push([x, z, h, sp | (opts.solid ? 8 : 0)]);
  fillDisk(x, z, Math.max(2, h * 0.22), TREE);
  return true;
}
// a) árboles mapeados
for (const n of nodes.values()) if (n.tags && n.tags.natural === 'tree') tryTree(n.p[0], n.p[1], { onRoad: true, solid: true });
for (const w of ways.values()) if (w.tags.natural === 'tree_row') {
  const pts = wayPts(w);
  for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < L; s += 7) tryTree(a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L, { onRoad: true, solid: true }); }
}
// b) arbolado de vereda (San Isidro es muy arbolado)
for (const r of roadsOut) {
  if (!STREET_TREES.has(r.kind) || r.tunnel) continue;
  for (const side of [1, -1]) for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; const nx = -uz * side, nz = ux * side;
    for (let s = rr(2, 6); s < L - 2; s += rr(7, 11)) {
      if (rnd() > 0.55) continue;
      const off = r.w / 2 + rr(1.6, 2.3);
      tryTree(a[0] + ux * s + nx * off, a[1] + uz * s + nz * off, { onRoad: true, h: rr(6, 11), solid: true });
    }
  }
}
// c) fondos de lotes
for (const [x, z] of backyardTrees) tryTree(x, z);
// d) parques, bosques, verdes
for (const ta of treeAreas) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of ta.rings[0]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const n = Math.min(20000, Math.round((x1 - x0) * (z1 - z0) * ta.density));
  for (let k = 0; k < n; k++) {
    const x = rr(x0, x1), z = rr(z0, z1);
    let inside = false; for (const r of ta.rings) if (pointInRing(x, z, r)) inside = !inside;
    if (inside) tryTree(x, z, { conifer: ta.conifer, solid: ta.solid });
  }
}
// e) relleno general disperso (jardines grandes, baldíos)
{
  const n = Math.round(((EXT.x1 - EXT.x0) * (EXT.z1 - EXT.z0)) / 900);
  for (let k = 0; k < n; k++) { const x = rr(EXT.x0, EXT.x1), z = rr(EXT.z0, EXT.z1); if (!(gget(x, z) & NOHOUSE) || rnd() < 0.3) tryTree(x, z); }
}
console.log(`Árboles: ${trees.length}`);

// ---------- 7b. Casas de los personajes (direcciones resueltas SOLO con datos OSM locales) ----------
const cfgSrc = fs.readFileSync(path.join(ROOT, 'src/core/config.ts'), 'utf8');
const HOMES = [...cfgSrc.matchAll(/\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*street:\s*'([^']+)',\s*number:\s*(\d+)/g)].map((m) => ({ id: m[1], name: m[2], street: m[3], number: +m[4] }));
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^(avenida|av\.|calle|combate)\s+/, '').trim();
const homeMarks = [];
// Lotes CONFIRMADOS por la familia: punto de vereda frente a la casa + dirección vereda→casa (coordenadas locales fijas,
// no se recalculan por numeración). Solo coordenadas; calle y número nunca salen del script.
const HOME_FIXED = {
  // lot = [s0, s1, f0, f1]: volumen de la casa en ejes de calle (s lateral, f hacia adentro), igual que HOME_SPECS del runtime
  'casa-barbara': { x: 284.1, z: -141.3, fx: 0.509, fz: 0.861, lot: [-6, 3.5, 4.2, 20.5] },
  'casa-giuli': { x: -499.0, z: 2665.2, fx: -0.877, fz: 0.481, lot: [-5, 6.5, 3.5, 13] },
  // casa de techo gris de dos volúmenes, centro real en (1450.9, -137.9)
  'casa-tom': { x: 1444.9, z: -126.4, fx: 0.462, fz: -0.887, lot: [-4, 3.5, 5.5, 18] },
};
for (const home of HOMES) {
  const fixed = HOME_FIXED[home.id];
  if (fixed) {
    const blocked = !!(gget(fixed.x, fixed.z) & BLD);
    console.log(`Casa ${home.id}: posición fija (${fixed.x}, ${fixed.z})${blocked ? ' ¡OJO: dentro de un edificio OSM!' : ''}`);
    homeMarks.push({ id: home.id, name: home.name, x: fixed.x, z: fixed.z, fx: fixed.fx, fz: fixed.fz, lot: fixed.lot });
    continue;
  }
  const st = norm(home.street);
  // puntos con dirección de esa calle (nodos y centroides de edificios/parcelas)
  const pts = [];
  for (const n of nodes.values()) if (n.tags && norm(n.tags['addr:street']) === st && /^\d+$/.test(n.tags['addr:housenumber'] || '')) pts.push({ n: +n.tags['addr:housenumber'], p: n.p });
  for (const [, w] of ways) if (norm(w.tags['addr:street']) === st && /^\d+$/.test(w.tags['addr:housenumber'] || '')) { const wp = wayPts(w); if (wp.length) pts.push({ n: +w.tags['addr:housenumber'], p: centroid(wp) }); }
  const street = roadsOut.filter((r) => norm(r.name) === st && !(r.kind === 'rail' || r.kind === 'light_rail'));
  let est = null, how = '';
  const exact = pts.find((q) => q.n === home.number);
  const same = pts.filter((q) => q.n % 2 === home.number % 2);
  if (exact) { est = exact.p; how = 'dirección exacta en OSM'; }
  else {
    const lo = same.filter((q) => q.n < home.number).sort((a, b) => b.n - a.n)[0];
    const hi = same.filter((q) => q.n > home.number).sort((a, b) => a.n - b.n)[0];
    if (lo && hi && hi.n - lo.n <= 220) {
      const t = (home.number - lo.n) / (hi.n - lo.n);
      est = [lo.p[0] + (hi.p[0] - lo.p[0]) * t, lo.p[1] + (hi.p[1] - lo.p[1]) * t]; how = `interpolado entre ${lo.n} y ${hi.n}`;
    } else {
      // extrapolar con los dos más cercanos (misma paridad), dirección a lo largo de la calle
      const near = same.slice().sort((a, b) => Math.abs(a.n - home.number) - Math.abs(b.n - home.number)).slice(0, 6);
      const a = near[0];
      const b = near.find((q) => Math.abs(q.n - a.n) >= 50);
      if (a && b) {
        const t = (home.number - a.n) / (b.n - a.n);
        est = [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t]; how = `extrapolado desde ${a.n} y ${b.n}`;
      }
    }
  }
  if (!est) { console.warn(`Casa ${home.id}: no encontré ${home.street} ${home.number} en OSM`); continue; }
  // proyectar a la calle y poner el punto en la vereda del lado de la casa
  let best = null;
  for (const r of street) for (let i = 0; i + 1 < r.pts.length; i++) {
    const A = r.pts[i], B = r.pts[i + 1]; const dx = B[0] - A[0], dz = B[1] - A[1]; const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((est[0] - A[0]) * dx + (est[1] - A[1]) * dz) / l2));
    const q = [A[0] + dx * t, A[1] + dz * t]; const d = Math.hypot(est[0] - q[0], est[1] - q[1]);
    if (!best || d < best.d) best = { d, q, w: r.w };
  }
  let spot = est;
  if (best && best.d < 60) {
    const nx = (est[0] - best.q[0]) / (best.d || 1), nz = (est[1] - best.q[1]) / (best.d || 1);
    const off = best.w / 2 + 1.6;
    spot = [best.q[0] + nx * off, best.q[1] + nz * off];
    // la casa misma: si no hay edificio OSM ahí, la agregamos (procedural) detrás de la vereda
    for (let k = 0; k < 6 && (gget(spot[0], spot[1]) & BLD); k++) spot = [spot[0] - nx * 0.7, spot[1] - nz * 0.7];
  }
  console.log(`Casa ${home.id}: ${home.street} ${home.number} -> (${r1(spot[0])}, ${r1(spot[1])}) ${how}; calle a ${best ? best.d.toFixed(1) : '?'} m`);
  // dirección vereda -> casa (para ubicar el modelo de la casa del personaje)
  const dir = best && best.d > 0.5 ? [(est[0] - best.q[0]) / best.d, (est[1] - best.q[1]) / best.d] : [0, 1];
  homeMarks.push({ id: home.id, name: home.name, x: r1(spot[0]), z: r1(spot[1]), fx: Math.round(dir[0] * 1000) / 1000, fz: Math.round(dir[1] * 1000) / 1000 });
}

// Lote de cada casa de la familia: sin otras casas ni árboles sobre los volúmenes que dibuja el runtime
// (si no hay volumen conocido, un rectángulo genérico de 9×8 m a 4.5 m de la vereda).
{
  const inLot = (x, z, pad) => homeMarks.some((h) => {
    const [s0, s1, f0, f1] = h.lot ?? [-4.5, 4.5, 4.5, 12.5];
    const dx = x - h.x, dz = z - h.z, f = dx * h.fx + dz * h.fz, s = -dx * h.fz + dz * h.fx;
    return s > s0 - pad && s < s1 + pad && f > Math.max(1.6, f0 - pad) && f < f1 + pad;
  });
  const keepB = (b) => { const [cx, cz] = centroid(b.ring); return !inLot(cx, cz, 1.5) && !b.ring.some((p) => inLot(p[0], p[1], -0.4)); };
  for (const list of [buildings, procHouses]) { const k = list.filter(keepB); list.length = 0; list.push(...k); }
  // y el punto de vereda de cada casa (donde aparece la nena): sin árbol encima
  const kt = trees.filter((t) => !inLot(t[0], t[1], 1.0) && !homeMarks.some((h) => Math.hypot(t[0] - h.x, t[1] - h.z) < 2.5)); trees.length = 0; trees.push(...kt);
}
for (const h of homeMarks) delete h.lot;

// ---------- 8. Hitos ----------
function findNamed(re, pred = () => true) {
  for (const a of areas) if (a.tags.name && re.test(a.tags.name) && pred(a.tags) && a.outer.length) { const c = centroid(a.outer[0]); return { x: c[0], z: c[1], ring: a.outer[0] }; }
  for (const n of nodes.values()) if (n.tags?.name && re.test(n.tags.name) && pred(n.tags)) return { x: n.p[0], z: n.p[1] };
  return null;
}
const fallbackLL = (lat, lon) => { const [x, z] = toLocal(lat, lon); return { x, z }; };
const L = (id, name, found, ll) => { const p = found ?? fallbackLL(...ll); return { id, name, x: r1(p.x), z: r1(p.z) }; };
const cat = cathedral ? (() => { const c = centroid(cathedral.ring); return { x: c[0], z: c[1] }; })() : null;
const landmarks = [
  L('catedral', 'Catedral de San Isidro', cat, [-34.46718, -58.50910]),
  L('plaza-mitre', 'Plaza Mitre', findNamed(/^Plaza Mitre$/), [-34.4677, -58.5104]),
  L('estacion-mitre', 'Estación San Isidro C (Mitre)', findNamed(/^San Isidro C$/, (t) => t.railway === 'station'), [-34.47201, -58.51357]),
  L('estacion-costa', 'Estación San Isidro R (Tren de la Costa)', findNamed(/^San Isidro R$/, (t) => t.railway === 'station'), [-34.46540, -58.50827]),
  L('hipodromo', 'Hipódromo de San Isidro', findNamed(/^Hipódromo de San Isidro$/), [-34.4795, -58.5285]),
  L('quinta-pueyrredon', 'Quinta Pueyrredón (Museo)', findNamed(/Museo Histórico Municipal|Quinta Pueyrred/), [-34.4614, -58.5146]),
  L('paseo-tranvias', 'Paseo de los Tranvías / Barranca', findNamed(/Paseo de los Tranv/) ?? findNamed(/^Mirador Los Tres Omb/), [-34.46733, -58.50651]),
  L('puerto', 'Puerto de San Isidro / Club Náutico', findNamed(/^Puerto de San Isidro$/) ?? findNamed(/Club Náutico San Isidro/), [-34.4620, -58.5085]),
];
landmarks.push(...homeMarks);
console.log('Hitos:', landmarks.map((l) => `${l.id}(${l.x},${l.z})`).join(' '));

// ---------- 8b. Suelo maqueta (modo sin red externa) ----------
const landcover = bakeLandcover({ EXT, OUT, areas, roadsOut, waterPolys, trees, groundAt, WATER_Y, cleanRing, ringArea, segDist, centroid,
  buildings: buildings.concat(procHouses, cathedral ? [{ ring: cathedral.ring, kind: 'church', roof: 1 }] : []) });

// ---------- 9. Escritura por chunks ----------
const CHUNK = 500;
const chunks = new Map();
const chunkOf = (x, z) => `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;
const getChunk = (k) => { if (!chunks.has(k)) chunks.set(k, { b: [], r: [], w: [], t: [], g: [] }); return chunks.get(k); };
const flat = (ring) => { const o = []; for (const p of ring) o.push(r1(p[0]), r1(p[1])); return o; };
const ccw = (ring) => (ringArea(ring) < 0 ? ring.slice().reverse() : ring); // normalizado: área >0 con la fórmula de arriba
const KIND_OUT = { house: 0, apartments: 1, commercial: 2, industrial: 3, civic: 4, roof: 5, church: 6 };
for (const b of buildings.concat(procHouses)) {
  const [cx, cz] = centroid(b.ring);
  if (!inBounds(cx, cz)) continue;
  getChunk(chunkOf(cx, cz)).b.push([r1(b.h), r1(b.minH), KIND_OUT[b.kind] ?? 0, b.roof, ...flat(b.front ? b.ring : ccw(b.ring))]);
}
for (const r of roadsOut) {
  if (r.tunnel) continue;
  const pts = rdp(r.pts, 0.3);
  const mid = pts[Math.floor(pts.length / 2)];
  if (!inBounds(mid[0], mid[1]) && !(r.kind === 'rail' || r.kind === 'light_rail')) continue;
  getChunk(chunkOf(mid[0], mid[1])).r.push([KINDS.indexOf(r.kind), r1(r.w), ...flat(pts)]);
}
for (const gr of greens) { const [cx, cz] = centroid(gr.ring); if (inBounds(cx, cz)) getChunk(chunkOf(cx, cz)).g.push([gr.kind, ...flat(ccw(gr.ring))]); }
for (const w of waterPolys) { const [cx, cz] = centroid(w.ring); if (inBounds(cx, cz)) getChunk(chunkOf(cx, cz)).w.push([w.kind, ...flat(ccw(w.ring))]); }
for (const t of trees) getChunk(chunkOf(t[0], t[1])).t.push(r1(t[0]), r1(t[1]), Math.round(t[2] * 10) / 10, t[3]);

fs.rmSync(path.join(OUT, 'chunks'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'chunks'), { recursive: true });
let total = 0; const chunkList = [];
for (const [k, c] of chunks) {
  const s = JSON.stringify(c); total += s.length;
  fs.writeFileSync(path.join(OUT, 'chunks', `${k}.json`), s);
  chunkList.push(k);
}
// Calles para NPCs (solo transitables a pie)
const WALK = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'cycleway', 'track', 'steps']);
const npcRoads = roadsOut.filter((r) => WALK.has(r.kind) && !r.tunnel && r.pts.some((p) => inBounds(p[0], p[1]))).map((r) => ({ kind: r.kind, p: flat(rdp(r.pts, 0.5)) }));
const roadsStr = JSON.stringify(npcRoads); total += roadsStr.length;
fs.writeFileSync(path.join(OUT, 'roads.json'), roadsStr);
// Vías: tramos encadenados por sus extremos (para que circulen trenes); solo las cadenas largas
{
  const rails = roadsOut.filter((r) => r.kind === 'rail' || r.kind === 'light_rail');
  const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
  const ends = new Map();
  rails.forEach((r, i) => { for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } });
  const used = new Set(), chains = [];
  const dir = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
  for (let i = 0; i < rails.length; i++) {
    if (used.has(i)) continue;
    used.add(i); let pts = rails[i].pts.slice();
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const end = pts[pts.length - 1], prev = pts[pts.length - 2], d0 = dir(prev, end);
        let best = -1, bestDot = 0.7, flip = false;
        for (const j of ends.get(key(end)) ?? []) {
          if (used.has(j)) continue;
          const q = rails[j].pts, rev = key(q[q.length - 1]) === key(end) && key(q[0]) !== key(end);
          const a = rev ? q[q.length - 1] : q[0], b = rev ? q[q.length - 2] : q[1], d1 = dir(a, b), dot = d0[0] * d1[0] + d0[1] * d1[1];
          if (dot > bestDot && rails[j].kind === rails[i].kind) { best = j; bestDot = dot; flip = rev; }
        }
        if (best < 0) break;
        used.add(best);
        const q = flip ? rails[best].pts.slice().reverse() : rails[best].pts;
        pts = pts.concat(q.slice(1));
      }
      pts.reverse();
    }
    let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (len > 1500) chains.push({ kind: rails[i].kind, len: Math.round(len), p: flat(rdp(pts, 0.5)) });
  }
  chains.sort((a, b) => b.len - a.len);
  const railStr = JSON.stringify(chains.slice(0, 6)); total += railStr.length;
  fs.writeFileSync(path.join(OUT, 'rails.json'), railStr);
  console.log('Vías para trenes:', chains.slice(0, 6).map((c) => `${c.kind} ${c.len} m`).join(', '));
}
// Altura: Int16 en decímetros
const hb = new Int16Array(HNX2 * HNZ2); for (let k = 0; k < hb.length; k++) hb[k] = Math.round(heights2[k] * 10);
fs.writeFileSync(path.join(OUT, 'height.bin'), Buffer.from(hb.buffer)); total += hb.byteLength;
const meta = {
  version: 1, generated: new Date().toISOString().slice(0, 10), origin: ORIGIN, bounds: BOUNDS, ext: EXT,
  chunkSize: CHUNK, chunks: chunkList.sort(), kinds: KINDS, waterY: WATER_Y,
  height: { x0: HX0, z0: HZ0, step: HS2, nx: HNX2, nz: HNZ2, file: 'height.bin', scale: 0.1, interp: 'tri' },
  ground: landcover.meta,
  landmarks,
  cathedral: cathedral ? { ring: flat(ccw(cathedral.ring)) } : null,
  plaza: (() => { const a = areas.find((q) => q.tags.name === 'Plaza Mitre' && q.outer.length); return a ? { ring: flat(ccw(cleanRing(a.outer[0]))) } : null; })(),
};
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));
console.log(`Listo: ${chunkList.length} chunks, ${(total / 1e6).toFixed(2)} MB (+ suelo ${(landcover.bytes / 1e6).toFixed(2)} MB) en ${OUT}`);
