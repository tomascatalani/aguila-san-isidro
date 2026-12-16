// Construcción de geometrías por chunk: edificios (fusionados), calles, agua chica y árboles instanciados.
import * as THREE from 'three';
import type { BuildingRec, ChunkData } from './data';
import { FACADE_U, FACADE_V } from './textures';

export interface Materials {
  wallHouse: THREE.Material; wallBuilding: THREE.Material; roofFlat: THREE.Material; roofTile: THREE.Material;
  asphalt: THREE.Material; asphaltMarked: THREE.Material; sidewalk: THREE.Material; path: THREE.Material; rail: THREE.Material;
  pool: THREE.Material; pond: THREE.Material; detail: THREE.Material; roadLow: THREE.Material; grass: THREE.Material; paving: THREE.Material; greenLow: THREE.Material;
  trunk: THREE.Material; crown: THREE.Material;
}

const hash = (a: number, b: number) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

const HOUSE_WALLS = ['#f2efe8', '#efe6d2', '#e8dcc4', '#f4f1ea', '#dcd6cc', '#e9d9bf', '#f0e4c8', '#d8c9b4', '#e6e2da', '#c98f6e', '#ebe1cf'];
const BUILDING_WALLS = ['#d9d4cb', '#c9c3b8', '#b9aea0', '#e3ded5', '#a9604a', '#b46b50', '#cfc6b6', '#bfb7ad', '#e8e4dc', '#9f9a92'];
const ROOF_FLAT = ['#b0aaa0', '#9b5845', '#d3d0c8', '#8f8b83', '#a8a196', '#a35f48', '#c4c0b8'];
const ROOF_TILE = ['#b4563b', '#a24c35', '#8f4632', '#6e5f58', '#c0623f', '#5c5552'];

class GeoBuf {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: THREE.Color, k = 1) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, v); this.col.push(c.r * k, c.g * k, c.b * k);
    return this.pos.length / 3 - 1;
  }
  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

export interface BuiltBuilding { ring: number[]; top: number; ridge: number; }

/** Construye los edificios del chunk. Devuelve meshes y los sólidos (para colisión). */
export function buildBuildings(recs: BuildingRec[], ground: (x: number, z: number) => number, mats: Materials, exclude: (x: number, z: number) => boolean, low = false) {
  const wallsH = new GeoBuf(), roofF = new GeoBuf(), detail = new GeoBuf();
  // en 'low' todo va a 1 material de paredes y 1 de techos (menos draw calls)
  const wallsB = low ? wallsH : new GeoBuf(), roofT = low ? roofF : new GeoBuf();
  const dcol = new THREE.Color();
  const solids: BuiltBuilding[] = [];
  const col = new THREE.Color();
  for (const rec of recs) {
    const h = rec[0], minH = rec[1], kind = rec[2], roof = rec[3];
    let ring = rec.slice(4);
    const n = ring.length / 2;
    if (n < 3) continue;
    let cx = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += ring[i * 2]; cz += ring[i * 2 + 1]; }
    cx /= n; cz /= n;
    if (exclude(cx, cz)) continue;
    // puerta en el frente (casas procedurales: el lado 0-1 da a la calle)
    if (roof & 2 && n === 4) {
      const ax = ring[0], az = ring[1], bx = ring[2], bz = ring[3];
      const L = Math.hypot(bx - ax, bz - az);
      let nx = -(bz - az) / L, nz = (bx - ax) / L;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      const off = (hash(cz, cx) - 0.5) * L * 0.4;
      const g = ground(mx, mz);
      const quad = (w: number, y0: number, y1: number, along: number, out: number, c: THREE.Color) => {
        const px = mx + ux * along + nx * out, pz = mz + uz * along + nz * out;
        const a = detail.vert(px - ux * w / 2, y0, pz - uz * w / 2, nx, 0, nz, 0, 0, c), b = detail.vert(px + ux * w / 2, y0, pz + uz * w / 2, nx, 0, nz, 1, 0, c);
        const cc = detail.vert(px + ux * w / 2, y1, pz + uz * w / 2, nx, 0, nz, 1, 1, c), d = detail.vert(px - ux * w / 2, y1, pz - uz * w / 2, nx, 0, nz, 0, 1, c);
        // orientación: normal (b-a)x(d-a) debe ir hacia n
        // (b-a)x(c-a) es paralelo a u x up = (-uz, 0, ux)
        if (-uz * nx + ux * nz > 0) detail.idx.push(a, b, cc, a, cc, d); else detail.idx.push(a, cc, b, a, d, cc);
      };
      dcol.set(hash(cx + 1, cz) < 0.5 ? '#5a3b26' : '#3d3a36');
      quad(1.05, g - 0.2, g + 2.15, off, 0.05, dcol);
      dcol.set('#f1eee6');
      quad(1.35, g + 2.1, g + 2.3, off, 0.04, dcol); // dintel
    }
    // orientación: queremos área (shoelace) negativa => normal "izquierda" hacia afuera
    let A = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1]; }
    if (A > 0) { const r: number[] = []; for (let i = n - 1; i >= 0; i--) r.push(ring[i * 2], ring[i * 2 + 1]); ring = r; }
    const g0 = ground(cx, cz);
    let gmin = g0;
    for (let i = 0; i < n; i++) gmin = Math.min(gmin, ground(ring[i * 2], ring[i * 2 + 1]));
    const yb = minH > 0 ? g0 + minH : gmin - 1.0;
    const yt = g0 + h;
    const isHouse = kind === 0 || kind === 5;
    const wb = isHouse ? wallsH : wallsB;
    const r1 = hash(cx, cz), r2 = hash(cz, cx);
    const palette = isHouse ? HOUSE_WALLS : BUILDING_WALLS;
    col.set(palette[Math.floor(r1 * palette.length)]);
    col.offsetHSL(0, 0, (r2 - 0.5) * 0.06);
    // paredes
    let perim = r2 * FACADE_U;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L; // izquierda (afuera con A<0)
      const u0 = perim / FACADE_U, u1 = (perim + L) / FACADE_U;
      // con A<0, la normal izquierda (−dz, dx) apunta afuera
      const v0 = (yb - g0) / FACADE_V, v1 = (yt - g0) / FACADE_V;
      const a = wb.vert(ax, yb, az, nx, 0, nz, u0, v0, col, 0.82), b = wb.vert(bx, yb, bz, nx, 0, nz, u1, v0, col, 0.82);
      const c = wb.vert(bx, yt, bz, nx, 0, nz, u1, v1, col), d = wb.vert(ax, yt, az, nx, 0, nz, u0, v1, col);
      wb.idx.push(a, b, c, a, c, d);
      // zócalo oscuro
      if (!low && minH <= 0) {
        const o = 0.03;
        dcol.copy(col).multiplyScalar(0.62);
        const za = detail.vert(ax + nx * o, yb, az + nz * o, nx, 0, nz, 0, 0, dcol), zb = detail.vert(bx + nx * o, yb, bz + nz * o, nx, 0, nz, 1, 0, dcol);
        const zc = detail.vert(bx + nx * o, g0 + 0.55, bz + nz * o, nx, 0, nz, 1, 1, dcol), zd = detail.vert(ax + nx * o, g0 + 0.55, az + nz * o, nx, 0, nz, 0, 1, dcol);
        detail.idx.push(za, zb, zc, za, zc, zd);
      }
      perim += L;
    }
    // techo
    let ridge = 0;
    if ((roof & 1) && n === 4) {
      ridge = hipRoof(ring, yt, roofT, col.set(ROOF_TILE[Math.floor(r2 * ROOF_TILE.length)]));
    }
    if (!ridge) {
      col.set(ROOF_FLAT[Math.floor(r2 * ROOF_FLAT.length)]);
      const contour: THREE.Vector2[] = [];
      for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const base = roofF.pos.length / 3;
      for (let i = 0; i < n; i++) roofF.vert(ring[i * 2], yt, ring[i * 2 + 1], 0, 1, 0, ring[i * 2] / 8, ring[i * 2 + 1] / 8, col);
      for (const t of tris) {
        // normal hacia arriba: (b-a)x(c-a).y > 0
        const [ia, ib, ic] = t;
        const cr = (contour[ib].y - contour[ia].y) * (contour[ic].x - contour[ia].x) - (contour[ib].x - contour[ia].x) * (contour[ic].y - contour[ia].y);
        if (cr > 0) roofF.idx.push(base + ia, base + ib, base + ic); else roofF.idx.push(base + ia, base + ic, base + ib);
      }
    }
    solids.push({ ring, top: yt, ridge });
  }
  const meshes: THREE.Mesh[] = [];
  const add = (gb: GeoBuf, m: THREE.Material) => { const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.castShadow = true; me.receiveShadow = true; meshes.push(me); } };
  add(wallsH, mats.wallHouse); if (!low) add(wallsB, mats.wallBuilding); add(roofF, mats.roofFlat); if (!low) add(roofT, mats.roofTile);
  add(detail, mats.detail);
  if (meshes.length && detail.idx.length) meshes[meshes.length - 1].userData.near = 1;
  return { meshes, solids };
}

/** Techo a cuatro aguas sobre un cuadrilátero. Devuelve la altura de cumbrera (0 si no aplica). */
function hipRoof(ring: number[], y: number, gb: GeoBuf, col: THREE.Color): number {
  const P = [0, 1, 2, 3].map((i) => new THREE.Vector3(ring[i * 2], y, ring[i * 2 + 1]));
  // si el lado 0-1 es corto, rotamos para que 0-1 sea largo
  if (P[0].distanceTo(P[1]) < P[1].distanceTo(P[2])) P.push(P.shift()!);
  const L = (P[0].distanceTo(P[1]) + P[2].distanceTo(P[3])) / 2;
  const W = (P[1].distanceTo(P[2]) + P[3].distanceTo(P[0])) / 2;
  if (W < 3 || W > 18) return 0;
  // overhang leve
  const c = P.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(0.25);
  for (const p of P) { const d = p.clone().sub(c); d.y = 0; p.addScaledVector(d.normalize(), 0.45); }
  const rh = W * 0.36;
  const u = P[1].clone().sub(P[0]); u.y = 0; u.normalize();
  const half = Math.max(0, L / 2 - W / 2);
  const r0 = c.clone().addScaledVector(u, -half); r0.y = y + rh;
  const r1 = c.clone().addScaledVector(u, half); r1.y = y + rh;
  const face = (pts: THREE.Vector3[]) => {
    const nrm = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize();
    if (nrm.y < 0) { pts.reverse(); nrm.negate(); }
    const e = new THREE.Vector3().subVectors(pts[1], pts[0]).setY(0).normalize();
    const base = gb.pos.length / 3;
    for (const p of pts) {
      const uu = (p.x * e.x + p.z * e.z) / 3, vv = (p.y - y) * 1.7 / 3;
      gb.vert(p.x, p.y, p.z, nrm.x, nrm.y, nrm.z, uu, vv, col, 0.92 + 0.08 * nrm.y);
    }
    for (let k = 1; k + 1 < pts.length; k++) gb.idx.push(base, base + k, base + k + 1);
  };
  face([P[0], P[1], r1, r0]);
  face([P[1], P[2], r1]);
  face([P[2], P[3], r0, r1]);
  face([P[3], P[0], r0]);
  return rh;
}

// ------------------ calles ------------------
const SIDEWALK_KINDS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'trunk']);
const MARKED = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']);
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'track']);

function ribbon(gb: GeoBuf, pts: number[], width: number, lift: number, ground: (x: number, z: number) => number, col: THREE.Color, vScale: number) {
  // subdividir a <= 6 m para seguir el terreno
  const P: [number, number][] = [];
  for (let i = 0; i + 3 < pts.length + 2 && i + 1 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1];
    P.push([ax, az]);
    if (i + 3 < pts.length) {
      const bx = pts[i + 2], bz = pts[i + 3];
      const L = Math.hypot(bx - ax, bz - az); const k = Math.floor(L / 6);
      for (let s = 1; s <= k; s++) { const t = s / (k + 1); P.push([ax + (bx - ax) * t, az + (bz - az) * t]); }
    }
  }
  if (P.length < 2) return;
  let v = 0;
  const base = gb.pos.length / 3;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    // miter
    let scale = 1;
    if (i > 0 && i < P.length - 1) {
      const d1x = p[0] - a[0], d1z = p[1] - a[1], l1 = Math.hypot(d1x, d1z) || 1;
      const cos = (d1x / l1) * dx + (d1z / l1) * dz; scale = Math.min(2, 1 / Math.max(0.5, Math.sqrt((1 + cos) / 2)));
    }
    const nx = -dz * width / 2 * scale, nz = dx * width / 2 * scale;
    if (i > 0) v += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) / vScale;
    const yl = ground(p[0] + nx, p[1] + nz) + lift, yr = ground(p[0] - nx, p[1] - nz) + lift;
    gb.vert(p[0] + nx, yl, p[1] + nz, 0, 1, 0, 0, v, col);
    gb.vert(p[0] - nx, yr, p[1] - nz, 0, 1, 0, 1, v, col);
  }
  for (let i = 0; i + 1 < P.length; i++) {
    const a = base + i * 2;
    gb.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}

export function buildRoads(roads: number[][], kinds: string[], ground: (x: number, z: number) => number, mats: Materials, sidewalks: boolean, low = false) {
  const asph = new GeoBuf(), side = new GeoBuf(), foot = new GeoBuf();
  // 'low': todo en un solo mesh con colores por vértice (orden de dibujo = orden de índices)
  const marked = low ? asph : new GeoBuf(), rail = low ? side : new GeoBuf();
  const W = new THREE.Color(1, 1, 1);
  const C = low ? { side: new THREE.Color('#c4bdb0'), foot: new THREE.Color('#cdbb9c'), rail: new THREE.Color('#857868'), asph: new THREE.Color('#77766f') } : { side: W, foot: W, rail: W, asph: W };
  const footBuf = low ? side : foot;
  for (const r of roads) {
    const kind = kinds[r[0]], w = r[1], pts = r.slice(2);
    if (kind === 'rail' || kind === 'light_rail') ribbon(rail, pts, 3.2, 0.3, ground, C.rail, 6);
    else if (FOOT.has(kind)) ribbon(footBuf, pts, Math.max(1.4, w), 0.16, ground, C.foot, 4);
    else if (kind === 'pedestrian') ribbon(side, pts, w, 0.22, ground, C.side, 4);
    else if (sidewalks && SIDEWALK_KINDS.has(kind)) ribbon(side, pts, w + 5.5, 0.2, ground, C.side, 4);
  }
  for (const r of roads) {
    const kind = kinds[r[0]], w = r[1], pts = r.slice(2);
    if (kind === 'rail' || kind === 'light_rail' || FOOT.has(kind) || kind === 'pedestrian') continue;
    ribbon(MARKED.has(kind) ? marked : asph, pts, w, 0.24, ground, C.asph, 12);
  }
  const meshes: THREE.Mesh[] = [];
  const add = (gb: GeoBuf, m: THREE.Material, order: number) => { const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.receiveShadow = !low; me.renderOrder = order; meshes.push(me); } };
  if (low) {
    // un solo mesh: veredas primero, asfalto después
    const merged = new GeoBuf();
    for (const gb of [side, asph]) { const base = merged.pos.length / 3; merged.pos.push(...gb.pos); merged.nor.push(...gb.nor); merged.uv.push(...gb.uv); merged.col.push(...gb.col); for (const i of gb.idx) merged.idx.push(i + base); }
    add(merged, mats.roadLow, 2);
  } else {
    add(foot, mats.path, 2); add(side, mats.sidewalk, 2); add(rail, mats.rail, 3); add(asph, mats.asphalt, 3); add(marked, mats.asphaltMarked, 4);
  }
  return meshes;
}

/** Pasto de plazas/parques, canchas y piso de plazas secas (se muestran solo a baja altura). */
export function buildGreens(polys: number[][], ground: (x: number, z: number) => number, mats: Materials, low = false) {
  const grass = new GeoBuf(), paving = low ? grass : new GeoBuf();
  const cols = low ? [new THREE.Color('#6f9a45'), new THREE.Color('#7fae52'), new THREE.Color('#c9c2b4')] : [new THREE.Color(1, 1, 1), new THREE.Color('#d8ffd0'), new THREE.Color(1, 1, 1)];
  for (const p of polys) {
    const kind = p[0], ring = p.slice(1); const n = ring.length / 2; if (n < 3) continue;
    const gb = kind === 2 ? paving : grass;
    const contour: THREE.Vector2[] = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
    const base = gb.pos.length / 3;
    for (const v of contour) gb.vert(v.x, ground(v.x, v.y) + 0.1, v.y, 0, 1, 0, v.x / 3, v.y / 3, cols[kind] ?? cols[0]);
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const cr = (contour[b].y - contour[a].y) * (contour[d].x - contour[a].x) - (contour[b].x - contour[a].x) * (contour[d].y - contour[a].y);
      if (cr > 0) gb.idx.push(base + a, base + b, base + d); else gb.idx.push(base + a, base + d, base + b);
    }
  }
  const meshes: THREE.Mesh[] = [];
  for (const [gb, m] of (low ? [[grass, mats.greenLow]] : [[grass, mats.grass], [paving, mats.paving]]) as [GeoBuf, THREE.Material][]) {
    const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.renderOrder = 1; me.receiveShadow = !low; meshes.push(me); }
  }
  return meshes;
}

export function buildSmallWater(polys: number[][], ground: (x: number, z: number) => number, mats: Materials) {
  const pool = new GeoBuf(), pond = new GeoBuf();
  const c = new THREE.Color(1, 1, 1);
  for (const p of polys) {
    const kind = p[0], ring = p.slice(1); const n = ring.length / 2; if (n < 3) continue;
    let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += ring[i * 2]; cz += ring[i * 2 + 1]; }
    const y = ground(cx / n, cz / n) + (kind === 1 ? 0.12 : 0.1);
    const contour: THREE.Vector2[] = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
    const gb = kind === 1 ? pool : pond;
    const base = gb.pos.length / 3;
    for (const v of contour) gb.vert(v.x, y, v.y, 0, 1, 0, v.x / 4, v.y / 4, c);
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const cr = (contour[b].y - contour[a].y) * (contour[d].x - contour[a].x) - (contour[b].x - contour[a].x) * (contour[d].y - contour[a].y);
      if (cr > 0) gb.idx.push(base + a, base + b, base + d); else gb.idx.push(base + a, base + d, base + b);
    }
  }
  const meshes: THREE.Mesh[] = [];
  for (const [gb, m] of [[pool, mats.pool], [pond, mats.pond]] as const) { const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.renderOrder = 4; me.receiveShadow = true; meshes.push(me); } }
  return meshes;
}

// ------------------ árboles ------------------
let crownHi: THREE.BufferGeometry | null = null, crownLo: THREE.BufferGeometry | null = null, coneGeo: THREE.BufferGeometry | null = null, trunkGeo: THREE.BufferGeometry | null = null;

function blobCrown(detail: number, lobes: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let seed = 7;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < lobes; k++) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const ang = (k / lobes) * Math.PI * 2 + r();
    const rad = k === 0 ? 0 : 0.2 + r() * 0.08;
    const s = k === 0 ? 0.5 : 0.36 + r() * 0.08;
    const ly = k === 0 ? 0.52 : 0.4 + r() * 0.15; // altura del lóbulo (una vez por lóbulo)
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const nz = 1 + 0.06 * Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 - y * 2.1);
      pos.setXYZ(i, x * s * nz + Math.cos(ang) * rad, y * s * 0.9 * nz + ly, z * s * nz + Math.sin(ang) * rad);
    }
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  // fusionar
  let count = 0; for (const p of parts) count += p.attributes.position.count;
  const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), col = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    const pp = p.attributes.position as THREE.BufferAttribute, uu = p.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++, o++) {
      pos.set([pp.getX(i), pp.getY(i), pp.getZ(i)], o * 3);
      uv.set([uu.getX(i) * 2, uu.getY(i) * 2], o * 2);
      const ao = 0.55 + 0.45 * Math.min(1, Math.max(0, pp.getY(i)));
      col.set([ao, ao, ao], o * 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // normales "esféricas" suavizadas (copa más volumétrica)
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) {
    const v = new THREE.Vector3(pos[i * 3], pos[i * 3 + 1] - 0.45, pos[i * 3 + 2]).normalize();
    const n = new THREE.Vector3(nrm.getX(i), nrm.getY(i), nrm.getZ(i)).lerp(v, 0.6).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

function treeGeos() {
  if (!crownHi) {
    crownHi = blobCrown(1, 3);
    crownLo = blobCrown(0, 1);
    const cone = new THREE.ConeGeometry(0.5, 1, 7, 3); cone.translate(0, 0.5, 0);
    const cc = new Float32Array(cone.attributes.position.count * 3);
    for (let i = 0; i < cone.attributes.position.count; i++) { const a = 0.6 + 0.4 * cone.attributes.position.getY(i); cc.set([a, a, a], i * 3); }
    cone.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    coneGeo = cone;
    const t = new THREE.CylinderGeometry(0.35, 0.5, 1, 6, 1, true); t.translate(0, 0.5, 0);
    trunkGeo = t;
  }
  return { crownHi: crownHi!, crownLo: crownLo!, cone: coneGeo!, trunk: trunkGeo! };
}

const SPECIES_COL = [
  ['#5e8f34', '#6b9a3c', '#4f8030', '#77a245', '#5a8a3a'],   // latifoliadas
  ['#4c7a2e', '#557f33', '#4a752f'],                          // tipas/ombúes
  ['#9a8cc8', '#a597d0', '#8e84bd'],                          // jacarandá en flor (diciembre)
  ['#3d6a35', '#46703a'],                                     // coníferas
  ['#6f9a40'],                                                // palmeras
];

/** Tamaño de copa (ancho, alto) en metros; compartido con la grilla de alturas de copas. */
export function crownSize(h: number, sp: number, trunkH: number, r2: number) {
  const cw = sp === 4 ? h * 0.4 : h * (0.45 + r2 * 0.18) * (sp === 1 ? 1.12 : 1);
  const ch = sp === 4 ? h * 0.3 : (h - trunkH) * 1.12;
  return { cw, ch };
}
export function treeTrunkH(h: number, sp: number, x: number, z: number) { const r = hash(x, z); return sp === 3 ? h * 0.2 : sp === 4 ? h * 0.85 : h * (0.3 + r * 0.12); }
export function treeHash(x: number, z: number) { return hash(z, x); }

/** Geometría de copa detallada (para la malla global de árboles cercanos). */
export function crownHiGeometry() { return treeGeos().crownHi; }

export interface TreeSet { group: THREE.Group; hi: THREE.InstancedMesh[]; lo: THREE.InstancedMesh[]; }

export function buildTrees(t: number[], ground: (x: number, z: number) => number, mats: Materials, keepEvery: number, shadows: boolean): TreeSet | null {
  const n = Math.floor(t.length / 4);
  if (!n) return null;
  const G = treeGeos();
  const idxs: number[] = [];
  for (let i = 0; i < n; i++) if (keepEvery <= 1 || i % keepEvery === 0 || t[i * 4 + 2] > 13) idxs.push(i);
  const blobs = idxs.filter((i) => t[i * 4 + 3] !== 3), cones = idxs.filter((i) => t[i * 4 + 3] === 3);
  const group = new THREE.Group();
  const trunks = new THREE.InstancedMesh(G.trunk, mats.trunk, idxs.length);
  const hi = new THREE.InstancedMesh(G.crownHi, mats.crown, blobs.length);
  const lo = new THREE.InstancedMesh(G.crownLo, mats.crown, blobs.length);
  const cn = new THREE.InstancedMesh(G.cone, mats.crown, cones.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  const Y = new THREE.Vector3(0, 1, 0);
  let bi = 0, ci = 0;
  idxs.forEach((i, k) => {
    const x = t[i * 4], z = t[i * 4 + 1], h = t[i * 4 + 2], sp = t[i * 4 + 3];
    const r = hash(x, z), r2 = hash(z, x);
    const y = ground(x, z);
    const trunkH = treeTrunkH(h, sp, x, z);
    const trunkR = sp === 4 ? 0.2 : 0.07 + h * 0.011;
    q.setFromAxisAngle(Y, r * 6.283);
    m.compose(p.set(x, y - 0.3, z), q, s.set(trunkR / 0.5, trunkH + 0.8, trunkR / 0.5));
    trunks.setMatrixAt(k, m);
    const pal = SPECIES_COL[sp] ?? SPECIES_COL[0];
    c.set(pal[Math.floor(r2 * pal.length)]).offsetHSL((r - 0.5) * 0.03, (r2 - 0.5) * 0.1, (r - 0.5) * 0.08);
    if (sp === 3) {
      m.compose(p.set(x, y + trunkH, z), q, s.set(h * 0.38, h - trunkH + 0.5, h * 0.38));
      cn.setMatrixAt(ci, m); cn.setColorAt(ci, c); ci++;
    } else {
      const { cw, ch } = crownSize(h, sp, trunkH, r2);
      m.compose(p.set(x, y + trunkH - ch * 0.12, z), q, s.set(cw, ch, cw * (0.85 + r * 0.3)));
      hi.setMatrixAt(bi, m); lo.setMatrixAt(bi, m); hi.setColorAt(bi, c); lo.setColorAt(bi, c); bi++;
    }
  });
  for (const im of [trunks, hi, lo, cn]) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = shadows; im.receiveShadow = false;
    // 'hi' no se dibuja por chunk: es el depósito de matrices para la malla global de copas detalladas cercanas
    if (im.count && im !== hi) group.add(im);
  }
  return { group, hi: [hi, trunks], lo: [lo] };
}
