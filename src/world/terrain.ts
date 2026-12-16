// Suelo: teselas satelitales ESRI World Imagery sobre malla con elevación (AWS terrarium horneado),
// quadtree con LOD por distancia al foco, caché LRU de texturas y carga priorizada.
import * as THREE from 'three';
import { localToLatLon, latLonToLocal } from '../core/geo';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
const DEG = Math.PI / 180;

function lonToTileX(lon: number, z: number) { return ((lon + 180) / 360) * 2 ** z; }
function latToTileY(lat: number, z: number) { const r = lat * DEG; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z; }
function tileXToLon(x: number, z: number) { return (x / 2 ** z) * 360 - 180; }
function tileYToLat(y: number, z: number) { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return Math.atan(Math.sinh(n)) / DEG; }

interface TexEntry { tex: THREE.Texture | null; loading: boolean; failed: boolean; used: number; fails?: number; retryAt?: number; }

interface TileNode {
  key: string; z: number; x: number; y: number;
  mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial;
  shownTex: string; // clave de textura en uso ('' = ninguna)
}

export interface TerrainOptions {
  maxZoom: number;        // 19 PC, 18 tablet
  radius: number;         // alcance del suelo en m
  lodFactor: number;      // subdividir si dist < lodFactor * tamaño
  segments: number;       // segmentos por lado de cada tesela
  maxTextures: number;
}

export class SatelliteTerrain {
  readonly group = new THREE.Group();
  private texCache = new Map<string, TexEntry>();
  private nodes = new Map<string, TileNode>();
  private queue: { key: string; z: number; x: number; y: number; pri: number }[] = [];
  private inflight = 0;
  private frame = 0;
  private lastFocus = new THREE.Vector3(1e9, 0, 0);
  private loader = new THREE.ImageBitmapLoader();
  private baseColor = new THREE.Color('#86a45c');
  /** A baja altura, las teselas cercanas se pintan de pasto liso (el satélite de cerca son manchas). */
  plainRadius = 0;
  /** Radio alrededor del foco donde otra malla (la maqueta) tapa el suelo: teselas completamente adentro se ocultan. */
  hideRadius = 0;
  private rootZ = 12;
  enabled = true;

  constructor(private heightAt: (x: number, z: number) => number, private opts: TerrainOptions, private anisotropy: number) {
    this.group.name = 'satellite-terrain';
    this.loader.setOptions({ imageOrientation: 'flipY' });
    this.loader.setCrossOrigin('anonymous');
  }

  private texKey(z: number, x: number, y: number) { return `${z}/${x}/${y}`; }

  private requestTex(z: number, x: number, y: number, pri: number) {
    const key = this.texKey(z, x, y);
    let e = this.texCache.get(key);
    if (!e) { e = { tex: null, loading: false, failed: false, used: this.frame }; this.texCache.set(key, e); }
    e.used = this.frame;
    // un fallo aislado (502, corte) se reintenta con espera creciente
    if (e.failed && (e.retryAt ?? 0) < performance.now()) e.failed = false;
    if (!e.tex && !e.loading && !e.failed) {
      const q = this.queue.find((t) => t.key === key);
      if (q) q.pri = Math.min(q.pri, pri); else this.queue.push({ key, z, x, y, pri });
    }
    return e;
  }

  private pump() {
    const MAX = 6;
    if (this.inflight >= MAX || !this.queue.length) return;
    this.queue.sort((a, b) => a.pri - b.pri);
    while (this.inflight < MAX && this.queue.length) {
      const t = this.queue.shift()!;
      const e = this.texCache.get(t.key);
      if (!e || e.tex || e.loading) continue;
      if (this.frame - e.used > 3) continue; // ya no se necesita
      e.loading = true; this.inflight++;
      this.loader.load(`${ESRI}/${t.z}/${t.y}/${t.x}`, (bmp) => {
        const tex = new THREE.Texture(bmp as unknown as HTMLImageElement);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false;
        tex.anisotropy = this.anisotropy;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        e.tex = tex; e.loading = false; this.inflight--;
      }, undefined, () => {
        e.failed = true; e.loading = false; this.inflight--;
        e.fails = (e.fails ?? 0) + 1; e.retryAt = performance.now() + [2, 5, 15, 60][Math.min(e.fails - 1, 3)] * 1000;
      });
    }
  }

  private buildMesh(z: number, x: number, y: number): TileNode {
    const seg = z >= 17 ? this.opts.segments : z >= 15 ? Math.max(8, this.opts.segments / 2) : 8;
    const n = seg + 1;
    // grilla + pollera (skirt) para tapar grietas entre LODs
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const lat0 = tileYToLat(y, z), lon0 = tileXToLon(x, z);
    const c = latLonToLocal(tileYToLat(y + 0.5, z), tileXToLon(x + 0.5, z));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const lat = tileYToLat(y + j / seg, z), lon = tileXToLon(x + i / seg, z);
      const p = latLonToLocal(lat, lon);
      pos.push(p.x - c.x, this.heightAt(p.x, p.z), p.z - c.z);
      uv.push(i / seg, 1 - j / seg);
    }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    // skirt
    const edge = (list: number[]) => {
      for (let k = 0; k + 1 < list.length; k++) {
        const a = list[k], b = list[k + 1];
        const base = pos.length / 3;
        pos.push(pos[a * 3], pos[a * 3 + 1] - 6, pos[a * 3 + 2], pos[b * 3], pos[b * 3 + 1] - 6, pos[b * 3 + 2]);
        uv.push(uv[a * 2], uv[a * 2 + 1], uv[b * 2], uv[b * 2 + 1]);
        idx.push(a, base, b, b, base, base + 1, a, b, base, b, base + 1, base);
      }
    };
    const top: number[] = [], bot: number[] = [], left: number[] = [], right: number[] = [];
    for (let i = 0; i < n; i++) { top.push(i); bot.push(seg * n + i); left.push(i * n); right.push(i * n + seg); }
    edge(top); edge(bot); edge(left); edge(right);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    void lat0; void lon0;
    const mat = new THREE.MeshStandardMaterial({ color: this.baseColor, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(c.x, 0, c.z);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    return { key: this.texKey(z, x, y), z, x, y, mesh, mat, shownTex: '' };
  }

  /** Recalcula el conjunto de teselas hoja para el foco dado. */
  update(focus: THREE.Vector3, camHeight: number) {
    if (!this.enabled) return;
    this.frame++;
    const moved = focus.distanceToSquared(this.lastFocus) > 9 || this.frame % 30 === 0;
    if (moved) {
      this.lastFocus.copy(focus);
      const wanted = new Set<string>();
      const ll = localToLatLon(focus.x, focus.z);
      const R = this.opts.radius;
      const corner0 = localToLatLon(focus.x - R, focus.z - R), corner1 = localToLatLon(focus.x + R, focus.z + R);
      const rz = this.rootZ;
      const tx0 = Math.floor(lonToTileX(corner0.lon, rz)), tx1 = Math.floor(lonToTileX(corner1.lon, rz));
      const ty0 = Math.floor(latToTileY(corner0.lat, rz)), ty1 = Math.floor(latToTileY(corner1.lat, rz));
      const leaves: [number, number, number, number][] = [];
      const visit = (z: number, x: number, y: number) => {
        const p0 = latLonToLocal(tileYToLat(y, z), tileXToLon(x, z)), p1 = latLonToLocal(tileYToLat(y + 1, z), tileXToLon(x + 1, z));
        const size = p1.x - p0.x;
        const dx = Math.max(p0.x - focus.x, 0, focus.x - p1.x), dz = Math.max(p0.z - focus.z, 0, focus.z - p1.z);
        const dist = Math.hypot(dx, dz, Math.max(0, camHeight - 30) * 0.7);
        if (dist > R) return;
        if (z < this.opts.maxZoom && dist < this.opts.lodFactor * size) {
          for (let k = 0; k < 4; k++) visit(z + 1, x * 2 + (k & 1), y * 2 + (k >> 1));
        } else leaves.push([z, x, y, dist]);
      };
      for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) visit(rz, x, y);
      void ll;
      for (const [z, x, y] of leaves) {
        const key = this.texKey(z, x, y);
        wanted.add(key);
        if (!this.nodes.has(key)) {
          const node = this.buildMesh(z, x, y);
          this.nodes.set(key, node);
          this.group.add(node.mesh);
        }
      }
      for (const [key, node] of this.nodes) if (!wanted.has(key)) {
        this.group.remove(node.mesh); node.mesh.geometry.dispose(); node.mat.dispose();
        if (node.mat.map && node.shownTex !== node.key) node.mat.map.dispose();
        this.nodes.delete(key);
      }
      this.leafDist = new Map(leaves.map(([z, x, y, d]) => [this.texKey(z, x, y), d]));
    }
    // texturas: la propia o la del ancestro más cercano cargado (con UV recortado)
    for (const node of this.nodes.values()) {
      const d = this.leafDist.get(node.key) ?? 1e6;
      // a pie, la maqueta cubre el círculo cercano: las teselas completamente adentro no se dibujan ni se piden
      const diag = (33037000 / 2 ** node.z) * 1.42;
      node.mesh.visible = !(this.hideRadius > 0 && d + diag < this.hideRadius);
      if (!node.mesh.visible) continue;
      if (this.plainRadius > 0 && node.z >= 17 && d < this.plainRadius) { this.fallbackOrBase(node, true, true); continue; }
      const own = this.requestTex(node.z, node.x, node.y, node.z < 15 ? -1 : d);
      if (own.tex) { this.setTex(node, node.key, own.tex, 0, 0, 1); continue; }
      if (own.failed) { this.fallbackOrBase(node, true); continue; }
      this.fallbackOrBase(node, false);
    }
    // cola acotada: solo las más prioritarias
    if (this.queue.length > 120) { this.queue.sort((a, b) => a.pri - b.pri); this.queue.length = 120; }
    this.pump();
    if (this.frame % 120 === 0) this.evict();
  }
  private leafDist = new Map<string, number>();

  private fallbackOrBase(node: TileNode, ownFailed: boolean, plain = false) {
    for (let up = 1; !plain && up <= node.z - this.rootZ + 3; up++) {
      const z = node.z - up; if (z < 1) break;
      const px = node.x >> up, py = node.y >> up;
      const key = this.texKey(z, px, py);
      const e = this.texCache.get(key);
      // pedir el padre directo (barato) para tener algo pronto
      if (up === 1 && !ownFailed) this.requestTex(z, px, py, -2);
      else if (e) e.used = this.frame;
      if (e?.tex) {
        const scale = 1 / 2 ** up;
        const ox = (node.x - (px << up)) * scale, oy = 1 - ((node.y - (py << up)) + 1) * scale;
        this.setTex(node, key + `#${node.key}`, e.tex, ox, oy, scale);
        return;
      }
      if (up === 1 && !ownFailed) continue;
    }
    if (node.shownTex !== '') { if (node.mat.map && node.shownTex !== node.key) node.mat.map.dispose(); node.mat.map = null; node.mat.color.copy(this.baseColor); node.mat.needsUpdate = true; node.shownTex = ''; }
  }

  private setTex(node: TileNode, id: string, src: THREE.Texture, ox: number, oy: number, scale: number) {
    if (node.shownTex === id) return;
    if (node.mat.map && node.shownTex !== node.key) node.mat.map.dispose(); // clon de fallback
    let t = src;
    if (scale !== 1) { t = src.clone(); t.offset.set(ox, oy); t.repeat.set(scale, scale); t.needsUpdate = true; }
    node.mat.map = t; node.mat.color.set(0xffffff); node.mat.needsUpdate = true; node.shownTex = id;
  }

  private evict() {
    if (this.texCache.size <= this.opts.maxTextures) return;
    const inUse = new Set<THREE.Texture>();
    for (const n of this.nodes.values()) if (n.mat.map) { inUse.add(n.mat.map); if (n.mat.map.source) for (const e of this.texCache.values()) if (e.tex && e.tex.source === n.mat.map.source) inUse.add(e.tex); }
    const entries = [...this.texCache.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of entries) {
      if (this.texCache.size <= this.opts.maxTextures * 0.8) break;
      if (e.loading || (e.tex && inUse.has(e.tex))) continue;
      if (e.tex) { e.tex.dispose(); (e.tex.image as ImageBitmap)?.close?.(); }
      this.texCache.delete(k);
    }
  }

  /** Cantidad de teselas visibles y texturas cargadas (para depurar). */
  stats() { let loaded = 0; for (const e of this.texCache.values()) if (e.tex) loaded++; return { tiles: this.nodes.size, textures: loaded, inflight: this.inflight, queued: this.queue.length }; }
}

/** ¿Hay satélite? Pide UNA tesela ESRI (la de Plaza Mitre a z17) con tiempo límite. Falla con CSP, sin red o por demora. */
export async function probeSatellite(lat: number, lon: number, timeoutMs = 4000): Promise<boolean> {
  const z = 17, x = Math.floor(lonToTileX(lon, z)), y = Math.floor(latToTileY(lat, z));
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = 0;
  const timeout = new Promise<boolean>((res) => { timer = window.setTimeout(() => { ac?.abort(); res(false); }, timeoutMs); });
  const req = fetch(`${ESRI}/${z}/${y}/${x}`, { mode: 'cors', credentials: 'omit', signal: ac?.signal })
    .then(async (r) => { if (!r.ok) return false; const b = await r.blob(); return b.size > 100; })
    .catch(() => false);
  const ok = await Promise.race([req, timeout]);
  clearTimeout(timer);
  return ok;
}
