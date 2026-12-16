// HUD: brújula, minimapa, velocímetro/altímetro y "Estás cerca de".
// Convención de rumbo asumida: heading 0 = norte (-Z), creciendo en sentido HORARIO (π/2 = este, +X).
// Adelante = (sin h, -cos h). Si el player usa la convención contraria, cambiar HEADING_SIGN a -1.
import type { GameContext, Landmark, RoadPath } from '../core/types';
import { CHARACTERS } from '../core/config';
import { faceEl, faceImg, faceOk } from './faces';

export const HEADING_SIGN = 1;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
export { el };

/** Llama a fn con el ancho del elemento cada vez que cambia (sin leer layout por frame). */
export function watchSize(node: HTMLElement, fn: (w: number, h: number) => void) {
  if (typeof ResizeObserver === 'undefined') { const f = () => fn(node.clientWidth, node.clientHeight); addEventListener('resize', f); requestAnimationFrame(f); return; }
  new ResizeObserver((es) => { for (const e of es) fn(e.contentRect.width, e.contentRect.height); }).observe(node);
}

/** Rumbo (horario desde el norte) del vector (dx,dz). */
export const bearing = (dx: number, dz: number) => Math.atan2(dx, -dz);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface Target { x: number; z: number; icon: string; face?: string }

// ----------------------------------------------------------------------------- Brújula
const PX_PER_RAD = 4 * (180 / Math.PI); // 4 px por grado
export class Compass {
  root = el('div', 'ag-compass');
  private strip = el('div', 'ag-compass-strip');
  private target = el('div', 'ag-compass-target');
  private last = Infinity;
  private lastOff = Infinity;
  private targetKey = '';
  private half = 0; // medio ancho cacheado (evita forzar layout cada frame)
  constructor() {
    watchSize(this.root, (w) => { this.half = w / 2 - 14; this.lastOff = Infinity; });
    const labels = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
    let html = '';
    for (let rep = -1; rep <= 1; rep++) {
      for (let i = 0; i < 8; i++) {
        const deg = rep * 360 + i * 45;
        const cls = i === 0 ? 'ag-n' : i % 2 ? 'ag-minor' : '';
        html += `<span class="${cls}" style="left:${deg * 4}px">${labels[i]}</span>`;
      }
      for (let d = 0; d < 360; d += 15) if (d % 45) html += `<i style="left:${(rep * 360 + d) * 4}px"></i>`;
    }
    this.strip.innerHTML = html;
    this.root.append(this.strip, this.target, el('div', 'ag-compass-center'));
  }
  update(heading: number, px: number, pz: number, t: Target | null) {
    const h = wrap(heading * HEADING_SIGN);
    if (!(Math.abs(h - this.last) <= 0.002)) {
      this.strip.style.transform = `translateX(${-h * PX_PER_RAD}px)`;
      this.last = h;
    }
    if (t) {
      const rel = wrap(bearing(t.x - px, t.z - pz) - h);
      const off = Math.round(Math.max(-this.half, Math.min(this.half, rel * PX_PER_RAD)));
      const k = t.face ?? t.icon;
      if (this.targetKey !== k) { this.targetKey = k; this.target.replaceChildren(t.face ? faceEl(t.face, t.icon, 'ag-face ag-face-sm') : t.icon); }
      if (off !== this.lastOff) { this.target.style.transform = `translate(calc(-50% + ${off}px),-50%)`; this.lastOff = off; }
      this.target.style.opacity = '1';
    } else this.target.style.opacity = '0';
  }
}

// ----------------------------------------------------------------------------- Minimapa
interface RoadBox { r: RoadPath; minX: number; maxX: number; minZ: number; maxZ: number; major: number; seen: number }
const CELL = 250; // m, celda del índice espacial de calles
export class Minimap {
  root = el('div', 'ag-minimap');
  private canvas = el('canvas');
  private g = this.canvas.getContext('2d')!;
  private boxes: RoadBox[] = [];
  private roadsRef: RoadPath[] | null = null;
  private roadsLen = -1;
  private grid = new Map<number, RoadBox[]>();
  private big: RoadBox[] = []; // calles enormes: se revisan siempre
  private stamp = 0;
  private css = 0;
  private lastKey = '';
  private range = 250; // metros de radio (se suaviza)
  private acc = 1;
  constructor() {
    this.root.append(this.canvas);
    watchSize(this.root, (w) => { this.css = w; this.lastKey = ''; });
  }
  private static key(cx: number, cz: number) { return (cx + 32768) * 65536 + (cz + 32768); }
  /** Calles cuyo rectángulo toca el cuadrado de radio R, ordenadas por importancia. */
  private query(px: number, pz: number, R: number): RoadBox[] {
    const out: RoadBox[] = [];
    const st = ++this.stamp;
    for (const b of this.big) if (!(b.maxX < px - R || b.minX > px + R || b.maxZ < pz - R || b.minZ > pz + R)) { b.seen = st; out.push(b); }
    const x0 = Math.floor((px - R) / CELL), x1 = Math.floor((px + R) / CELL);
    const z0 = Math.floor((pz - R) / CELL), z1 = Math.floor((pz + R) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.grid.get(Minimap.key(cx, cz));
      if (!cell) continue;
      for (const b of cell) {
        if (b.seen === st) continue;
        b.seen = st;
        if (b.maxX < px - R || b.minX > px + R || b.maxZ < pz - R || b.minZ > pz + R) continue;
        out.push(b);
      }
    }
    return out.sort((a, b) => a.major - b.major);
  }
  private index(roads: RoadPath[]) {
    this.roadsRef = roads;
    this.roadsLen = roads.length;
    this.boxes = roads.filter((r) => r.points.length > 1).map((r) => {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const p of r.points) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
      const k = r.kind.toLowerCase();
      const major = /motorway|trunk|primary/.test(k) ? 2 : /secondary|tertiary|avenue|avenida/.test(k) ? 1 : /foot|path|cycle|pedestrian|steps|track/.test(k) ? -1 : 0;
      return { r, minX, maxX, minZ, maxZ, major, seen: 0 };
    });
    this.grid.clear();
    this.big = [];
    for (const b of this.boxes) {
      // calles muy largas (autopistas) se cortan poco: se indexan por su rectángulo, acotado
      const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL), z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 1500) { this.big.push(b); continue; }
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const k = Minimap.key(cx, cz);
        let cell = this.grid.get(k);
        if (!cell) this.grid.set(k, (cell = []));
        cell.push(b);
      }
    }
    this.lastKey = '';
  }
  update(dt: number, ctx: GameContext, landmarks: Landmark[], target: Target | null) {
    const { player, world } = ctx;
    const flying = player.mode !== 'walk';
    const want = flying ? 900 : 250;
    this.range += (want - this.range) * Math.min(1, dt * 2);
    this.acc += dt;
    if (this.acc < 1 / 15) return; // ~15 fps alcanza
    this.acc = 0;
    if (world.roads !== this.roadsRef || (world.roads?.length ?? 0) !== this.roadsLen) this.index(world.roads ?? []);

    const px = player.position.x, pz = player.position.z;
    const h = player.heading * HEADING_SIGN;
    // nada cambió (quieta, mismo rumbo y zoom): no se redibuja
    const key = `${Math.round(px * 2)},${Math.round(pz * 2)},${Math.round(h * 300)},${Math.round(this.range)},${flying},${target ? `${Math.round(target.x)},${Math.round(target.z)},${target.icon}` : ''},${landmarks.length}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const css = this.css || 150;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round(css * dpr);
    if (this.canvas.width !== size) { this.canvas.width = size; this.canvas.height = size; }
    const g = this.g;
    const c = size / 2;
    const s = c / this.range; // px por metro

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#b8e0a0';
    g.fillRect(0, 0, size, size);
    g.translate(c, c);
    g.rotate(-h);
    g.scale(s, s);
    g.translate(-px, -pz);

    const R = this.range * 1.45;
    g.lineCap = 'round'; g.lineJoin = 'round';
    const far = this.range > 500; // volando: menos detalle
    const styles: Record<number, [string, number]> = { [-1]: ['#e9f5df', 1.5], 0: ['#ffffff', far ? 1.5 : 3], 1: ['#fff3bf', far ? 3 : 4.5], 2: ['#ffd43b', far ? 4.5 : 6] };
    // contorno para las calles normales/grandes
    const near = this.query(px, pz, R);
    for (const pass of [0, 1]) {
      let cur = 99;
      g.beginPath();
      for (const b of near) {
        if (b.major < 0 && (pass === 0 || far)) continue;
        if (pass === 0 && far && b.major === 0) continue;
        if (b.major !== cur) {
          if (cur !== 99) g.stroke();
          cur = b.major;
          const [col, w] = styles[cur] ?? styles[0];
          g.strokeStyle = pass === 0 ? 'rgba(90,110,90,.55)' : col;
          g.lineWidth = (pass === 0 ? w + 2 : w) * dpr / s;
          g.beginPath();
        }
        const p = b.r.points;
        g.moveTo(p[0].x, p[0].z);
        for (let i = 1; i < p.length; i++) g.lineTo(p[i].x, p[i].z);
      }
      if (cur !== 99) g.stroke();
    }

    // Lugares
    g.setTransform(1, 0, 0, 1, 0, 0);
    const toScreen = (x: number, z: number) => {
      const dx = x - px, dz = z - pz;
      const r = dx * Math.cos(h) + dz * Math.sin(h);
      const f = dx * Math.sin(h) - dz * Math.cos(h);
      return { x: c + r * s, y: c - f * s };
    };
    g.font = `900 ${11 * dpr}px system-ui,sans-serif`;
    g.textAlign = 'center';
    for (const l of landmarks) {
      const p = toScreen(l.x, l.z);
      if (Math.hypot(p.x - c, p.y - c) > c - 4 * dpr) continue;
      g.beginPath(); g.arc(p.x, p.y, 5 * dpr, 0, Math.PI * 2);
      g.fillStyle = '#f06595'; g.fill();
      g.lineWidth = 2 * dpr; g.strokeStyle = '#fff'; g.stroke();
    }
    // Objetivo de misión (pegado al borde si está lejos)
    if (target) {
      let p = toScreen(target.x, target.z);
      const d = Math.hypot(p.x - c, p.y - c), max = c - 14 * dpr;
      if (d > max) p = { x: c + ((p.x - c) / d) * max, y: c + ((p.y - c) / d) * max };
      const img = target.face ? faceImg(target.face) : null;
      if (img && faceOk(img)) {
        const R = 13 * dpr;
        g.save(); g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.clip();
        g.drawImage(img, p.x - R, p.y - R, R * 2, R * 2); g.restore();
        g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.lineWidth = 3 * dpr; g.strokeStyle = '#ff6b00'; g.stroke();
      } else {
        if (img) this.lastKey = ''; // la foto todavía carga: volver a dibujar
        g.font = `${20 * dpr}px system-ui,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        g.textBaseline = 'middle';
        g.fillText(target.icon, p.x, p.y);
      }
    }
    // Norte en el borde
    const n = toScreen(px, pz - this.range * 2);
    const nd = Math.hypot(n.x - c, n.y - c), nr = c - 11 * dpr;
    const nx = c + ((n.x - c) / nd) * nr, ny = c + ((n.y - c) / nd) * nr;
    g.beginPath(); g.arc(nx, ny, 9 * dpr, 0, Math.PI * 2); g.fillStyle = '#e03131'; g.fill();
    g.fillStyle = '#fff'; g.font = `900 ${11 * dpr}px system-ui,sans-serif`; g.textBaseline = 'middle'; g.fillText('N', nx, ny + dpr * 0.5);

    // Jugadora: flecha (o águila) siempre hacia arriba
    g.translate(c, c);
    g.scale(dpr, dpr);
    g.beginPath();
    g.moveTo(0, -12); g.lineTo(9, 9); g.lineTo(0, 4); g.lineTo(-9, 9); g.closePath();
    g.fillStyle = flying ? '#ff6b00' : '#7048e8';
    g.lineWidth = 3; g.strokeStyle = '#fff';
    g.stroke(); g.fill();
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}

// ----------------------------------------------------------------------------- Velocímetro / altímetro
export class Gauges {
  root = el('div', 'ag-gauges');
  private spd = el('div');
  private alt = el('div');
  private txt = ['', ''];
  private acc = 0;
  constructor() { this.root.append(this.spd, this.alt); }
  update(dt: number, ctx: GameContext) {
    const fly = ctx.player.mode === 'fly';
    this.root.classList.toggle('ag-show', fly);
    this.acc += dt;
    if (!fly || this.acc < 0.2) return;
    this.acc = 0;
    const p = ctx.player.position;
    let ground = 0;
    try { ground = ctx.world.groundHeight(p.x, p.z); } catch { /* */ }
    const a = `⛰️ ${Math.max(0, Math.round(p.y - ground))}<small>m</small>`;
    const s = `💨 ${Math.round(Math.abs(ctx.player.speed) * 3.6)}<small>km/h</small>`;
    if (s !== this.txt[0]) this.spd.innerHTML = this.txt[0] = s;
    if (a !== this.txt[1]) this.alt.innerHTML = this.txt[1] = a;
  }
}

// ----------------------------------------------------------------------------- Lugar más cercano
export class PlaceToast {
  root = el('div', 'ag-place');
  /** segundos visible (en celular, menos: la voz ya dice el lugar) */
  duration = 5;
  /** para la voz: lugar nuevo cercano (y de quién es la casa, si es una casa) */
  onPlace: (l: Landmark, owner?: string) => void = () => {};
  private current = '';
  private timer = 0;
  private acc = 1;
  update(dt: number, ctx: GameContext, landmarks: Landmark[]) {
    if (this.timer > 0) { this.timer -= dt; if (this.timer <= 0) this.root.classList.remove('ag-show'); }
    this.acc += dt;
    if (this.acc < 0.5) return;
    this.acc = 0;
    const p = ctx.player.position;
    const maxD = ctx.player.mode === 'walk' ? 180 : 450;
    let best: Landmark | null = null, bd = maxD;
    for (const l of landmarks) {
      const d = Math.hypot(l.x - p.x, l.z - p.z);
      if (d < bd) { bd = d; best = l; }
    }
    const name = best?.name ?? '';
    if (best && name !== this.current) {
      this.root.innerHTML = '';
      const pill = el('div', 'ag-place-pill');
      const owner = CHARACTERS.find((c) => c.home && c.home === best!.id);
      if (owner) {
        const f = faceEl(owner.id, '🏠', 'ag-face ag-face-place');
        const color = (best as Landmark & { color?: string }).color;
        if (color) f.style.borderColor = color;
        pill.append(f);
      }
      const txt = el('div', 'ag-place-txt');
      txt.append(el('small', '', '📍 Estás cerca de'), Object.assign(el('b'), { textContent: name }));
      pill.append(txt);
      this.root.append(pill);
      this.root.classList.add('ag-show');
      this.timer = this.duration;
      this.onPlace(best, owner?.label ?? owner?.name);
    }
    // se vuelve a mostrar sólo si se alejó y volvió
    this.current = name;
  }
}
