// Colisiones y alturas desde una malla "real" (Google Photorealistic 3D Tiles) con BVH (three-mesh-bvh).
// - MeshRaySource: conjunto de mallas con su BVH (una por tesela o una sintética para pruebas); rayos verticales.
// - GCollide: caché en grilla (1 m) de un rayo vertical por celda desde el cielo (tope: techos, copas, autos).
//   La "calle" se estima con el terreno horneado
//   más el mínimo local (12 m) del residuo malla−terreno: sigue la barranca y no se confunde con techos.
//   Donde no hay malla fina devuelve null y el mundo usa los datos horneados (nunca se cae al vacío).
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export interface RayHit { y: number; err: number }

/** Mallas con BVH y su caja en mundo; `err` = error geométrico de la tesela (0 = malla sintética exacta). */
export class MeshRaySource {
  private items: { mesh: THREE.Mesh; bvh: MeshBVH; box: THREE.Box3; inv: THREE.Matrix4; err: number; owner: object }[] = [];
  private ray = new THREE.Ray();
  private lr = new THREE.Ray();
  private v = new THREE.Vector3();
  rays = 0; rayMs = 0;

  get count() { return this.items.length; }

  /** Construye el BVH de cada malla de `root` (en el lugar; el índice no se toca: modo indirecto). Devuelve triángulos. */
  add(root: THREE.Object3D, err: number, owner: object = root): number {
    let tris = 0;
    root.updateWorldMatrix(true, true); // con los padres (si ya está colgada del grupo de teselas)
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry?.attributes?.position) return;
      const g = m.geometry;
      const bvh = (g as unknown as { boundsTree?: MeshBVH }).boundsTree ?? new MeshBVH(g, { indirect: true, targetLeafSize: 12, maxDepth: 40 });
      (g as unknown as { boundsTree?: MeshBVH }).boundsTree = bvh;
      if (!g.boundingBox) g.computeBoundingBox();
      const box = g.boundingBox!.clone().applyMatrix4(m.matrixWorld);
      this.items.push({ mesh: m, bvh, box, inv: m.matrixWorld.clone().invert(), err, owner });
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    return tris;
  }

  /** Saca las mallas de `owner` y libera sus BVH. Devuelve la caja que ocupaban (para invalidar la caché). */
  remove(owner: object): THREE.Box3 | null {
    const box = new THREE.Box3(); let any = false;
    this.items = this.items.filter((it) => {
      if (it.owner !== owner) return true;
      box.union(it.box); any = true;
      delete (it.mesh.geometry as unknown as { boundsTree?: MeshBVH }).boundsTree;
      return false;
    });
    return any ? box : null;
  }

  /**
   * Recalcula matriz y caja de las mallas de `owner` con su matrixWorld ACTUAL. Las teselas se cargan antes de
   * colgarse del grupo de 3d-tiles (sin la rotación ENU ni la alineación): hay que hacerlo al volverse visibles.
   */
  refreshOwner(owner: object) {
    for (const it of this.items) {
      if (it.owner !== owner) continue;
      it.mesh.updateWorldMatrix(true, false);
      it.inv.copy(it.mesh.matrixWorld).invert();
      it.box.copy(it.mesh.geometry.boundingBox!).applyMatrix4(it.mesh.matrixWorld);
    }
  }

  /** Recalcula matrices y cajas (después de mover la raíz, p. ej. la alineación vertical). */
  refresh() { for (const it of this.items) { it.mesh.updateWorldMatrix(true, false); it.inv.copy(it.mesh.matrixWorld).invert(); it.box.copy(it.mesh.geometry.boundingBox!).applyMatrix4(it.mesh.matrixWorld); } }

  /** Primer impacto de un rayo vertical hacia abajo desde (x, fromY, z); solo mallas activas (`active(owner)`). */
  cast(x: number, z: number, fromY: number, active: (owner: object) => boolean = () => true): RayHit | null {
    const t0 = performance.now();
    this.ray.origin.set(x, fromY, z); this.ray.direction.set(0, -1, 0);
    let best: RayHit | null = null;
    for (const it of this.items) {
      const b = it.box;
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || b.min.y > fromY) continue;
      if (!active(it.owner)) continue;
      this.lr.copy(this.ray).applyMatrix4(it.inv);
      const hit = it.bvh.raycastFirst(this.lr, THREE.DoubleSide);
      if (!hit) continue;
      const y = this.v.copy(hit.point).applyMatrix4(it.mesh.matrixWorld).y;
      if (y > fromY) continue;
      // el impacto más alto; ante dos teselas superpuestas (transición de LOD), la más fina
      if (!best || y > best.y + 0.05 || (Math.abs(y - best.y) <= 0.05 && it.err < best.err)) best = { y, err: it.err };
    }
    this.rays++; this.rayMs += performance.now() - t0;
    return best;
  }
}

const B = 16; // bloques de 16×16 celdas de 1 m
interface Block { top: Float32Array; street: Float32Array; used: number }
const UNK = NaN, MISS = -1e9;

/** Resultado por punto (null = sin malla fina: usar los datos horneados). */
export interface GPoint { top: number; ground: number; street: number; blocked: boolean }

export class GCollide {
  private blocks = new Map<number, Block>();
  private frame = 0;
  /** rayos permitidos por cuadro (lo que no entra, responde con los datos horneados) */
  budget = 600;
  private spent = 0;
  fallbacks = 0; hits = 0;
  /** residuo calle−terreno horneado reciente (para el respaldo sin malla: no quedar bajo el piso) */
  resid = 0;
  maxErr: number;

  constructor(private src: MeshRaySource, private baked: (x: number, z: number) => number, private active: (owner: object) => boolean, opts: { maxErr?: number } = {}) {
    this.maxErr = opts.maxErr ?? 12;
  }

  private key(bx: number, bz: number) { return (bx + 32768) * 65536 + (bz + 32768); }
  private block(bx: number, bz: number): Block {
    const k = this.key(bx, bz);
    let b = this.blocks.get(k);
    if (!b) { b = { top: new Float32Array(B * B).fill(UNK), street: new Float32Array(16).fill(UNK), used: this.frame }; this.blocks.set(k, b); }
    b.used = this.frame;
    return b;
  }

  /** Tope de la malla en la celda de 1 m (o MISS / null si no hay presupuesto). */
  private topAt(ix: number, iz: number): number | null {
    const b = this.block(Math.floor(ix / B), Math.floor(iz / B));
    const i = (iz - Math.floor(iz / B) * B) * B + (ix - Math.floor(ix / B) * B);
    let v = b.top[i];
    if (Number.isNaN(v)) {
      if (this.spent >= this.budget) return null;
      this.spent++;
      const h = this.src.cast(ix + 0.5, iz + 0.5, 2000, this.active);
      v = h && h.err <= this.maxErr ? h.y : MISS;
      b.top[i] = v;
    }
    return v;
  }

  /** Residuo de calle (malla − terreno) en celdas de 4 m: 2.º mínimo de los topes en un radio de 12 m (cada 2 m). */
  private streetRes(i4: number, j4: number): number | null {
    const ix0 = i4 * 4, iz0 = j4 * 4;
    const bx = Math.floor(ix0 / B), bz = Math.floor(iz0 / B), b = this.block(bx, bz);
    const si = ((iz0 - bz * B) >> 2) * 4 + ((ix0 - bx * B) >> 2);
    let v = b.street[si];
    if (Number.isNaN(v)) {
      let m1 = Infinity, m2 = Infinity, n = 0;
      for (let dz = -12; dz <= 12; dz += 2) for (let dx = -12; dx <= 12; dx += 2) {
        if (dx * dx + dz * dz > 144) continue;
        const x = ix0 + 2 + dx, z = iz0 + 2 + dz;
        const t = this.topAt(x, z);
        if (t === null) return null;
        if (t === MISS) continue;
        const r = t - this.baked(x + 0.5, z + 0.5); n++;
        if (r < m1) { m2 = m1; m1 = r; } else if (r < m2) m2 = r;
      }
      // sin datos suficientes: desconocido (MISS); si no, acotado (copas que tapan todo no suben la calle)
      v = n < 12 ? MISS : Math.max(-4, Math.min(2.5, m2));
      b.street[si] = v;
    }
    return v;
  }

  /** Altura de la calle (terreno horneado + residuo interpolado). */
  street(x: number, z: number): number | null {
    const fx = x / 4 - 0.5, fz = z / 4 - 0.5, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = this.streetRes(i, j), b = this.streetRes(i + 1, j), c = this.streetRes(i, j + 1), d = this.streetRes(i + 1, j + 1);
    if (a === null || b === null || c === null || d === null) return null;
    if (a === MISS || b === MISS || c === MISS || d === MISS) return null;
    const r = (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
    this.resid += (r - this.resid) * 0.02; // residuo típico de la zona (respaldo donde todavía no hay malla)
    return this.baked(x, z) + r;
  }

  /** Consulta completa de un punto. null = sin malla fina o sin presupuesto (usar horneado). */
  query(x: number, z: number): GPoint | null {
    const ix = Math.floor(x), iz = Math.floor(z);
    const top = this.topAt(ix, iz);
    if (top === null || top === MISS) { this.fallbacks++; return null; }
    const st = this.street(x, z);
    if (st === null) { this.fallbacks++; return null; }
    this.hits++;
    // lo que se ve es sólido: bloquea el lado ALTO de un escalón de más de 1,2 m en 1 m (pared, auto, borde de
    // árbol fotogramétrico, muro de contención). Cordones, escalones bajos y pendientes se caminan.
    const h = top - st;
    if (h < 1.2) return { top, ground: top, street: st, blocked: false };
    let step = false;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.topAt(ix + dx, iz + dz);
      if (n !== null && n !== MISS && top - n > 1.2) { step = true; break; }
    }
    // y en zona llana, estar más de 3,5 m sobre la calle es estar dentro de un volumen (copa, techo): bloquea.
    // En la barranca (terreno horneado con pendiente > 8 %) la "calle" de 12 m queda abajo: ahí solo valen los escalones.
    const gx = this.baked(x + 2, z) - this.baked(x - 2, z), gz = this.baked(x, z + 2) - this.baked(x, z - 2);
    const steep = Math.hypot(gx, gz) / 4 > 0.08;
    if (!step && (steep || h < 3.5)) return { top, ground: top, street: st, blocked: false };
    // bloqueado: el "suelo" es el piso caminable de al lado (lo más bajo a 1–2 m), no la calle estimada, que en
    // un pozo o con teselas gruesas puede quedar metros abajo (un NPC parado ahí quedaría enterrado)
    let floor = Infinity;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const n = this.topAt(ix + dx, iz + dz);
      if (n !== null && n !== MISS && n < floor) floor = n;
    }
    const ground = floor < top - 0.3 ? Math.max(floor, st) : Math.max(st, top - 1.2);
    return { top, ground, street: st, blocked: true };
  }

  /** Por cuadro: renueva el presupuesto, precalienta la caché alrededor del foco y descarta bloques lejanos. */
  update(focus: THREE.Vector3, warmRadius = 24) {
    this.frame++; this.spent = 0;
    // precalentar: anillos alrededor del foco hasta gastar ~2/3 del presupuesto
    const lim = this.budget * 0.66;
    for (let r = 0; r <= warmRadius && this.spent < lim; r += 2) {
      const n = Math.max(1, Math.round((2 * Math.PI * r) / 2));
      for (let k = 0; k < n && this.spent < lim; k++) {
        const a = (k / n) * Math.PI * 2;
        this.query(focus.x + Math.cos(a) * r, focus.z + Math.sin(a) * r);
      }
    }
    this.spent = Math.min(this.spent, this.budget * 0.66);
    if (this.frame % 60 === 0) {
      const fx = Math.floor(focus.x / B), fz = Math.floor(focus.z / B);
      for (const [k, b] of this.blocks) {
        const bx = Math.floor(k / 65536) - 32768, bz = (k % 65536) - 32768;
        if (Math.abs(bx - fx) > 20 || Math.abs(bz - fz) > 20 || this.frame - b.used > 3600) this.blocks.delete(k);
      }
    }
  }

  /** Borra la caché que toca la caja (una tesela que cambió de LOD); con margen por el radio de la calle. */
  invalidate(box: THREE.Box3 | null) {
    if (!box) { this.blocks.clear(); return; }
    const m = 14;
    const bx0 = Math.floor((box.min.x - m) / B), bx1 = Math.floor((box.max.x + m) / B), bz0 = Math.floor((box.min.z - m) / B), bz1 = Math.floor((box.max.z + m) / B);
    for (const k of [...this.blocks.keys()]) {
      const bx = Math.floor(k / 65536) - 32768, bz = (k % 65536) - 32768;
      if (bx >= bx0 && bx <= bx1 && bz >= bz0 && bz <= bz1) this.blocks.delete(k);
    }
  }

  get cachedBlocks() { return this.blocks.size; }
}
