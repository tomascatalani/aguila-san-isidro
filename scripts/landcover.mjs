// Suelo "maqueta": mapa de cobertura pintado SOLO con datos horneados (OSM + elevación), para jugar sin red externa.
// Ráster de 2 m/px, PNG con paleta por chunk de 500 m (250×250 px). Fila 0 = borde norte (z mínimo) del chunk.
import fs from 'node:fs';
import path from 'node:path';
import { encodePalettePng, encodeRgbPng } from './png.mjs';

// Clases (cada una con 4 tonos en la paleta: índice = clase*4 + tono)
const C = {
  LOT: 0, GARDEN: 1, SIDEWALK: 2, ASPHALT: 3, ASPHALT_MAJOR: 4, FOOTPATH: 5, RAIL: 6, RAIL_TRACK: 7, GRASS: 8, PITCH: 9,
  WOOD: 10, SAND: 11, BEACH: 12, WATER: 13, POOL: 14, ROOF_TILE: 15, ROOF_FLAT: 16, ROOF_DARK: 17, PLAZA: 18, PARKING: 19,
  INDUSTRIAL: 20, CEMETERY: 21, CANOPY: 22, JACARANDA: 23, SCRUB: 24, SCHOOL: 25, TURF: 26, SHORE: 27, COMMERCIAL: 28, RAILWAY: 29,
  LAWN: 30, CANOPY_DARK: 31, ROOF_RED: 32, WATER_DEEP: 33,
};
const BASE = {
  LOT: '#bdb796', GARDEN: '#a5ad7c', SIDEWALK: '#d8d2c4', ASPHALT: '#64676c', ASPHALT_MAJOR: '#56595f', FOOTPATH: '#d3c3a0', RAIL: '#8b7f71',
  RAIL_TRACK: '#544a42', GRASS: '#7ead56', PITCH: '#55a548', WOOD: '#557e3c', SAND: '#c9a673', BEACH: '#e3d5a8', WATER: '#3d79a8', POOL: '#4cbad8',
  ROOF_TILE: '#b8653f', ROOF_FLAT: '#a7a39c', ROOF_DARK: '#8a8886', PLAZA: '#e2dacb', PARKING: '#8f9090', INDUSTRIAL: '#b9b3a8',
  CEMETERY: '#95a677', CANOPY: '#4f7c36', JACARANDA: '#9a86c9', SCRUB: '#7c9259', SCHOOL: '#cbc0a4', TURF: '#86b55d', SHORE: '#b8aa84',
  COMMERCIAL: '#c9c2b6', RAILWAY: '#a59b88', LAWN: '#91b264', CANOPY_DARK: '#3f6a2c', ROOF_RED: '#a4503a', WATER_DEEP: '#326c9b',
};
const SHADES = [0.91, 0.97, 1.03, 1.09];

function palette() {
  const pal = [];
  const names = Object.keys(C).sort((a, b) => C[a] - C[b]);
  for (const n of names) {
    const hex = BASE[n]; const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    for (const s of SHADES) pal.push([r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v * s)))));
  }
  return pal;
}

// ruido de valor suave (determinístico)
const hash2 = (x, z) => { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function bakeLandcover(o) {
  const { EXT, OUT, areas, roadsOut, buildings, waterPolys, trees, groundAt, WATER_Y, cleanRing, ringArea, segDist, centroid } = o;
  const CH = 500, RES = 2, N = CH / RES;
  const LX0 = Math.floor(EXT.x0 / CH) * CH, LZ0 = Math.floor(EXT.z0 / CH) * CH;
  const LX1 = Math.ceil(EXT.x1 / CH) * CH, LZ1 = Math.ceil(EXT.z1 / CH) * CH;
  const W = (LX1 - LX0) / RES, H = (LZ1 - LZ0) / RES;
  const cls = new Uint8Array(W * H).fill(C.LOT);
  const shade = new Uint8Array(W * H); // 255 = usar ruido
  shade.fill(255);
  const px = (x) => (x - LX0) / RES, pz = (z) => (z - LZ0) / RES;

  function fillPoly(rings, c, sh = 255) {
    let zmin = Infinity, zmax = -Infinity;
    for (const r of rings) for (const p of r) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); }
    const j0 = Math.max(0, Math.floor(pz(zmin))), j1 = Math.min(H - 1, Math.ceil(pz(zmax)));
    for (let j = j0; j <= j1; j++) {
      const z = LZ0 + (j + 0.5) * RES; const xs = [];
      for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
        const [xi, zi] = r[i], [xk, zk] = r[k];
        if ((zi > z) !== (zk > z)) xs.push(xi + ((z - zi) * (xk - xi)) / (zk - zi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.round(px(xs[k]) - 0.5)), b = Math.min(W - 1, Math.round(px(xs[k + 1]) - 0.5) - 1);
        for (let i = a; i <= b; i++) { cls[j * W + i] = c; shade[j * W + i] = sh; }
      }
    }
  }
  function fillLine(pts, half, c, sh = 255, only = null) {
    for (let s = 0; s + 1 < pts.length; s++) {
      const a = pts[s], b = pts[s + 1];
      const i0 = Math.max(0, Math.floor(px(Math.min(a[0], b[0]) - half))), i1 = Math.min(W - 1, Math.ceil(px(Math.max(a[0], b[0]) + half)));
      const j0 = Math.max(0, Math.floor(pz(Math.min(a[1], b[1]) - half))), j1 = Math.min(H - 1, Math.ceil(pz(Math.max(a[1], b[1]) + half)));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * W + i;
        if (only && !only(cls[k])) continue;
        if (segDist(LX0 + (i + 0.5) * RES, LZ0 + (j + 0.5) * RES, a, b) <= half) { cls[k] = c; shade[k] = sh; }
      }
    }
  }
  function fillDisk(x, z, rad, c, sh, only) {
    const i0 = Math.max(0, Math.floor(px(x - rad))), i1 = Math.min(W - 1, Math.ceil(px(x + rad)));
    const j0 = Math.max(0, Math.floor(pz(z - rad))), j1 = Math.min(H - 1, Math.ceil(pz(z + rad)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = LX0 + (i + 0.5) * RES - x, dz = LZ0 + (j + 0.5) * RES - z;
      const d2 = dx * dx + dz * dz;
      // borde irregular
      if (d2 > rad * rad * (0.75 + 0.5 * hash2(i, j))) continue;
      const k = j * W + i;
      if (only && !only(cls[k])) continue;
      cls[k] = c; shade[k] = sh;
    }
  }

  // 0) manzanas: lote claro con jardines moteados
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = LX0 + (i + 0.5) * RES, z = LZ0 + (j + 0.5) * RES;
    const n = vnoise(x / 14, z / 14) * 0.65 + vnoise(x / 47 + 30, z / 47) * 0.35;
    if (n > 0.55) cls[j * W + i] = C.GARDEN;
  }

  // 1) usos del suelo y áreas (las grandes primero, las chicas encima)
  const areaClass = (t) => {
    if (t.building) return -1;
    if (t.natural === 'water' || t.waterway === 'riverbank') return C.WATER;
    if (t.leisure === 'swimming_pool') return C.POOL;
    if (t.leisure === 'pitch') return t.surface && /sand|clay|dirt|tartan|asphalt|concrete/.test(t.surface) ? (t.surface === 'clay' ? C.SAND : C.PARKING) : C.PITCH;
    if (t.leisure === 'track') return t.surface && /grass/.test(t.surface) ? C.TURF : C.SAND;
    if (t.leisure === 'golf_course' || t.leisure === 'horse_riding') return C.TURF;
    if (['park', 'garden', 'village_green', 'common', 'dog_park', 'playground', 'nature_reserve'].includes(t.leisure)) return C.GRASS;
    if (['stadium', 'sports_centre'].includes(t.leisure)) return C.LAWN;
    if (t.leisure === 'marina') return C.WATER;
    if (t.natural === 'wood' || t.landuse === 'forest') return C.WOOD;
    if (t.natural === 'scrub' || t.natural === 'wetland' || t.natural === 'heath') return C.SCRUB;
    if (t.natural === 'beach' || t.natural === 'sand') return C.BEACH;
    if (t.natural === 'grassland' || ['grass', 'meadow', 'recreation_ground', 'village_green'].includes(t.landuse)) return C.LAWN;
    if (['cemetery'].includes(t.landuse) || t.amenity === 'grave_yard') return C.CEMETERY;
    if (['commercial', 'retail'].includes(t.landuse)) return C.COMMERCIAL;
    if (['industrial', 'construction', 'brownfield'].includes(t.landuse)) return C.INDUSTRIAL;
    if (t.landuse === 'railway') return C.RAILWAY;
    if (t.amenity === 'parking') return C.PARKING;
    if (['school', 'university', 'college', 'kindergarten', 'hospital', 'clinic'].includes(t.amenity) || t.landuse === 'education') return C.SCHOOL;
    if (t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes') || t.amenity === 'marketplace') return C.PLAZA;
    if (t.landuse === 'religious' || t.landuse === 'churchyard') return C.LAWN;
    return -1;
  };
  const toPaint = [];
  for (const a of areas) {
    if (!a.outer.length) continue;
    const c = areaClass(a.tags); if (c < 0) continue;
    const rings = a.outer.concat(a.inner).map(cleanRing).filter((r) => r.length >= 3);
    if (!rings.length) continue;
    let area = 0; for (const r of a.outer) area += Math.abs(ringArea(r));
    if (area > 8e6) continue;
    toPaint.push({ rings, c, area });
  }
  toPaint.sort((p, q) => q.area - p.area);
  for (const p of toPaint) fillPoly(p.rings, p.c);

  // 2) río y orilla, desde la elevación horneada
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = LX0 + (i + 0.5) * RES, z = LZ0 + (j + 0.5) * RES;
    const g = groundAt(x, z);
    const k = j * W + i;
    if (g < WATER_Y) cls[k] = g < WATER_Y - 2.5 ? C.WATER_DEEP : C.WATER;
    else if (g < WATER_Y + 0.9 && cls[k] !== C.WATER && cls[k] !== C.POOL) cls[k] = C.SHORE;
  }

  // 3) calles: veredas, después calzadas; vías; senderos
  const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
  const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary']);
  const PATHS = new Set(['footway', 'path', 'cycleway', 'steps', 'track']);
  const notWater = (c) => c !== C.WATER && c !== C.WATER_DEEP;
  const R = roadsOut.filter((r) => !r.tunnel);
  for (const r of R) if (r.kind === 'rail' || r.kind === 'light_rail') fillLine(r.pts, 3.2, C.RAIL, 255, notWater);
  for (const r of R) if (CAR.has(r.kind) && r.kind !== 'service') fillLine(r.pts, r.w / 2 + 2.4, C.SIDEWALK, 255, (c) => notWater(c) || r.bridge);
  for (const r of R) if (r.kind === 'pedestrian') fillLine(r.pts, r.w / 2, C.PLAZA);
  for (const r of R) if (PATHS.has(r.kind)) fillLine(r.pts, Math.max(1, r.w / 2), C.FOOTPATH, 255, (c) => notWater(c) || r.bridge);
  for (const r of R) if (CAR.has(r.kind)) fillLine(r.pts, r.w / 2, MAJOR.has(r.kind) ? C.ASPHALT_MAJOR : C.ASPHALT, 255, (c) => notWater(c) || r.bridge);
  for (const r of R) if (r.kind === 'rail' || r.kind === 'light_rail') fillLine(r.pts, 0.9, C.RAIL_TRACK, 1);

  // 3b) jardines al frente de las casas procedurales (pasto prolijo entre la línea municipal y la fachada)
  for (const b of buildings) {
    const garden = (b.roof >> 8) & 31;
    if (!b.front || b.kind !== 'house' || garden < 2 || (b.roof & 4)) continue;
    const [p0, p1, , p3] = b.ring;
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), D = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
    const ux = (p1[0] - p0[0]) / L, uz = (p1[1] - p0[1]) / L, fx = -(p3[0] - p0[0]) / D, fz = -(p3[1] - p0[1]) / D;
    const e = 1.8, g = garden - 0.4;
    const q = [[p0[0] - ux * e, p0[1] - uz * e], [p1[0] + ux * e, p1[1] + uz * e], [p1[0] + ux * e + fx * g, p1[1] + uz * e + fz * g], [p0[0] - ux * e + fx * g, p0[1] - uz * e + fz * g]];
    fillPoly([q], C.LAWN, 2);
  }

  // 4) piletas
  for (const w of waterPolys) if (w.kind === 1) fillPoly([w.ring], C.POOL, 2);

  // 5) copas de árboles (vistas desde arriba); no sobre agua ni calzada ancha
  for (const t of trees) {
    const [x, z, h] = t, sp = t[3] & 7;
    const rad = sp === 3 ? h * 0.2 : sp === 4 ? 2.2 : Math.max(1.6, h * 0.3);
    const c = sp === 2 ? C.JACARANDA : (sp === 1 || sp === 3) ? C.CANOPY_DARK : C.CANOPY;
    fillDisk(x, z, rad, c, Math.floor(hash2(Math.round(x * 3), Math.round(z * 3)) * 4), (q) => notWater(q) && q !== C.POOL && q !== C.ASPHALT_MAJOR);
  }

  // 6) techos (los edificios 3D los tapan de cerca; de lejos dan la textura de ciudad)
  for (const b of buildings) {
    const [cx, cz] = centroid(b.ring);
    const hsh = hash2(Math.round(cx * 7), Math.round(cz * 7));
    let c;
    if (b.kind === 'house' || b.kind === 'roof') c = (b.roof & 1) ? (hsh < 0.3 ? C.ROOF_RED : hsh < 0.86 ? C.ROOF_TILE : C.ROOF_DARK) : C.ROOF_FLAT;
    else if (b.kind === 'apartments' || b.kind === 'commercial') c = hsh < 0.5 ? C.ROOF_DARK : C.ROOF_FLAT;
    else if (b.kind === 'church') c = C.ROOF_RED;
    else c = C.ROOF_FLAT;
    // achicado ~1.2 m: con filtrado lineal el color del techo no se derrama fuera de las paredes 3D
    const shrunk = b.ring.map(([x, z]) => { const dx = cx - x, dz = cz - z, d = Math.hypot(dx, dz) || 1, k = Math.min(1.2, d * 0.3) / d; return [x + dx * k, z + dz * k]; });
    fillPoly([shrunk], c, Math.floor(hash2(Math.round(cz * 5), Math.round(cx * 5)) * 4));
  }

  // 7) tonos por ruido
  const idx = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    let s = shade[k];
    if (s === 255) {
      const x = LX0 + (i + 0.5) * RES, z = LZ0 + (j + 0.5) * RES;
      const n = vnoise(x / 23, z / 23) * 0.6 + vnoise(x / 90 + 7, z / 90 - 3) * 0.4;
      s = Math.max(0, Math.min(3, Math.floor(n * 4.6 - 0.3)));
    }
    idx[k] = cls[k] * 4 + s;
  }
  // 8) un PNG con paleta por chunk de 500 m
  const dir = path.join(OUT, 'ground');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const pal = palette();
  const keys = []; let bytes = 0;
  const buf = new Uint8Array(N * N);
  for (let cz = LZ0; cz < LZ1; cz += CH) for (let cx = LX0; cx < LX1; cx += CH) {
    const oi = (cx - LX0) / RES, oj = (cz - LZ0) / RES;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) buf[j * N + i] = idx[(oj + j) * W + oi + i];
    const png = encodePalettePng(N, N, buf, pal);
    const key = `${cx / CH}_${cz / CH}`;
    fs.writeFileSync(path.join(dir, `${key}.png`), png);
    keys.push(key); bytes += png.length;
  }
  // 9) vista general (8 m/px, promedio de 4×4) para el suelo lejano: una sola textura y un solo draw call
  const OV = 4, OW = Math.floor(W / OV), OH = Math.floor(H / OV);
  const rgb = new Uint8Array(OW * OH * 3);
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
    let r = 0, g = 0, b = 0;
    for (let dj = 0; dj < OV; dj++) for (let di = 0; di < OV; di++) { const c = pal[idx[(j * OV + dj) * W + i * OV + di]]; r += c[0]; g += c[1]; b += c[2]; }
    const o = (j * OW + i) * 3; rgb[o] = r / (OV * OV); rgb[o + 1] = g / (OV * OV); rgb[o + 2] = b / (OV * OV);
  }
  // borde: color genérico de suburbio arbolado (la textura se estira hacia afuera con ClampToEdge)
  const edgeCol = [156, 162, 122];
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) if (i === 0 || j === 0 || i === OW - 1 || j === OH - 1) rgb.set(edgeCol, (j * OW + i) * 3);
  const ov = encodeRgbPng(OW, OH, rgb);
  fs.writeFileSync(path.join(dir, 'overview.png'), ov); bytes += ov.length;
  console.log(`Suelo maqueta: ${keys.length} PNG, ${(bytes / 1e6).toFixed(2)} MB`);
  return { meta: { size: CH, res: RES, keys, lot: BASE.LOT, garden: BASE.GARDEN, overview: { file: 'overview.png', x0: LX0, z0: LZ0, x1: LX0 + OW * OV * RES, z1: LZ0 + OH * OV * RES } }, bytes };
}
