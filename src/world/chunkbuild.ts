// Construcción de geometrías por chunk: edificios (fusionados), calles, agua chica y árboles instanciados.
import * as THREE from 'three';
import type { BuildingRec, ChunkData } from './data';
import { PLAIN_ROOF_UV, PLAIN_WALL_UV } from './textures';

export interface Materials {
  wallHouse: THREE.Material; wallBuilding: THREE.Material; roofFlat: THREE.Material; roofTile: THREE.Material;
  asphalt: THREE.Material; asphaltMarked: THREE.Material; sidewalk: THREE.Material; path: THREE.Material; rail: THREE.Material;
  pool: THREE.Material; pond: THREE.Material; detail: THREE.Material; roadLow: THREE.Material; grass: THREE.Material; paving: THREE.Material; greenLow: THREE.Material;
  trunk: THREE.Material; crown: THREE.Material;
}

const hash = (a: number, b: number) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };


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

type P2 = [number, number];

// Paletas de San Isidro: casas blancas, crema, ocre claro, ladrillo visto; tejas rojas/anaranjadas, algo de pizarra.
const HOUSE_WALLS = ['#f4f1ea', '#f1ead9', '#efe3c6', '#ead7b0', '#f3efe6', '#e7d3b5', '#f2dcc8', '#ece6d6', '#f0e6c0', '#dfe0d8'];
const BRICK = ['#a65a3f', '#b0654a', '#9a5039', '#b87358'];
const TILE = ['#b4502e', '#c2623a', '#a8472c', '#c97446', '#9c4630', '#b85a36', '#d0804e'];
const SLATE = ['#5b6066', '#4f565c', '#6a6a68'];
const SHUTTERS = ['#2f5d43', '#4a3326', '#f2f0ea', '#2c4b66', '#6b4a32', '#3d5a3a'];
const PLASTER = ['#efe6d4', '#e9c9a6', '#e4b79a', '#f2efe8', '#ece0b8', '#d9d2c6', '#e8d7c3', '#cfc4b0'];
const INDUSTRIAL = ['#c9c5bc', '#b8b4ab', '#d2cec4', '#a9aba6'];
const AWNINGS = ['#b3322b', '#2d6a3e', '#2b4f86', '#c8862a', '#5a3b6b', '#3b3b3b'];

class Emit {
  constructor(public b: GeoBuf) {}
  /** Polígono plano convexo con la normal hacia `want` (se corrige el orden si hace falta). */
  poly(pts: THREE.Vector3[], want: THREE.Vector3, c: THREE.Color, uv: ((p: THREE.Vector3) => [number, number]) | [number, number], k = 1) {
    const n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0]));
    if (n.lengthSq() < 1e-10) return;
    n.normalize();
    const flip = n.dot(want) < 0; if (flip) n.negate();
    const base = this.b.pos.length / 3;
    for (const p of pts) { const t = typeof uv === 'function' ? uv(p) : uv; this.b.vert(p.x, p.y, p.z, n.x, n.y, n.z, t[0], t[1], c, k); }
    for (let i = 1; i + 1 < pts.length; i++) { if (flip) this.b.idx.push(base, base + i + 1, base + i); else this.b.idx.push(base, base + i, base + i + 1); }
  }
  /** Rectángulo vertical sobre una pared (a→b), centrado en `along` (m desde a), de ancho w, entre y0 e y1, separado `out` m. */
  wallRect(ax: number, az: number, ux: number, uz: number, nx: number, nz: number, along: number, w: number, y0: number, y1: number, out: number, c: THREE.Color, uv: [number, number] = [0, 0]) {
    const px = ax + ux * along + nx * out, pz = az + uz * along + nz * out;
    const V = (s: number, y: number) => new THREE.Vector3(px + ux * s, y, pz + uz * s);
    this.poly([V(-w / 2, y0), V(w / 2, y0), V(w / 2, y1), V(-w / 2, y1)], new THREE.Vector3(nx, 0, nz), c, uv);
  }
  /** Pared con degradé vertical (más oscura abajo) y matiz propio: revoque que no se ve blanco plano. */
  wallGrad(ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, y1: number, c: THREE.Color, uv: [number, number], kTop: number, kBot: number) {
    const base = this.b.pos.length / 3;
    this.b.vert(ax, y0, az, nx, 0, nz, uv[0], uv[1], c, kBot); this.b.vert(bx, y0, bz, nx, 0, nz, uv[0], uv[1], c, kBot);
    this.b.vert(bx, y1, bz, nx, 0, nz, uv[0], uv[1], c, kTop); this.b.vert(ax, y1, az, nx, 0, nz, uv[0], uv[1], c, kTop);
    // (b-a) x up = (-dz, 0, dx): coincide con n si la pared está bien orientada
    if (-(bz - az) * nx + (bx - ax) * nz > 0) this.b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  box(cx: number, cz: number, ux: number, uz: number, hw: number, hd: number, y0: number, y1: number, c: THREE.Color, uv: [number, number], top = true) {
    const vx = -uz, vz = ux;
    const C = (a: number, b: number, y: number) => new THREE.Vector3(cx + ux * a + vx * b, y, cz + uz * a + vz * b);
    const sides: [number, number, number, number][] = [[-hw, -hd, hw, -hd], [hw, -hd, hw, hd], [hw, hd, -hw, hd], [-hw, hd, -hw, -hd]];
    for (const [a0, b0, a1, b1] of sides) {
      const mx = (a0 + a1) / 2, mb = (b0 + b1) / 2;
      const want = new THREE.Vector3(ux * mx + vx * mb, 0, uz * mx + vz * mb);
      this.poly([C(a0, b0, y0), C(a1, b1, y0), C(a1, b1, y1), C(a0, b0, y1)], want, c, uv);
    }
    if (top) this.poly([C(-hw, -hd, y1), C(hw, -hd, y1), C(hw, hd, y1), C(-hw, hd, y1)], new THREE.Vector3(0, 1, 0), c, uv);
  }
}

/** Rectángulo de área mínima que contiene el polígono (calibres rotantes sobre las aristas). */
function minRect(pts: P2[]) {
  let best = { area: Infinity, c: [0, 0] as P2, u: [1, 0] as P2, hu: 0, hv: 0 };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.3) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pts) { const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      best = { area, c: [cu * ux - cv * uz, cu * uz + cv * ux], u: [ux, uz], hu: (u1 - u0) / 2, hv: (v1 - v0) / 2 };
    }
  }
  return best;
}
function polyArea(pts: P2[]) { let A = 0; for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; A += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1]; } return A / 2; }

/**
 * Construye los edificios del chunk: casas con techo inclinado (tejas/pizarra), ventanas con marco y postigos, puerta,
 * chimenea, cerco vivo; departamentos con balcones y terraza; comercios con vidriera y toldo. Fusionado en 3 mallas:
 * paredes (1 material, textura de departamentos; las casas usan una UV lisa), techos (tejas en gris + color por vértice)
 * y detalle cercano (ventanas, puertas, toldos, cercos; solo vértice).
 */
/** Emisor que no emite (para pasadas que no necesitan esa capa). */
class NoEmit extends Emit {
  constructor() { super(new GeoBuf()); }
  override poly() { /* nada */ }
  override wallRect() { /* nada */ }
  override wallGrad() { /* nada */ }
  override box() { /* nada */ }
}
const NO_EMIT = new NoEmit();

/**
 * opts.cell: pasada de DETALLE de una sola celda de 125 m (clave "ix_iz"): solo los edificios de esa celda y solo
 * sus mallas de detalle (se construyen a pedido cerca de la cámara y se sueltan lejos: miles de ventanas y rejas).
 * Sin opts.cell: paredes, techos, sólidos y cercos, sin detalle; devuelve las celdas que tienen edificios.
 */
export function buildBuildings(recs: BuildingRec[], ground: (x: number, z: number) => number, mats: Materials, exclude: (x: number, z: number) => boolean, low = false, opts: { cell?: string } = {}) {
  const only = opts.cell;
  const walls: Emit = only ? NO_EMIT : new Emit(new GeoBuf()), roofs: Emit = only ? NO_EMIT : new Emit(new GeoBuf());
  const cellList = new Map<string, { cx: number; cz: number }>();
  // detalle cercano en celdas de 125 m: se muestra solo alrededor de la cámara (miles de ventanas por chunk)
  // detalle cercano en celdas de 125 m: completo (igual en las dos calidades) cerca de la cámara; en 'low', además,
  // una versión mínima (vidrios, puertas, zócalo, vidrieras) para la media distancia
  const DC = 125, detCells = new Map<string, { e: Emit; f: Emit | null; cx: number; cz: number }>();
  let det: Emit = NO_EMIT, detF: Emit | null = null;
  const fences: { x: number; z: number; hx: number; hz: number; yaw: number; top: number }[] = [];
  const solids: BuiltBuilding[] = [];
  const WUV = PLAIN_WALL_UV, RUV = PLAIN_ROOF_UV;
  const cWall = new THREE.Color(), cRoof = new THREE.Color(), cTmp = new THREE.Color(), cTrim = new THREE.Color('#f4f2ec');
  const cGlass = new THREE.Color('#2e3b48'), cDoor = new THREE.Color(), cShut = new THREE.Color(), cDark = new THREE.Color('#3a3a38');
  const UP = new THREE.Vector3(0, 1, 0);

  const windowAt = (ax: number, az: number, ux: number, uz: number, nx: number, nz: number, along: number, y: number, w: number, hgt: number, shutters: boolean) => {
    det.wallRect(ax, az, ux, uz, nx, nz, along, w + 0.24, y - 0.12, y + hgt + 0.12, 0.03, cTrim);
    det.wallRect(ax, az, ux, uz, nx, nz, along, w, y, y + hgt, 0.05, cGlass);
    detF?.wallRect(ax, az, ux, uz, nx, nz, along, w, y, y + hgt, 0.05, cGlass);
    if (shutters) {
      det.wallRect(ax, az, ux, uz, nx, nz, along - w / 2 - 0.12 - w / 4, w / 2, y - 0.05, y + hgt + 0.05, 0.04, cShut);
      det.wallRect(ax, az, ux, uz, nx, nz, along + w / 2 + 0.12 + w / 4, w / 2, y - 0.05, y + hgt + 0.05, 0.04, cShut);
    }
  };

  /** Ventanas a lo largo de una pared (y puerta si es el frente). */
  const facade = (a: P2, b: P2, n: P2, g0: number, floors: number, front: boolean, r: number, garage: boolean) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 2.2) return;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    if (garage) { // portón de garaje
      det.wallRect(a[0], a[1], ux, uz, n[0], n[1], L / 2, Math.min(2.8, L - 0.6), g0, g0 + 2.2, 0.04, cTmp.set(r < 0.5 ? '#ecebe6' : '#6b4b33'));
      detF?.wallRect(a[0], a[1], ux, uz, n[0], n[1], L / 2, Math.min(2.8, L - 0.6), g0, g0 + 2.2, 0.04, cTmp);
      return;
    }
    const slots = Math.max(1, Math.min(4, Math.floor(L / 2.7)));
    const doorSlot = front ? Math.min(slots - 1, Math.floor(r * slots)) : -1;
    for (let f = 0; f < floors; f++) {
      const y = g0 + 1.05 + f * 2.75;
      for (let k = 0; k < slots; k++) {
        const along = (k + 0.5) * (L / slots);
        if (f === 0 && k === doorSlot) {
          det.wallRect(a[0], a[1], ux, uz, n[0], n[1], along, 1.25, g0 - 0.1, g0 + 2.3, 0.03, cTrim);
          det.wallRect(a[0], a[1], ux, uz, n[0], n[1], along, 0.95, g0 + 0.15, g0 + 2.15, 0.05, cDoor);
          detF?.wallRect(a[0], a[1], ux, uz, n[0], n[1], along, 0.95, g0 + 0.15, g0 + 2.15, 0.05, cDoor);
          // escalón
          const px = a[0] + ux * along + n[0] * 0.45, pz = a[1] + uz * along + n[1] * 0.45;
          det.box(px, pz, ux, uz, 0.85, 0.42, g0 - 0.3, g0 + 0.16, cTmp.set('#c9c3b8'), [0, 0]);
          continue;
        }
        windowAt(a[0], a[1], ux, uz, n[0], n[1], along, y, slots === 1 ? 1.6 : 1.4, 1.05, true);
      }
    }
  };

  /** Techo a 4 aguas (hip) o a 2 aguas (gable) sobre un rectángulo (c, u, hu, hv) a la altura y. Devuelve la altura de cumbrera. */
  const pitched = (c: P2, u: P2, hu: number, hv: number, y: number, hip: boolean, col: THREE.Color, wallCol: THREE.Color, chimney: boolean, rr: number, forced = false) => {
    // cumbrera a lo largo de u (si no es forzada, u = eje largo)
    let ux = u[0], uz = u[1];
    if (hv > hu && !forced) { const t = hu; hu = hv; hv = t; const ox = ux; ux = -uz; uz = ox; }
    const vx = -uz, vz = ux, o = 0.45;
    const rh = Math.min(4.2, hv * (hip ? 0.72 : 0.78));
    const P = (a: number, b: number, yy: number) => new THREE.Vector3(c[0] + ux * a + vx * b, yy, c[1] + uz * a + vz * b);
    const A = hu + o, B = hv + o, yE = y - o * (rh / hv) * 0.9;
    const half = hip ? Math.max(0, hu - hv) : A;
    const r0 = P(-half, 0, y + rh), r1 = P(half, 0, y + rh);
    const ruv = (p: THREE.Vector3): [number, number] => [(p.x * ux + p.z * uz) / 3.2, ((p.x * vx + p.z * vz) * 0 + p.y * 1.4) / 3.2];
    const sideUv = (p: THREE.Vector3): [number, number] => [(p.x * ux + p.z * uz) / 3.2, (Math.abs((p.x - c[0]) * vx + (p.z - c[1]) * vz)) / 2.6];
    roofs.poly([P(-A, -B, yE), P(A, -B, yE), r1, r0], new THREE.Vector3(vx, 3, vz).multiplyScalar(-1).setY(3), col, sideUv, 0.95);
    roofs.poly([P(A, B, yE), P(-A, B, yE), r0, r1], new THREE.Vector3(vx, 3, vz).setY(3), col, sideUv, 1.0);
    void ruv;
    if (hip) {
      const endUv = (p: THREE.Vector3): [number, number] => [(p.x * vx + p.z * vz) / 3.2, Math.abs((p.x - c[0]) * ux + (p.z - c[1]) * uz) / 2.6];
      roofs.poly([P(A, -B, yE), P(A, B, yE), r1], new THREE.Vector3(ux, 2, uz), col, endUv, 0.9);
      roofs.poly([P(-A, B, yE), P(-A, -B, yE), r0], new THREE.Vector3(-ux, 2, -uz), col, endUv, 0.9);
    } else {
      // hastiales del color de la pared
      walls.poly([P(hu, -hv, y), P(hu, hv, y), P(hu, 0, y + rh - 0.05)], new THREE.Vector3(ux, 0, uz), wallCol, WUV);
      walls.poly([P(-hu, hv, y), P(-hu, -hv, y), P(-hu, 0, y + rh - 0.05)], new THREE.Vector3(-ux, 0, -uz), wallCol, WUV);
    }
    if (chimney) {
      const s = (rr - 0.5) * hu * 1.2, side = rr < 0.5 ? -1 : 1, off = side * hv * 0.35;
      const p = P(s, off, 0);
      const yTop = y + rh + 0.7, yBot = y + rh * (1 - Math.abs(off) / B) - 0.3;
      walls.box(p.x, p.z, ux, uz, 0.38, 0.38, yBot, yTop, cTmp.copy(BRICKC).multiplyScalar(0.9), WUV);
    }
    return rh;
  };

  const BRICKC = new THREE.Color(BRICK[0]);
  for (const rec of recs) {
    const h = rec[0], minH = rec[1], kind = rec[2], flags = rec[3];
    const raw = rec.slice(4);
    const n = raw.length / 2;
    if (n < 3) continue;
    let pts: P2[] = []; for (let i = 0; i < n; i++) pts.push([raw[i * 2], raw[i * 2 + 1]]);
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= n; cz /= n;
    if (exclude(cx, cz)) continue;
    {
      const ix = Math.floor(cx / DC), iz = Math.floor(cz / DC), k = ix + '_' + iz;
      if (!only) { if (!cellList.has(k)) cellList.set(k, { cx: (ix + 0.5) * DC, cz: (iz + 0.5) * DC }); }
      else {
        if (k !== only) continue;
        let cell = detCells.get(k); if (!cell) detCells.set(k, (cell = { e: new Emit(new GeoBuf()), f: low ? new Emit(new GeoBuf()) : null, cx: (ix + 0.5) * DC, cz: (iz + 0.5) * DC }));
        det = cell.e; detF = cell.f;
      }
    }
    const r1 = hash(cx, cz), r2 = hash(cz, cx), r3 = hash(cx * 1.7, cz * 0.3), r4 = hash(cz * 2.1 + 3, cx);
    const procFront = (flags & 2) !== 0 && n === 4;
    const annex = (flags & 4) !== 0;
    const garden = (flags >> 8) & 31;
    const g0 = ground(cx, cz);
    let gmin = g0; for (const p of pts) gmin = Math.min(gmin, ground(p[0], p[1]));
    const yb = minH > 0 ? g0 + minH : gmin - 1.0;
    const isHouse = kind === 0 || (kind === 5 && h < 4);
    // frente de las huellas procedurales (lado 0-1) antes de normalizar la orientación
    let procN: P2 | null = null;
    if (procFront) { const [a, , , d] = pts; const D = Math.hypot(d[0] - a[0], d[1] - a[1]) || 1; procN = [-(d[0] - a[0]) / D, -(d[1] - a[1]) / D]; }
    // orientación de la huella: área negativa => normal izquierda (−dz, dx) hacia afuera
    if (polyArea(pts) > 0 && !procFront) pts = pts.reverse();

    if (isHouse) {
      // ---------------- casa ----------------
      const floors = h < 4.3 ? 1 : h < 7.6 ? 2 : 3;
      const yt = g0 + h;
      const brick = r1 < 0.2, bicolor = !brick && floors >= 2 && r1 > 0.86;
      cWall.set(brick ? BRICK[Math.floor(r2 * BRICK.length)] : HOUSE_WALLS[Math.floor(r2 * HOUSE_WALLS.length)]);
      const slate = r3 < 0.14;
      cRoof.set(slate ? SLATE[Math.floor(r4 * SLATE.length)] : TILE[Math.floor(r4 * TILE.length)]).offsetHSL(0, (r2 - 0.5) * 0.08, (r1 - 0.5) * 0.06);
      cShut.set(SHUTTERS[Math.floor(r3 * 7919 % 1 * SHUTTERS.length)]);
      cDoor.set(r2 < 0.6 ? '#5a3a24' : r2 < 0.8 ? '#2f4a3a' : '#f1eee6');
      // rectángulo de la casa: la huella procedural ya lo es; las de OSM, si se parecen a un rectángulo, se regularizan
      let rect: { c: P2; u: P2; hu: number; hv: number } | null = null;
      let front: P2 | null = null; // normal del frente
      let ring = pts;
      if (procFront) {
        const [a, b, , d] = pts;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), D = Math.hypot(d[0] - a[0], d[1] - a[1]);
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
        const toBack: P2 = [(d[0] - a[0]) / D, (d[1] - a[1]) / D];
        rect = { c: [cx, cz], u: [ux, uz], hu: L / 2, hv: D / 2 };
        front = [-toBack[0], -toBack[1]];
        // orden con área negativa para las paredes
        ring = polyArea(pts) > 0 ? pts.slice().reverse() : pts;
      } else {
        const mr = minRect(pts);
        const ratio = Math.abs(polyArea(pts)) / Math.max(1, mr.area);
        if (mr.hu > 1.2 && mr.hv > 1.2 && Math.max(mr.hu, mr.hv) < 22) {
          rect = { c: mr.c, u: mr.u, hu: mr.hu, hv: mr.hv };
          if (ratio > 0.72) {
            const [ux, uz] = mr.u, vx = -uz, vz = ux;
            const C = (a: number, b: number): P2 => [mr.c[0] + ux * a + vx * b, mr.c[1] + uz * a + vz * b];
            ring = [C(-mr.hu, -mr.hv), C(mr.hu, -mr.hv), C(mr.hu, mr.hv), C(-mr.hu, mr.hv)];
            if (polyArea(ring) > 0) ring.reverse();
          }
          // frente: un lado largo, al azar
          const long: P2 = mr.hu >= mr.hv ? [-mr.u[1], mr.u[0]] : [mr.u[0], mr.u[1]];
          front = r3 < 0.5 ? long : [-long[0], -long[1]];
        }
      }
      // paredes (con zócalo oscuro y planta baja de ladrillo en las bicolor)
      const nn = ring.length;
      for (let i = 0; i < nn; i++) {
        const a = ring[i], b = ring[(i + 1) % nn];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
        const mid = L / 2;
        const kw = 0.95 + 0.08 * hash(a[0], b[1]);
        if (bicolor) {
          walls.wallGrad(a[0], a[1], b[0], b[1], nx, nz, yb, g0 + 2.75, cTmp.set(BRICK[Math.floor(r3 * BRICK.length)]), WUV, kw, kw * 0.85);
          walls.wallGrad(a[0], a[1], b[0], b[1], nx, nz, g0 + 2.75, yt, cWall, WUV, kw, kw * 0.93);
        } else walls.wallGrad(a[0], a[1], b[0], b[1], nx, nz, yb, yt, cWall, WUV, kw, kw * 0.84);
        if (minH <= 0) {
          // zócalo y cornisa de otro color
          det.wallRect(a[0], a[1], ux, uz, nx, nz, mid, L + 0.04, yb, g0 + 0.5, 0.03, cTmp.copy(cWall).multiplyScalar(brick ? 0.72 : 0.62));
          detF?.wallRect(a[0], a[1], ux, uz, nx, nz, mid, L + 0.04, yb, g0 + 0.5, 0.03, cTmp);
          det.wallRect(a[0], a[1], ux, uz, nx, nz, mid, L + 0.1, yt - 0.28, yt, 0.06, brick ? cTrim : cTmp.copy(cWall).multiplyScalar(0.8));
        }
        // ventanas / puerta / portón
        const isFront = !!front && nx * front[0] + nz * front[1] > 0.7;
        facade(a, b, [nx, nz], g0, annex ? 1 : floors, isFront, r2, annex && isFront && r4 < 0.75);
      }
      // techo
      let ridge = 0;
      if (annex && !(flags & 1)) {
        // ala/garaje con terraza: losa + pretil
        roofs.poly(ring.map((p) => new THREE.Vector3(p[0], yt, p[1])), UP, cTmp.set('#bdb7ad'), RUV);
        for (let i = 0; i < nn; i++) {
          const a = ring[i], b = ring[(i + 1) % nn]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
          const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
          walls.wallRect(a[0], a[1], ux, uz, -uz, ux, L / 2, L, yt, yt + 0.6, 0, cWall, WUV);
          walls.wallRect(a[0], a[1], ux, uz, uz, -ux, L / 2, L, yt, yt + 0.6, -0.15, cWall, WUV);
        }
        ridge = 0.6;
      } else if (rect) {
        const hip = annex ? r1 < 0.3 : r3 > 0.55;
        // muchas casas muestran el hastial (triángulo) a la calle: cumbrera perpendicular al frente
        const gableFront = !hip && !annex && !!front && procFront && r4 < 0.6;
        if (gableFront) ridge = pitched(rect.c, [front![0], front![1]], rect.hv, rect.hu, yt, false, cRoof, cWall, r4 > 0.4, r1, true);
        else ridge = pitched(rect.c, rect.u, rect.hu, rect.hv, yt, hip, cRoof, brick ? cTmp.copy(cWall) : cWall, !annex && r4 > 0.7, r1);
      } else {
        // huella rara: losa
        roofs.poly(ring.map((p) => new THREE.Vector3(p[0], yt, p[1])), UP, cRoof, RUV);
      }
      if (procFront && front && !annex && rect) {
        const [a, b] = pts;
        const ux = rect.u[0], uz = rect.u[1];
        const fmx = (a[0] + b[0]) / 2, fmz = (a[1] + b[1]) / 2; // centro de la fachada
        // galería con columnas y techito de tejas (volumen quebrado)
        if (garden >= 3 && r2 > 0.55) {
          const pw = rect.hu * (r1 < 0.5 ? 0.6 : 0.9), pd = 1.9, off = (r3 - 0.5) * (rect.hu - pw) * 1.6;
          const y1 = Math.min(yt - 0.2, g0 + 2.75), y2 = g0 + 2.35;
          const P = (s2: number, o: number, yy: number) => new THREE.Vector3(fmx + ux * (off + s2) + front[0] * o, yy, fmz + uz * (off + s2) + front[1] * o);
          roofs.poly([P(-pw - 0.2, 0, y1), P(pw + 0.2, 0, y1), P(pw + 0.2, pd + 0.3, y2), P(-pw - 0.2, pd + 0.3, y2)], new THREE.Vector3(front[0], 3, front[1]), cRoof, [RUV[0] + 0.02, RUV[1]]);
          const ncol = pw > 3 ? 3 : 2;
          for (let k = 0; k < ncol; k++) {
            const s2 = -pw + (2 * pw * k) / (ncol - 1), p = P(s2, pd, 0);
            det.box(p.x, p.z, ux, uz, 0.1, 0.1, g0 - 0.2, y2 + 0.05, cTrim, [0, 0], false);
          }
          det.box(fmx + ux * off + front[0] * pd / 2, fmz + uz * off + front[1] * pd / 2, ux, uz, pw, pd / 2, g0 - 0.3, g0 + 0.12, cTmp.set('#b9a58c'), [0, 0]); // piso de la galería
        }
        // jardín delantero: arbustos y cantero con flores
        if (garden >= 2) {
          const gcol = cTmp.set(r3 < 0.5 ? '#3e6a2c' : '#4f7a35');
          for (const sd of [-1, 1]) {
            const px = fmx + ux * sd * (rect.hu - 0.7) + front[0] * 0.9, pz = fmz + uz * sd * (rect.hu - 0.7) + front[1] * 0.9;
            det.box(px, pz, ux, uz, 0.55, 0.5, g0 - 0.1, g0 + 0.7 + r1 * 0.6, gcol, [0, 0]);
          }
          const fc = cTmp.set(['#e25a7c', '#f2c23a', '#f4f0ec', '#b46ad6', '#e8743b'][Math.floor(r4 * 5)]);
          det.box(fmx + ux * (r1 - 0.5) * rect.hu + front[0] * (garden - 1.0), fmz + uz * (r1 - 0.5) * rect.hu + front[1] * (garden - 1.0), ux, uz, Math.min(2.2, rect.hu * 0.6), 0.3, g0 - 0.1, g0 + 0.35, fc, [0, 0]);
        }
        // cerco en la línea municipal: ligustro (~1 m) o muro bajo con reja calada; nunca un paredón
        if (garden >= 2) {
          const mx = fmx + front[0] * (garden - 0.3), mz = fmz + front[1] * (garden - 0.3);
          const len = rect.hu * 2 + 3;
          const gy = ground(mx, mz);
          // el cerco es obstáculo (misma caja que se dibuja)
          fences.push({ x: mx, z: mz, hx: len / 2, hz: r1 < 0.7 ? 0.3 : 0.1, yaw: Math.atan2(-uz, ux), top: gy + (r1 < 0.7 ? 0.95 : 1.1) });
          if (r1 < 0.7) det.box(mx, mz, ux, uz, len / 2, 0.3, gy - 0.2, gy + 0.95, cTmp.set(r2 < 0.5 ? '#3f6b2e' : '#4b7834'), [0, 0], true);
          else {
            det.box(mx, mz, ux, uz, len / 2, 0.1, gy - 0.2, gy + 0.45, cTmp.copy(cWall), [0, 0], true);
            {
              det.box(mx, mz, ux, uz, len / 2, 0.025, gy + 1.05, gy + 1.1, cDark, [0, 0], true);
              for (let s2 = -len / 2; s2 <= len / 2 + 0.01; s2 += 0.6) det.box(mx + ux * s2, mz + uz * s2, ux, uz, 0.02, 0.02, gy + 0.45, gy + 1.08, cDark, [0, 0], false);
            }
          }
        }
      }
      solids.push({ ring: ring.flat(), top: yt, ridge });
      continue;
    }

    // ---------------- departamentos, comercios, institucionales, galpones, iglesias ----------------
    const yt = g0 + h;
    const apt = kind === 1 || kind === 4 || (kind === 2 && h > 9);
    const shop = kind === 2 && h <= 9;
    const ind = kind === 3;
    cWall.set(ind ? INDUSTRIAL[Math.floor(r1 * INDUSTRIAL.length)] : kind === 4 ? (r1 < 0.5 ? BRICK[Math.floor(r2 * BRICK.length)] : PLASTER[Math.floor(r2 * PLASTER.length)]) : kind === 6 ? '#d9cfc2' : PLASTER[Math.floor(r1 * PLASTER.length)]);
    const ring = polyArea(pts) > 0 ? pts.slice().reverse() : pts;
    const nn = ring.length;
    let perim = r2 * 6;
    const parapet = !ind && !(flags & 1) ? 0.9 : 0;
    // frentes de comercio: lado 0-1 (procedural) o los 2 lados más largos
    const lens = ring.map((p, i) => { const q = ring[(i + 1) % nn]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
    const longest = lens.map((l, i) => [l, i]).sort((a, b) => b[0] - a[0]).slice(0, 2).map((x) => x[1]);
    for (let i = 0; i < nn; i++) {
      const a = ring[i], b = ring[(i + 1) % nn];
      const L = lens[i]; if (L < 0.05) continue;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
      const top = yt + parapet;
      if (apt) {
        // textura de departamentos (balcones) por encima de la planta baja
        const u0 = perim / 6, u1 = (perim + L) / 6;
        const P = (s: number, y: number) => new THREE.Vector3(a[0] + ux * s, y, a[1] + uz * s);
        walls.poly([P(0, yb), P(L, yb), P(L, top), P(0, top)], new THREE.Vector3(nx, 0, nz), cWall,
          (p) => [u0 + (u1 - u0) * (((p.x - a[0]) * ux + (p.z - a[1]) * uz) / L), (p.y - g0 - 0.2) / 6]);
      } else walls.wallRect(a[0], a[1], ux, uz, nx, nz, L / 2, L, yb, top, 0, cWall, WUV);
      if (parapet) walls.wallRect(a[0], a[1], ux, uz, -nx, -nz, L / 2, L, yt, top, 0.2, cWall, WUV); // cara interna del pretil
      const storefront = shop && L > 4 && (procN ? nx * procN[0] + nz * procN[1] > 0.7 : longest.includes(i));
      if (storefront && minH <= 0) {
        det.wallRect(a[0], a[1], ux, uz, nx, nz, L / 2, L - 0.8, g0 + 0.3, g0 + 2.9, 0.04, cTmp.set('#34404a'));
        detF?.wallRect(a[0], a[1], ux, uz, nx, nz, L / 2, L - 0.8, g0 + 0.3, g0 + 2.9, 0.04, cTmp);
        // toldo inclinado
        const ac = cTmp.set(AWNINGS[Math.floor(hash(cx + i, cz) * AWNINGS.length)]);
        const P = (s: number, out: number, y: number) => new THREE.Vector3(a[0] + ux * s + nx * out, y, a[1] + uz * s + nz * out);
        det.poly([P(0.4, 0.05, g0 + 3.35), P(L - 0.4, 0.05, g0 + 3.35), P(L - 0.4, 1.5, g0 + 2.75), P(0.4, 1.5, g0 + 2.75)], new THREE.Vector3(nx, 2, nz), ac, [0, 0]);
        det.wallRect(a[0], a[1], ux, uz, nx, nz, L / 2, L - 0.8, g0 + 2.45, g0 + 2.75, 1.5, ac);
        // ventanas arriba si hay primer piso
        if (h > 6) for (let k = 0; k < Math.floor(L / 3); k++) windowAt(a[0], a[1], ux, uz, nx, nz, (k + 0.5) * (L / Math.floor(L / 3)), g0 + 4.0, 1.2, 1.3, false);
      } else if ((shop || kind === 6) && L > 3) {
        for (let k = 0; k < Math.floor(L / 3.5); k++) windowAt(a[0], a[1], ux, uz, nx, nz, (k + 0.5) * (L / Math.floor(L / 3.5)), g0 + 1.0, 1.1, 1.4, false);
      }
      perim += L;
    }
    // techo: inclinado si se puede (iglesias, escuelas chicas), si no losa
    let ridge = 0;
    if ((flags & 1) && nn >= 4) {
      const mr = minRect(pts);
      if (Math.min(mr.hu, mr.hv) > 1.5 && Math.min(mr.hu, mr.hv) < 14) {
        cRoof.set(kind === 6 ? SLATE[0] : TILE[Math.floor(r4 * TILE.length)]);
        ridge = pitched(mr.c, mr.u, mr.hu, mr.hv, yt, true, cRoof, cWall, false, r1);
      }
    }
    if (!ridge) {
      const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      cRoof.set(ind ? '#a9a6a0' : '#bdb8ae').offsetHSL(0, 0, (r3 - 0.5) * 0.08);
      const base = roofs.b.pos.length / 3;
      for (const p of ring) roofs.b.vert(p[0], yt, p[1], 0, 1, 0, RUV[0], RUV[1], cRoof);
      for (const t of tris) {
        const [ia, ib, ic] = t;
        const cr = (contour[ib].y - contour[ia].y) * (contour[ic].x - contour[ia].x) - (contour[ib].x - contour[ia].x) * (contour[ic].y - contour[ia].y);
        if (cr > 0) roofs.b.idx.push(base + ia, base + ib, base + ic); else roofs.b.idx.push(base + ia, base + ic, base + ib);
      }
      // tanque de agua en terrazas de departamentos
      if (apt && !low && h > 9) { const mr = minRect(pts); walls.box(mr.c[0], mr.c[1], mr.u[0], mr.u[1], 1.2, 1.0, yt, yt + 1.8, cTmp.set('#d6d2ca'), WUV); }
      ridge = parapet;
    }
    solids.push({ ring: ring.flat(), top: yt, ridge });
  }
  const meshes: THREE.Mesh[] = [];
  const add = (gb: GeoBuf, m: THREE.Material, near = false, name = '') => { const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.name = name; me.castShadow = true; me.receiveShadow = true; if (near) me.userData.near = 1; meshes.push(me); } };
  if (!only) { add(walls.b, mats.wallHouse, false, 'paredes'); add(roofs.b, mats.roofTile, false, 'techos'); }
  for (const cell of detCells.values()) {
    for (const [e, nm] of [[cell.e, 'detalle'], [cell.f, 'detalle-lejos']] as const) {
      if (!e) continue;
      const n0 = meshes.length; add(e.b, mats.detail, true, nm);
      if (meshes.length > n0) { const me = meshes[meshes.length - 1]; me.userData.cx = cell.cx; me.userData.cz = cell.cz; me.userData.far = nm === 'detalle-lejos'; }
    }
  }
  return { meshes, solids: only ? [] : solids, fences: only ? [] : fences, cells: cellList };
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
  const add = (gb: GeoBuf, m: THREE.Material, order: number) => { const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.name = 'calles'; me.receiveShadow = !low; me.renderOrder = order; meshes.push(me); } };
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

/** Pasto de plazas/parques, canchas y piso de plazas secas (se muestran solo a baja altura).
 *  Borde con transición: una franja exterior de 2.5 m que se desvanece sobre el suelo (sin bordes duros). */
export function buildGreens(polys: number[][], ground: (x: number, z: number) => number, mats: Materials, _low = false, skip?: (x: number, z: number) => boolean) {
  const bufs = [0, 1].map(() => ({ pos: [] as number[], uv: [] as number[], col: [] as number[], idx: [] as number[] }));
  const tints = [[0.56, 0.62, 0.46], [0.48, 0.58, 0.42], [1, 1, 1]];
  const FEATHER = 5;
  // variación de color de baja frecuencia (manchas de pasto más seco/verde), sin costuras entre chunks
  const vary = (x: number, z: number) => 0.86 + 0.14 * (0.5 + 0.5 * Math.sin(x * 0.043 + Math.sin(z * 0.031) * 2.1) * Math.cos(z * 0.037 - x * 0.012));
  for (const p of polys) {
    const kind = p[0], ring = p.slice(1); const n = ring.length / 2; if (n < 3) continue;
    // franja costera: sin polígono (manda el suelo maqueta con su textura y la cinta de arena)
    if (skip) { let near = false; for (let i = 0; i < n && !near; i++) near = skip(ring[i * 2], ring[i * 2 + 1]); if (near) continue; }
    const gb = bufs[kind === 2 ? 1 : 0], tint = tints[kind] ?? tints[0];
    const contour: THREE.Vector2[] = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
    let area = 0; for (let i = 0; i < n; i++) { const a = contour[i], c = contour[(i + 1) % n]; area += a.x * c.y - c.x * a.y; }
    const sgn = area > 0 ? 1 : -1;
    const vert = (x: number, z: number, al: number) => {
      const v = kind === 2 ? 1 : vary(x, z), yel = kind === 2 ? 0 : (1 - v) * 0.6;
      gb.pos.push(x, ground(x, z) + 0.1, z); gb.uv.push(x / 3, z / 3); gb.col.push(tint[0] * (v + yel), tint[1] * v, tint[2] * (v - yel * 0.5), al); return gb.pos.length / 3 - 1;
    };
    const base = gb.pos.length / 3;
    for (const v of contour) vert(v.x, v.y, kind === 2 ? 1 : 0.86);
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const cr = (contour[b].y - contour[a].y) * (contour[d].x - contour[a].x) - (contour[b].x - contour[a].x) * (contour[d].y - contour[a].y);
      if (cr > 0) gb.idx.push(base + a, base + b, base + d); else gb.idx.push(base + a, base + d, base + b);
    }
    // franja exterior: normal hacia afuera promediada en cada vértice
    const outer: number[] = [];
    for (let i = 0; i < n; i++) {
      const pr = contour[(i + n - 1) % n], cu = contour[i], nx_ = contour[(i + 1) % n];
      const e1 = new THREE.Vector2(cu.x - pr.x, cu.y - pr.y).normalize(), e2 = new THREE.Vector2(nx_.x - cu.x, nx_.y - cu.y).normalize();
      const nm = new THREE.Vector2(e1.y + e2.y, -(e1.x + e2.x)).multiplyScalar(sgn);
      const l = nm.length() || 1; nm.multiplyScalar(Math.min(2, 1 / Math.max(0.5, l / 2)) / l);
      outer.push(vert(cu.x + nm.x * FEATHER, cu.y + nm.y * FEATHER, 0));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = base + i, c = base + j, oa = outer[i], oc = outer[j];
      // orientación hacia arriba
      const ax = gb.pos[a * 3], az = gb.pos[a * 3 + 2], cx = gb.pos[c * 3], cz = gb.pos[c * 3 + 2], ox = gb.pos[oa * 3], oz = gb.pos[oa * 3 + 2];
      const cr = (cz - az) * (ox - ax) - (cx - ax) * (oz - az);
      if (cr > 0) gb.idx.push(a, c, oa, c, oc, oa); else gb.idx.push(a, oa, c, c, oa, oc);
    }
  }
  const meshes: THREE.Mesh[] = [];
  bufs.forEach((gb, k) => {
    if (!gb.idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(gb.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(gb.pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(gb.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(gb.col, 4));
    g.setIndex(gb.idx);
    g.computeBoundingSphere();
    const me = new THREE.Mesh(g, k === 0 ? mats.grass : mats.paving); me.renderOrder = 1; me.receiveShadow = true; meshes.push(me);
  });
  return meshes;
}

export function buildSmallWater(polys: number[][], ground: (x: number, z: number) => number, mats: Materials) {
  const pool = new GeoBuf(), pond = new GeoBuf(), coping = new GeoBuf();
  const c = new THREE.Color(1, 1, 1), cCop = new THREE.Color('#e9e5db'), cIn = new THREE.Color('#9fd3e2');
  for (const p of polys) {
    const kind = p[0], ring = p.slice(1); const n = ring.length / 2; if (n < 3) continue;
    let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += ring[i * 2]; cz += ring[i * 2 + 1]; }
    const g0 = ground(cx / n, cz / n);
    const y = g0 + 0.1;
    const contour: THREE.Vector2[] = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
    if (kind === 1) {
      // pileta: borde claro de 0,35 m (más alto que el agua) y pared interior celeste: el agua queda hundida
      let area = 0; for (let i = 0; i < n; i++) { const a = contour[i], b = contour[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
      const sgn = area > 0 ? 1 : -1, yc = g0 + 0.24, W = 0.35;
      const out: THREE.Vector2[] = [];
      for (let i = 0; i < n; i++) {
        const pr = contour[(i + n - 1) % n], cu = contour[i], nx_ = contour[(i + 1) % n];
        const e1 = new THREE.Vector2(cu.x - pr.x, cu.y - pr.y).normalize(), e2 = new THREE.Vector2(nx_.x - cu.x, nx_.y - cu.y).normalize();
        const nm = new THREE.Vector2(e1.y + e2.y, -(e1.x + e2.x)).multiplyScalar(sgn);
        const l = nm.length() || 1; nm.multiplyScalar(Math.min(2, 2 / Math.max(0.5, l)) / l);
        out.push(new THREE.Vector2(cu.x + nm.x * W, cu.y + nm.y * W));
      }
      const quad = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, d: THREE.Vector3, col: THREE.Color, up: boolean) => {
        const nrm = up ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
        const base = coping.pos.length / 3;
        for (const v of [a, b, cc, d]) coping.vert(v.x, v.y, v.z, nrm.x, nrm.y, nrm.z, 0, 0, col);
        // orientación: la normal geométrica hacia arriba / hacia adentro de la pileta
        const gn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(cc, a));
        if (up ? gn.y > 0 : gn.dot(nrm) > 0) coping.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else coping.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      };
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = contour[i], b = contour[j], oa = out[i], ob = out[j];
        quad(new THREE.Vector3(a.x, yc, a.y), new THREE.Vector3(b.x, yc, b.y), new THREE.Vector3(ob.x, yc, ob.y), new THREE.Vector3(oa.x, yc, oa.y), cCop, true);
        // pared interior (de la superficie del agua al borde), mirando hacia el agua
        const A = new THREE.Vector3(a.x, y, a.y), B = new THREE.Vector3(b.x, y, b.y), Bt = new THREE.Vector3(b.x, yc, b.y), At = new THREE.Vector3(a.x, yc, a.y);
        const inward = new THREE.Vector3(cx / n - (a.x + b.x) / 2, 0, cz / n - (a.y + b.y) / 2);
        const geo = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(At, A));
        if (geo.dot(inward) > 0) quad(A, B, Bt, At, cIn, false); else quad(B, A, At, Bt, cIn, false);
        // canto exterior del borde
        const O1 = new THREE.Vector3(oa.x, g0 - 0.05, oa.y), O2 = new THREE.Vector3(ob.x, g0 - 0.05, ob.y), O2t = new THREE.Vector3(ob.x, yc, ob.y), O1t = new THREE.Vector3(oa.x, yc, oa.y);
        const go = new THREE.Vector3().subVectors(O2, O1).cross(new THREE.Vector3().subVectors(O1t, O1));
        if (go.dot(inward) < 0) quad(O1, O2, O2t, O1t, cCop, false); else quad(O2, O1, O1t, O2t, cCop, false);
      }
    }
    const gb = kind === 1 ? pool : pond;
    const base = gb.pos.length / 3;
    for (const v of contour) gb.vert(v.x, y, v.y, 0, 1, 0, v.x / 4, v.y / 4, c);
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const cr = (contour[b].y - contour[a].y) * (contour[d].x - contour[a].x) - (contour[b].x - contour[a].x) * (contour[d].y - contour[a].y);
      if (cr > 0) gb.idx.push(base + a, base + b, base + d); else gb.idx.push(base + a, base + d, base + b);
    }
  }
  const meshes: THREE.Mesh[] = [];
  for (const [gb, m] of [[pool, mats.pool], [pond, mats.pond], [coping, mats.detail]] as const) { const g = gb.build(); if (g) { const me = new THREE.Mesh(g, m); me.renderOrder = 4; me.receiveShadow = true; meshes.push(me); } }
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

// ---------------------------------------------------------------------------------------------
// Autos estacionados (solo cerca de la cámara, una malla instanciada global)
const PARK_KINDS = new Set(['residential', 'living_street', 'tertiary', 'unclassified']);
export const CAR_COLORS = ['#e8e8e6', '#c9ccd0', '#2b2d31', '#8a8f96', '#a3262a', '#1f3f73', '#ece6d6', '#5d6b4f', '#b8b2a6', '#e8e8e6', '#3a3d42', '#9aa3ad'];

/** Lugares de estacionamiento a lo largo del cordón: [x, y, z, yaw, colorIdx] por auto. */
export function carSlots(roads: number[][], kinds: string[], ground: (x: number, z: number) => number, seed: number, skip: (x: number, z: number) => boolean): Float32Array {
  const out: number[] = [];
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (const r of roads) {
    const kind = kinds[r[0]], w = r[1];
    if (!PARK_KINDS.has(kind) || w < 5.5) continue;
    const pts = r.slice(2);
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      const L = Math.hypot(bx - ax, bz - az); if (L < 22) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      const yaw = Math.atan2(dx, dz);
      for (const side of [1, -1]) {
        for (let t = 11; t < L - 11; t += 5.6 + rnd() * 4) {
          if (rnd() > 0.32) continue;
          const off = side * (w / 2 - 1.05);
          const x = ax + dx * t + nx * off, z = az + dz * t + nz * off;
          if (skip(x, z)) continue;
          out.push(x, ground(x, z) + 0.24, z, yaw + (side < 0 ? Math.PI : 0) + (rnd() - 0.5) * 0.04, Math.floor(rnd() * CAR_COLORS.length));
        }
      }
    }
  }
  return new Float32Array(out);
}

/** Auto simple (~70 triángulos): carrocería, cabina con vidrios oscuros, ruedas. Color por instancia (blanco = carrocería). */
export function carGeometry(): THREE.BufferGeometry {
  const gb = new GeoBuf();
  const body = new THREE.Color(1, 1, 1), glass = new THREE.Color(0.11, 0.13, 0.16), tyre = new THREE.Color(0.05, 0.05, 0.05), lamp = new THREE.Color(1.6, 1.5, 1.2), tail = new THREE.Color(1.4, 0.2, 0.2);
  // caja con techo opcionalmente más angosto (x: ancho, z: largo)
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: THREE.Color, inset = 0, insetZ0 = 0, insetZ1 = 0, bottom = false) => {
    const b = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
    const t = [[x0 + inset, y1, z0 + insetZ0], [x1 - inset, y1, z0 + insetZ0], [x1 - inset, y1, z1 - insetZ1], [x0 + inset, y1, z1 - insetZ1]];
    const quad = (p: number[][]) => {
      const e1 = new THREE.Vector3(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]), e2 = new THREE.Vector3(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]);
      const n = e1.cross(e2).normalize(); const base = gb.pos.length / 3;
      for (const q of p) gb.vert(q[0], q[1], q[2], n.x, n.y, n.z, 0.98, 0.02, col);
      gb.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    quad([t[0], t[3], t[2], t[1]]);
    if (bottom) quad([b[0], b[1], b[2], b[3]]);
    quad([b[0], t[0], t[1], b[1]]); quad([b[1], t[1], t[2], b[2]]); quad([b[2], t[2], t[3], b[3]]); quad([b[3], t[3], t[0], b[0]]);
  };
  const W = 0.88, L = 2.15;
  box(-W, W, 0.28, 0.78, -L, L, body, 0.02, 0.08, 0.06);
  box(-W + 0.06, W - 0.06, 0.78, 1.38, -1.15, 0.75, glass, 0.12, 0.35, 0.45);
  box(-W + 0.2, W - 0.2, 1.38, 1.41, -0.8, 0.3, body);
  for (const [x, z] of [[-W + 0.02, 1.35], [W - 0.26, 1.35], [-W + 0.02, -1.35], [W - 0.26, -1.35]]) box(x, x + 0.24, 0, 0.6, z - 0.32, z + 0.32, tyre);
  box(-W + 0.12, -W + 0.42, 0.55, 0.7, L - 0.01, L + 0.02, lamp); box(W - 0.42, W - 0.12, 0.55, 0.7, L - 0.01, L + 0.02, lamp);
  box(-W + 0.1, -W + 0.4, 0.58, 0.72, -L - 0.02, -L + 0.01, tail); box(W - 0.4, W - 0.1, 0.58, 0.72, -L - 0.02, -L + 0.01, tail);
  return gb.build()!;
}
