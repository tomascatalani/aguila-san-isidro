// Carga de datos horneados (public/data) + consultas espaciales rápidas (altura, edificios).
export interface Meta {
  origin: { lat: number; lon: number };
  ext: { x0: number; z0: number; x1: number; z1: number };
  chunkSize: number;
  chunks: string[];
  kinds: string[];
  waterY: number;
  height: { x0: number; z0: number; step: number; nx: number; nz: number; file: string; scale: number };
  landmarks: { id: string; name: string; x: number; z: number }[];
  cathedral: { ring: number[] } | null;
}
/** [h, minH, kind, roof, x0, z0, x1, z1, ...] */
export type BuildingRec = number[];
export interface ChunkData { b: BuildingRec[]; r: number[][]; w: number[][]; t: number[] }

export const DATA_URL = `${import.meta.env.BASE_URL}data/`;

export async function loadJson<T>(file: string): Promise<T> {
  const r = await fetch(DATA_URL + file);
  if (!r.ok) throw new Error(`world: no pude cargar ${file} (${r.status})`);
  return r.json() as Promise<T>;
}

export class HeightField {
  private h: Int16Array;
  constructor(private m: Meta['height'], buf: ArrayBuffer) { this.h = new Int16Array(buf); }
  sample(x: number, z: number): number {
    const m = this.m;
    const fx = Math.max(0, Math.min(m.nx - 1.001, (x - m.x0) / m.step));
    const fz = Math.max(0, Math.min(m.nz - 1.001, (z - m.z0) / m.step));
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = j * m.nx + i, h = this.h;
    return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + m.nx] * (1 - u) + h[k + m.nx + 1] * u) * v) * m.scale;
  }
}

/** Polígono sólido (edificio o hito) con su altura de techo absoluta. */
export interface Solid { ring: Float32Array; minX: number; minZ: number; maxX: number; maxZ: number; top: number; ridge: number; }

export function pointInRing(x: number, z: number, r: ArrayLike<number>): boolean {
  let c = false;
  const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Grilla espacial de 16 m con los sólidos; consultas O(1) promedio. */
export class SolidIndex {
  private cells = new Map<number, Solid[]>();
  private readonly cs = 16;
  private key(ix: number, iz: number) { return (ix + 4096) * 8192 + (iz + 4096); }
  add(s: Solid) {
    const cs = this.cs;
    for (let ix = Math.floor(s.minX / cs); ix <= Math.floor(s.maxX / cs); ix++)
      for (let iz = Math.floor(s.minZ / cs); iz <= Math.floor(s.maxZ / cs); iz++) {
        const k = this.key(ix, iz);
        let a = this.cells.get(k);
        if (!a) this.cells.set(k, (a = []));
        a.push(s);
      }
  }
  find(x: number, z: number): Solid | null {
    const a = this.cells.get(this.key(Math.floor(x / this.cs), Math.floor(z / this.cs)));
    if (!a) return null;
    let best: Solid | null = null;
    for (const s of a) {
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      if (pointInRing(x, z, s.ring) && (!best || s.top > best.top)) best = s;
    }
    return best;
  }
}

export function makeSolid(ring: ArrayLike<number>, top: number, ridge = 0): Solid {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    minX = Math.min(minX, ring[i]); maxX = Math.max(maxX, ring[i]);
    minZ = Math.min(minZ, ring[i + 1]); maxZ = Math.max(maxZ, ring[i + 1]);
  }
  return { ring: Float32Array.from(ring), minX, minZ, maxX, maxZ, top, ridge };
}
