// NPCs: familia (papá Tom, mamá Giuli, Barbara) que vive cerca de su casa y sale a recibir a la protagonista,
// + peatones genéricos que pasean por las calles.
import * as THREE from 'three';
import type { CharactersApi, GameContext, RoadPath } from '../core/types';
import { CHARACTERS, type CharacterDef } from '../core/config';
import { buildFromLook, type HumanoidRigEx } from './humanoid';
import { DEFAULT_LINES, LINES, lookFor, randomLook, spokenFor, type Line, type Lines, type Look, type Spoken } from './styles';
import { disposeSprite, makeBubble, makeLabel, makePortrait } from './sprites';

// ---------------------------------------------------------------- índice de calles
const SKIP_KINDS = /motorway|trunk|rail|river|waterway|construction|proposed/;

class RoadIndex {
  roads: { x: number; z: number }[][] = [];
  private grid = new Map<string, [number, number][]>();
  private cell = 40;
  private sourceLen = -1;

  sync(src: RoadPath[]) {
    if (src.length === this.sourceLen) return;
    this.sourceLen = src.length;
    this.roads = src.filter((r) => r.points.length >= 2 && !SKIP_KINDS.test(r.kind)).map((r) => r.points);
    this.grid.clear();
    this.roads.forEach((pts, ri) => pts.forEach((p, pi) => {
      const k = this.key(p.x, p.z);
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push([ri, pi]);
    }));
  }
  get empty() { return this.roads.length === 0; }
  private key(x: number, z: number) { return `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`; }

  near(x: number, z: number, r: number): [number, number][] {
    const out: [number, number][] = [];
    const c0 = Math.floor((x - r) / this.cell), c1 = Math.floor((x + r) / this.cell);
    const d0 = Math.floor((z - r) / this.cell), d1 = Math.floor((z + r) / this.cell);
    for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) {
      for (const e of this.grid.get(`${i},${j}`) ?? []) {
        const p = this.roads[e[0]][e[1]];
        if ((p.x - x) ** 2 + (p.z - z) ** 2 <= r * r) out.push(e);
      }
    }
    return out;
  }

  /** punto al azar sobre una calle, en el anillo [rmin, rmax] alrededor de (x,z) */
  randomInRing(x: number, z: number, rmin: number, rmax: number, ok: (px: number, pz: number) => boolean):
    { x: number; z: number; road: number; idx: number } | null {
    const cands = this.near(x, z, rmax + 40);
    for (let tries = 0; tries < 40 && cands.length; tries++) {
      const [ri, pi] = cands[(Math.random() * cands.length) | 0];
      const pts = this.roads[ri];
      const nj = pi + 1 < pts.length ? pi + 1 : pi - 1;
      const a = pts[pi], b = pts[nj], t = Math.random();
      const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
      const d = Math.hypot(px - x, pz - z);
      if (d < rmin || d > rmax || !ok(px, pz)) continue;
      return { x: px, z: pz, road: ri, idx: nj };
    }
    return null;
  }
}

// ---------------------------------------------------------------- NPC
type State = 'wander' | 'pause' | 'approach' | 'greet' | 'lookup';
type SayKind = 'greet' | 'eagle' | 'call';

interface Npc {
  rig: HumanoidRigEx;
  look: Look;
  def: CharacterDef | null;
  family: boolean;
  slot: number; // lugar en el abanico de bienvenida (-1, 0, 1…)
  lines: Lines;
  spoken: Spoken | null; // frases en voz alta (solo familia)
  /** paseo inicial por la plaza (hasta `strollUntil`, en segundos de juego) */
  strollUntil: number;
  strollAt: { x: number; z: number } | null;
  introPending: boolean;
  /** lugar de llegada delante de la nena (cacheado un ratito para que no tiemble) */
  slotPos: { x: number; z: number } | null;
  slotT: number;
  voicePending: SayKind | null;
  bubbleEmoji: string;
  pos: THREE.Vector3;
  heading: number; // = root.rotation.y (0 mira a -Z)
  state: State;
  stateT: number;
  cooldown: number;
  meetCooldown: number;
  road: number; idx: number; dir: 1 | -1;
  free: { x: number; z: number } | null;
  offset: number;
  speed: number;
  curSpeed: number;
  label: THREE.Sprite | null;
  portrait: THREE.Sprite | null;
  lookV: THREE.Vector3;
  bubble: THREE.Sprite | null;
  bubbleT: number;
  pendingLine: SayKind | null;
  lastLine: string;
  /** cuándo dijo cada frase (para no repetirla) */
  said: Map<string, number>;
  reslot: boolean;
  /** el punto elegido es el de "llamarla desde lo abierto" (CALL_DIST) */
  slotFar: boolean;
  /** ya se lo acomodó (fuera de cámara) en el borde del cuadro para que se lo vea venir */
  stagedT: number;
  animAcc: number;
  hiddenT: number;
  stuckT: number;
}

const FAMILY_RANGE = { max: 80, respawnFar: 115, spawnMin: 25, spawnMax: 60 };
const HOME_RANGE = { wander: 45, respawnFar: 120, meet: 150 };
const CROWD_RANGE = { max: 150, respawnFar: 175, spawnMin: 45, spawnMax: 140 };
const GREET_DIST = 2.75; // a 2,5–3 m de la nena, a un costado en pantalla (35–45° del eje cámara→nena)
const MAX_ANG = 0.87; // ≤50° del eje cámara→nena (más, queda pegado al borde de la pantalla)
const MIN_DIST = 2.5; // nunca más cerca que esto (frena antes; si ella se le acerca, da un pasito atrás)
const CALL_DIST = 4.2; // sin lugar bueno a la vista junto a ella (pared): la llama desde lo abierto, a 4–4,5 m
const RUN_SPEED = 4.5; // sale a recibirla corriendo…
const WALK_NEAR = 6; // …y los últimos 6 m camina
const WAVE_FROM = 12; // saluda con la mano mientras se acerca, desde 12 m
const LINE_COOLDOWN = 45; // la misma frase, el mismo personaje: no antes de 45 s
const LAND_NEAR = 40; // al aterrizar, solo se acercan los que están a menos de 40 m
const GREET_TIME = 7; // cubre la tarjeta "¡Encontraste…!" y el focusOn de 3 s de missions
const SAY_GAP = 6; // como máximo una frase hablada cada ~6 s entre todos
const STROLL = { secs: 100, homeMax: 700, rmin: 38, rmax: 58 };
const EAGLE_HOME = { alt: 60, dist: 90 };

function angleLerp(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/** Familia activa (para getNpcPositions). */
const familyRegistry: Npc[] = [];

/** Posiciones actuales de los NPC de la familia (role 'npc' de CHARACTERS), sin peatones. */
export function getNpcPositions(): { id: string; name: string; x: number; z: number }[] {
  return familyRegistry.map((n) => ({ id: n.look.id, name: n.look.name, x: n.pos.x, z: n.pos.z }));
}

/** Solo para el banco de pruebas. */
export const debugNpcs = {
  place: (_id: string, _x: number, _z: number, _h?: number) => {},
  /** que venga a saludar ya (sin esperar enfriamientos) */
  approach: (_id: string) => {},
  /** mayor diferencia entre la altura de los NPC y world.groundHeight (todos, también lejos/ocultos) */
  groundErr: () => ({ max: 0, n: 0 }),
  list: () => [] as { id: string; state: string; x: number; y: number; z: number; h: number; bubble: boolean; far: boolean; vis: boolean }[],
  said: [] as { t: number; id: string; text: string }[],
  paused: false,
};

export function createCharactersImpl(): CharactersApi {
  let ctx: GameContext;
  const npcs: Npc[] = [];
  const index = new RoadIndex();
  const frustum = new THREE.Frustum();
  const projM = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  let time = 0;
  let syncT = 0;
  let speakingUntil = 0; // turnos para hablar: un globito por vez
  let lastSaid = -1e9; // última frase dicha en voz alta (ctx.say)
  let lastFlight = -1e9; // último instante en que la nena volaba

  const blocked = (x: number, z: number) => { try { return ctx.world.isBlocked(x, z); } catch { return false; } };
  const ground = (x: number, z: number) => { try { return ctx.world.groundHeight(x, z) || 0; } catch { return 0; } };
  const inView = (x: number, y: number, z: number) => frustum.containsPoint(tmp.set(x, y + 1, z));
  const playerPos = () => ctx.player?.position ?? new THREE.Vector3();
  const playerFlying = () => !!ctx.player && ctx.player.mode !== 'walk';
  const homeOf = (n: Npc) => {
    const id = n.def?.home;
    if (!id || n.def?.behavior === 'roam') return null;
    return ctx.world?.landmarks?.find((l) => l.id === id) ?? null;
  };
  /** centro del paseo: su casa si la jugadora está lejos de ella; si no, la jugadora */
  const anchorOf = (n: Npc) => {
    const p = playerPos();
    if (n.strollAt && time < n.strollUntil) {
      // si la nena se va lejos de la plaza, el paseo termina: vuelve a su vida normal (casa / recibirla)
      if (Math.hypot(p.x - n.strollAt.x, p.z - n.strollAt.z) > 150) n.strollUntil = 0;
      else return { x: n.strollAt.x, z: n.strollAt.z, home: true };
    }
    const h = homeOf(n);
    if (h && Math.hypot(p.x - h.x, p.z - h.z) > HOME_RANGE.meet) return { x: h.x, z: h.z, home: true };
    return { x: p.x, z: p.z, home: false };
  };

  /** dice en voz alta una frase de la familia (como máximo una cada SAY_GAP s entre todos); devuelve el texto o null */
  function speak(n: Npc, kind: SayKind): string | null {
    if (!n.spoken || !ctx.say || time - lastSaid < SAY_GAP) return null;
    let sp = fresh(n, kind === 'eagle' ? n.spoken.eagle : kind === 'call' ? n.spoken.call ?? [] : n.spoken.greet, (t) => t);
    if (!sp.length && kind === 'call') sp = fresh(n, n.spoken.greet, (t) => t);
    if (!sp.length) return null;
    const t = sp[(Math.random() * sp.length) | 0];
    n.lastLine = t;
    n.said.set(t, time);
    lastSaid = time;
    try { ctx.say(t); } catch { /* la voz es opcional */ }
    if (import.meta.env.DEV) debugNpcs.said.push({ t: +time.toFixed(1), id: n.look.id, text: t });
    return t;
  }

  // ---------- globito: dentro de la pantalla, fuera del HUD, sin tapar a la nena ni la cara del familiar
  type Rect = { x0: number; y0: number; x1: number; y1: number };
  /** zonas del HUD en NDC (minimapa, misiones, brújula, botones, joystick…), medidas del DOM cada ~0,5 s */
  let hudRects: Rect[] = [];
  let hudT = 0;
  const HUD_SEL = '.ag-minimap, .ag-missions, .ag-compass, .ag-actions, .ag-joy, .ag-sound, .ag-mapbtn, .ag-banner.ag-show, .ag-place';
  function refreshHud() {
    hudRects = [];
    try {
      const cv = ctx.renderer.domElement.getBoundingClientRect();
      if (!ctx.uiRoot || cv.width < 10 || cv.height < 10) return;
      ctx.uiRoot.querySelectorAll<HTMLElement>(HUD_SEL).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.1) return;
        if (r.width * r.height > cv.width * cv.height * 0.5) return; // un contenedor de pantalla completa no cuenta
        const m = 6; // margen en px
        hudRects.push({
          x0: ((r.left - m - cv.left) / cv.width) * 2 - 1, x1: ((r.right + m - cv.left) / cv.width) * 2 - 1,
          y0: 1 - ((r.bottom + m - cv.top) / cv.height) * 2, y1: 1 - ((r.top - m - cv.top) / cv.height) * 2,
        });
      });
    } catch { /* sin DOM (tests): sin zonas */ }
  }
  const over = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  /** rectángulo en pantalla de un cuerpo (pies→cabeza, ±media) */
  function bodyRect(x: number, y0: number, y1: number, z: number, half: number): Rect | null {
    const cam = ctx.camera;
    tmp.set(x, y0, z).project(cam); if (tmp.z > 1) return null;
    const fx = tmp.x, fy = tmp.y;
    tmp.set(x, y1, z).project(cam); if (tmp.z > 1) return null;
    const hy = tmp.y;
    const hw = Math.max(0.02, Math.abs(hy - fy) * (half / Math.max(0.1, y1 - y0)) / (ctx.camera as THREE.PerspectiveCamera).aspect);
    return { x0: Math.min(fx, tmp.x) - hw, x1: Math.max(fx, tmp.x) + hw, y0: Math.min(fy, hy), y1: Math.max(fy, hy) };
  }
  const bubbleAnchor = new THREE.Vector3(), bubbleView = new THREE.Vector3();
  const MAX_BUBBLE_H = 0.3; // alto máximo del globito en NDC (de cerca no tapa media pantalla)
  function placeBubble(n: Npc, b: THREE.Sprite, dt: number) {
    const cam = ctx.camera as THREE.PerspectiveCamera;
    if (!cam.isPerspectiveCamera) { b.center.set(0.5, 0); return; }
    b.updateWorldMatrix(true, false);
    b.getWorldPosition(bubbleAnchor);
    bubbleView.copy(bubbleAnchor).applyMatrix4(cam.matrixWorldInverse);
    const depth = -bubbleView.z;
    if (depth < 0.3) return;
    bubbleAnchor.project(cam);
    const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    let H = b.scale.y / (depth * th);
    if (H > MAX_BUBBLE_H) { b.scale.multiplyScalar(MAX_BUBBLE_H / H); H = MAX_BUBBLE_H; }
    const W = b.scale.x / (depth * th * cam.aspect); // tamaño en NDC
    const ax = bubbleAnchor.x, ay = bubbleAnchor.y;
    const p = playerPos();
    const girl = playerFlying() ? null : bodyRect(p.x, p.y, p.y + 1.15, p.z, 0.25);
    const top = n.pos.y + n.rig.topY;
    const face = bodyRect(n.pos.x, top - 0.32, top, n.pos.z, 0.16);
    // del lado opuesto a la nena
    const girlX = girl ? (girl.x0 + girl.x1) / 2 : ax;
    const away = girlX < ax ? 1 : -1; // +1: la nena está a la izquierda → el globito hacia la derecha
    const area = W * H;
    const prev = b.userData.target as { cx: number; cy: number } | undefined;
    let best = { cx: 0.5, cy: 0 }, bc = Infinity;
    for (const cy of [0, 0.35, 0.7, 1.0]) {
      for (let i = -2; i <= 12; i++) {
        const cx = i / 10;
        const r: Rect = { x0: ax - cx * W, x1: ax + (1 - cx) * W, y0: ay - cy * H, y1: ay + (1 - cy) * H };
        const outX = Math.max(0, -0.98 - r.x0) + Math.max(0, r.x1 - 0.98), outY = Math.max(0, -0.98 - r.y0) + Math.max(0, r.y1 - 0.98);
        let c = ((outX * H + outY * W) / area) * 60;
        for (const h of hudRects) c += (over(r, h) / area) * 40;
        if (girl) c += (over(r, girl) / area) * 50;
        if (face) c += (over(r, face) / Math.max(1e-4, (face.x1 - face.x0) * (face.y1 - face.y0))) * 8;
        // preferido: encima de su cabeza, corrido hacia el lado contrario a la nena
        c += Math.abs(cx - (0.5 - 0.2 * away)) * 1.2 + cy * 1.5;
        if (prev && (Math.abs(prev.cx - cx) > 0.05 || Math.abs(prev.cy - cy) > 0.05)) c += 0.6; // no saltar de lugar
        if (c < bc) { bc = c; best = { cx, cy }; }
      }
    }
    b.userData.target = best;
    // suave: el globito se desliza a su lugar
    const k = b.userData.placed ? Math.min(1, dt * 8) : 1;
    b.userData.placed = true;
    b.center.set(b.center.x + (best.cx - b.center.x) * k, b.center.y + (best.cy - b.center.y) * k);
  }

  /** frases que este personaje no dijo en los últimos LINE_COOLDOWN s */
  function fresh<T>(n: Npc, pool: T[], key: (x: T) => string): T[] {
    return pool.filter((x) => time - (n.said.get(key(x)) ?? -1e9) >= LINE_COOLDOWN && key(x) !== n.lastLine);
  }

  function trySay(n: Npc, kind: SayKind): boolean {
    if (time < speakingUntil) { n.pendingLine = kind; return false; }
    n.pendingLine = null;
    const fast = (ctx.player?.speed ?? 0) > 3 && !playerFlying();
    let pool = fresh(n, kind === 'eagle' ? n.lines.eagle : kind === 'call' ? n.lines.call ?? [] : fast ? n.lines.running : n.lines.greet, (l: Line) => l.t);
    if (!pool.length && kind === 'call') pool = fresh(n, n.lines.greet, (l: Line) => l.t);
    if (!pool.length) return false; // ya dijo todo hace poco: saluda sin hablar
    const line = pool[(Math.random() * pool.length) | 0];
    n.lastLine = line.t;
    n.said.set(line.t, time);
    // familia: la frase se dice en voz alta (ella no lee) y el globito muestra lo mismo;
    // si otro acaba de hablar, queda pendiente y se dice apenas se pueda (mientras siga saludando)
    const said = speak(n, kind);
    n.voicePending = n.spoken && ctx.say && !said ? kind : null;
    if (n.bubble) { n.rig.root.remove(n.bubble); disposeSprite(n.bubble); }
    n.bubble = makeBubble(line.e, said ?? line.t);
    n.bubbleEmoji = line.e;
    n.rig.root.add(n.bubble);
    n.bubbleT = 3.2;
    speakingUntil = time + 2.6;
    return true;
  }

  function placeAt(n: Npc, x: number, z: number, road = -1, idx = 0) {
    n.pos.set(x, ground(x, z), z);
    n.road = road; n.idx = idx; n.dir = Math.random() < 0.5 ? 1 : -1;
    if (road >= 0) n.idx = THREE.MathUtils.clamp(idx, 0, index.roads[road].length - 1);
    n.free = null;
    n.state = 'wander';
    n.stuckT = 0;
    n.hiddenT = 0;
    n.rig.root.position.copy(n.pos);
  }

  /** reaparecer en un anillo alrededor de (cx,cz), fuera de cámara si se puede */
  /** presentación: el punto de calle del anillo más centrado en el cuadro (y sin edificios en el medio) */
  function placeCentered(n: Npc, cx: number, cz: number, rmin: number, rmax: number): boolean {
    const c = ctx.camera.position;
    const fwd = ctx.camera.getWorldDirection(new THREE.Vector3());
    const fa = Math.atan2(fwd.x, fwd.z);
    let best: { x: number; z: number; road: number; idx: number } | null = null, bestA = 0.5; // ±~29°
    for (let i = 0; i < 25; i++) {
      const r = index.randomInRing(cx, cz, rmin, rmax, (x, z) => !blocked(x, z) && inView(x, ground(x, z), z));
      if (!r) break;
      let da = Math.abs(Math.atan2(r.x - c.x, r.z - c.z) - fa);
      if (da > Math.PI) da = Math.PI * 2 - da;
      if (da < bestA && clearLine(c.x, c.z, r.x, r.z)) { bestA = da; best = r; }
    }
    if (!best) {
      // sin calle en el cono: un punto libre (plaza, vereda) delante de la cámara
      for (let i = 0; i < 40 && !best; i++) {
        const a = fa + (Math.random() - 0.5) * 0.8, d = rmin + Math.random() * (rmax - rmin);
        const pc = playerPos();
        const x = pc.x + Math.sin(a) * d, z = pc.z + Math.cos(a) * d;
        if (!blocked(x, z) && inView(x, ground(x, z), z) && clearLine(c.x, c.z, x, z)) best = { x, z, road: -1, idx: 0 };
      }
      if (!best) return false;
    }
    placeAt(n, best.x, best.z, best.road, best.idx);
    return true;
  }

  /** ubicar en una calle/vereda del anillo, a la vista de la cámara; false si no encontró lugar */
  function placeVisible(n: Npc, cx: number, cz: number, rmin: number, rmax: number): boolean {
    const c = ctx.camera.position;
    const r = index.randomInRing(cx, cz, rmin, rmax, (x, z) => !blocked(x, z) && inView(x, ground(x, z), z) && clearLine(c.x, c.z, x, z));
    if (!r) return false;
    placeAt(n, r.x, r.z, r.road, r.idx);
    return true;
  }

  function respawnAround(n: Npc, cx: number, cz: number, rmin: number, rmax: number) {
    const ok = (x: number, z: number) => !blocked(x, z) && !inView(x, ground(x, z), z);
    const r = index.randomInRing(cx, cz, rmin, rmax, ok) ?? index.randomInRing(cx, cz, rmin, rmax, (x, z) => !blocked(x, z));
    if (r) return placeAt(n, r.x, r.z, r.road, r.idx);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, d = rmin + Math.random() * (rmax - rmin);
      const x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
      if (!blocked(x, z) && (i > 20 || !inView(x, ground(x, z), z))) return placeAt(n, x, z);
    }
    placeAt(n, cx + rmin, cz);
  }

  function nextWaypoint(n: Npc): { x: number; z: number } {
    const a0 = n.family ? anchorOf(n) : playerPos();
    if (n.road < 0 || index.empty) {
      if (!n.free) {
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * Math.PI * 2, d = n.family ? 8 + Math.random() * 30 : 40 + Math.random() * 100;
          const x = a0.x + Math.sin(a) * d, z = a0.z + Math.cos(a) * d;
          if (!blocked(x, z)) { n.free = { x, z }; break; }
        }
        n.free ??= { x: n.pos.x + (Math.random() - 0.5) * 20, z: n.pos.z + (Math.random() - 0.5) * 20 };
      }
      return n.free;
    }
    const pts = index.roads[n.road];
    const a = pts[n.idx];
    const prev = pts[THREE.MathUtils.clamp(n.idx - n.dir, 0, pts.length - 1)];
    let dx = a.x - prev.x, dz = a.z - prev.z;
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const tx = a.x - dz * n.offset, tz = a.z + dx * n.offset; // vereda (a la derecha)
    return blocked(tx, tz) ? a : { x: tx, z: tz };
  }

  function advanceWaypoint(n: Npc, toward?: { x: number; z: number }) {
    if (n.road < 0 || index.empty) { n.free = null; return; }
    const anc = n.family ? anchorOf(n) : null;
    const a0 = toward ?? anc ?? playerPos();
    const pts = index.roads[n.road];
    const node = pts[n.idx];
    const lim = anc ? (anc.home ? HOME_RANGE.wander : 40) : CROWD_RANGE.max * 0.8;
    const farAway = !!toward || Math.hypot(node.x - a0.x, node.z - a0.z) > lim;
    type Opt = { road: number; idx: number; dir: 1 | -1 };
    const opts: Opt[] = [];
    const push = (road: number, idx: number, dir: 1 | -1) => {
      const ps = index.roads[road];
      if (idx + dir >= 0 && idx + dir < ps.length) opts.push({ road, idx: idx + dir, dir });
    };
    push(n.road, n.idx, n.dir);
    for (const [ri, pi] of index.near(node.x, node.z, 3)) {
      if (ri === n.road) continue;
      push(ri, pi, 1); push(ri, pi, -1);
    }
    if (!opts.length) push(n.road, n.idx, (-n.dir) as 1 | -1);
    let pick: Opt;
    if (farAway) {
      pick = opts.reduce((best, o) => {
        const q = index.roads[o.road][o.idx], b = index.roads[best.road][best.idx];
        return Math.hypot(q.x - a0.x, q.z - a0.z) < Math.hypot(b.x - a0.x, b.z - a0.z) ? o : best;
      });
    } else {
      pick = opts.length > 1 && Math.random() < 0.45 ? opts[1 + ((Math.random() * (opts.length - 1)) | 0)] : opts[0];
    }
    n.road = pick.road; n.idx = pick.idx; n.dir = pick.dir;
    if (!toward && Math.random() < (n.family ? 0.12 : 0.2)) { n.state = 'pause'; n.stateT = 1.5 + Math.random() * 3; }
  }

  function moveToward(n: Npc, tx: number, tz: number, speed: number, dt: number, stopAt: number): 'arrived' | 'moving' | 'blocked' {
    const dx = tx - n.pos.x, dz = tz - n.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= stopAt) return 'arrived';
    const step = Math.min(d - stopAt * 0.5, speed * dt);
    const nx = n.pos.x + (dx / d) * step, nz = n.pos.z + (dz / d) * step;
    if (blocked(nx, nz)) {
      for (const a of [0.6, -0.6, 1.2, -1.2]) {
        const c = Math.cos(a), s = Math.sin(a);
        const ux = (dx / d) * c - (dz / d) * s, uz = (dx / d) * s + (dz / d) * c;
        const ax = n.pos.x + ux * step, az = n.pos.z + uz * step;
        if (!blocked(ax, az)) {
          n.pos.x = ax; n.pos.z = az;
          n.curSpeed = step / Math.max(dt, 1e-4);
          n.heading = angleLerp(n.heading, Math.atan2(-ux, -uz), Math.min(1, dt * 6));
          return 'moving';
        }
      }
      return 'blocked';
    }
    n.pos.x = nx; n.pos.z = nz;
    n.curSpeed = step / Math.max(dt, 1e-4);
    n.heading = angleLerp(n.heading, Math.atan2(-dx, -dz), Math.min(1, dt * 6));
    return 'moving';
  }

  /** ¿se puede ir en línea recta sin atravesar edificios? */
  function clearLine(x0: number, z0: number, x1: number, z1: number): boolean {
    const d = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(d / 2);
    for (let i = 1; i < steps; i++) { const t = i / steps; if (blocked(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false; }
    return true;
  }

  function face(n: Npc, x: number, z: number, dt: number) {
    n.heading = angleLerp(n.heading, Math.atan2(-(x - n.pos.x), -(z - n.pos.z)), Math.min(1, dt * 5));
  }

  /** ¿qué tan malo es (x,z) para saludar? (Infinity = imposible). A un costado de la nena en pantalla, sin
   *  quedar detrás de ella, a la vista de la cámara, lejos de paredes y con el camino libre. */
  /** proyecta un punto (a la altura del pecho) a la pantalla: NDC en tmp; false si queda detrás de la cámara */
  function project(x: number, z: number, h = 1.2): boolean {
    tmp.set(x, ground(x, z) + h, z).project(ctx.camera);
    return tmp.z < 1;
  }

  /** costo de un punto de saludo: a un costado de la nena en pantalla, dentro del cuadro ACTUAL, visible y lejos de paredes */
  function slotCost(n: Npc, x: number, z: number, want = GREET_DIST): number {
    const p = playerPos(), cam = ctx.camera.position;
    if (blocked(x, z) || !clearLine(p.x, p.z, x, z)) return Infinity;
    const fx = p.x - cam.x, fz = p.z - cam.z, fl = Math.hypot(fx, fz) || 1;
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
    if (d < MIN_DIST - 0.05) return Infinity;
    // ángulo respecto del eje cámara→nena (0 = justo detrás de ella)
    const ang = Math.acos(THREE.MathUtils.clamp((dx * fx + dz * fz) / (d * fl), -1, 1));
    let cost = Math.abs(ang - 0.7) * 3 + Math.abs(d - want) * 0.8;
    if (ang > MAX_ANG) cost += 25 + (ang - MAX_ANG) * 20; // muy al costado: queda contra el borde de la pantalla
    if (want === GREET_DIST) {
      if (ang < 0.5) cost += 20; // escondido detrás de la nena
    } else if (project(p.x, p.z, 1.0)) {
      // de lejos: alcanza con que no quede tapado por ella en pantalla
      const sx = tmp.x;
      if (project(x, z, 1.0) && Math.abs(tmp.x - sx) < 0.16) cost += 20;
    }
    // dentro del cuadro actual y con margen (no en el borde)
    if (!project(x, z) || Math.abs(tmp.x) > 0.78 || tmp.y < -0.9 || tmp.y > 0.75) cost += 40;
    if (!clearLine(cam.x, cam.z, x, z)) cost += 20; // una casa entre la cámara y él
    // que no lo tapen los botones / joystick / minimapa (en el celular los botones ocupan abajo a la derecha)
    if (hudRects.length) {
      const g = ground(x, z), br = bodyRect(x, g, g + 1.7, z, 0.25);
      if (br) {
        const a = Math.max(1e-4, (br.x1 - br.x0) * (br.y1 - br.y0));
        let o = 0;
        for (const h of hudRects) o += over(br, h);
        cost += Math.min(1, o / a) * 30;
      }
    }
    // lejos de paredes
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (blocked(x + Math.cos(a) * 1.3, z + Math.sin(a) * 1.3)) cost += 1.5;
    }
    if (familyRegistry.some((o) => o !== n && o.slotPos && Math.hypot(o.slotPos.x - x, o.slotPos.z - z) < 1.4)) cost += 6;
    return cost;
  }

  /** eje cámara→nena (rumbo) */
  function camAxis(): number {
    const p = playerPos(), cam = ctx.camera.position;
    let fx = p.x - cam.x, fz = p.z - cam.z;
    if (Math.hypot(fx, fz) < 0.5) { const h = ctx.player?.heading ?? 0; fx = Math.sin(h); fz = -Math.cos(h); }
    return Math.atan2(fx, -fz); // convención: adelante = (sin a, -cos a)
  }

  /** lugar de llegada: a 2,5–3 m de la nena, a 35–45° del eje cámara→nena (a su izquierda o derecha en pantalla),
   *  dentro del cuadro actual, del lado libre y más lejos de paredes. Si contra una pared no hay ninguno bueno,
   *  un lugar abierto a 4–4,5 m desde donde la llama. Se recalcula seguido: si la cámara orbita, se reacomoda. */
  function slotTarget(n: Npc): { x: number; z: number } {
    if (n.slotPos && time < n.slotT) return n.slotPos;
    const p = playerPos();
    const base = camAxis();
    const pref = n.slot % 2 === 0 ? 1 : -1; // cada uno prefiere un lado (si están los dos libres)
    // si ya viene de un lado, ese lado (no cruzar por delante de ella)
    let side0 = pref;
    if (n.state === 'approach' || n.state === 'greet') {
      const rel = Math.atan2(n.pos.x - p.x, -(n.pos.z - p.z)) - base;
      side0 = Math.sin(rel) >= 0 ? 1 : -1;
    }
    let best: { x: number; z: number } | null = null, bestCost = Infinity;
    for (const side of [side0, -side0]) {
      for (const da of [0.7, 0.62, 0.78, 0.55, 0.85]) {
        for (const d of [GREET_DIST, 2.6, 3.0]) {
          const a = base + side * da;
          const x = p.x + Math.sin(a) * d, z = p.z - Math.cos(a) * d;
          const c = slotCost(n, x, z) + (side === side0 ? 0 : 0.8);
          if (c < bestCost) { bestCost = c; best = { x, z }; }
        }
      }
    }
    let far = false;
    if (bestCost > 9) {
      // contra una pared: mejor quedarse en lo abierto, a la vista, y llamarla
      let fb: { x: number; z: number } | null = null, fc = Infinity;
      for (const side of [side0, -side0]) {
        for (const da of [0.15, 0.25, 0.35, 0.5, 0.62, 0.75, 0.85]) {
          for (const d of [CALL_DIST, 4.0, 4.4]) {
            const a = base + side * da;
            const x = p.x + Math.sin(a) * d, z = p.z - Math.cos(a) * d;
            let c = slotCost(n, x, z, CALL_DIST);
            if (side !== side0) c += 0.8;
            // en lo abierto de verdad: castigar más las paredes cerca (a 2,5 m)
            for (let k = 0; k < 8 && Number.isFinite(c); k++) {
              const q = (k / 8) * Math.PI * 2;
              if (blocked(x + Math.cos(q) * 2.5, z + Math.sin(q) * 2.5)) c += 1.5;
            }
            if (c < fc) { fc = c; fb = { x, z }; }
          }
        }
      }
      if (fb && fc + 2 < bestCost) { best = fb; bestCost = fc; far = true; }
    }
    if (!best) {
      const dx = n.pos.x - p.x, dz = n.pos.z - p.z, L = Math.hypot(dx, dz) || 1;
      best = { x: p.x + (dx / L) * GREET_DIST, z: p.z + (dz / L) * GREET_DIST };
    }
    n.slotPos = best;
    n.slotFar = far;
    n.slotT = time + 0.4;
    return best;
  }

  /** viene de lejos y nadie lo ve: aparece justo afuera del borde del cuadro, adelante, del lado de su lugar,
   *  para entrar corriendo por dentro del cuadro (y no rodeando por detrás de la cámara) */
  function stageEntry(n: Npc): boolean {
    const p = playerPos();
    const tg = slotTarget(n);
    const base = camAxis();
    const side = Math.sin(Math.atan2(tg.x - p.x, -(tg.z - p.z)) - base) >= 0 ? 1 : -1;
    let best: { x: number; z: number } | null = null, bc = Infinity;
    for (const r of [12, 10.5, 13.5, 15, 17, 9]) {
      for (let k = 2; k <= 14; k++) {
        const a = base + side * k * 0.1;
        const x = p.x + Math.sin(a) * r, z = p.z - Math.cos(a) * r;
        if (!project(x, z, 0.9)) continue;
        const ax = tmp.x * side;
        if (ax < 1.04 || ax > 1.3) continue; // apenas afuera del borde lateral
        if (blocked(x, z) || !clearLine(x, z, tg.x, tg.z)) continue;
        project(x, z, 0); // los pies: que entre por encima de los botones de abajo (mapa, ¡Águila!)
        const c = Math.abs(r - 12) * 0.5 + Math.abs(ax - 1.1) * 4 + Math.max(0, -0.25 - tmp.y) * 25;
        if (c < bc) { bc = c; best = { x, z }; }
      }
    }
    if (!best) return false;
    n.pos.set(best.x, ground(best.x, best.z), best.z);
    n.heading = Math.atan2(-(tg.x - best.x), -(tg.z - best.z));
    n.stagedT = time;
    return true;
  }

  /** saludando: mira a la nena, girado un poco hacia la cámara (3/4) para que se le vea la cara */
  function faceGreet(n: Npc, dt: number) {
    const p = playerPos(), cam = ctx.camera.position;
    let ax = p.x - n.pos.x, az = p.z - n.pos.z;
    const al = Math.hypot(ax, az) || 1;
    let bx = cam.x - n.pos.x, bz = cam.z - n.pos.z;
    const bl = Math.hypot(bx, bz) || 1;
    ax /= al; az /= al; bx /= bl; bz /= bl;
    const x = ax + 0.7 * bx, z = az + 0.7 * bz;
    n.heading = angleLerp(n.heading, Math.atan2(-x, -z), Math.min(1, dt * 5));
  }

  function think(n: Npc, dt: number) {
    const p = playerPos();
    const distH = Math.hypot(p.x - n.pos.x, p.z - n.pos.z);
    const alt = p.y - ground(p.x, p.z);
    const flying = playerFlying() && alt > 4;
    n.cooldown -= dt;
    n.meetCooldown -= dt;
    n.stateT -= dt;
    n.rig.lookUp = 0;
    n.rig.waveArm = 0;
    n.curSpeed = 0;

    const home = homeOf(n);
    // el águila pasa bajo cerca de su casa: sale a la vereda y saluda mirando arriba
    const eagleHome = n.family && flying && !!home && alt < EAGLE_HOME.alt && Math.hypot(p.x - home.x, p.z - home.z) < EAGLE_HOME.dist;
    if (eagleHome && n.state !== 'lookup' && n.hiddenT > 0.3) placeVisible(n, home!.x, home!.z, 2, 35);
    // mientras vuela no la persiguen: se quedan en su vereda/plaza y saludan hacia arriba
    if (flying && n.state === 'approach') { n.state = 'wander'; n.slotPos = null; }
    if (flying && (distH < (n.family ? 50 : 28) || eagleHome)) {
      if (n.state !== 'lookup') {
        n.state = 'lookup';
        n.stateT = n.family ? 4 + Math.random() * 2 : 2.5;
        if (!n.family && n.cooldown <= 0) { if (Math.random() < 0.25) trySay(n, 'eagle'); n.cooldown = 25; }
      }
      if (n.family && n.cooldown <= 0 && trySay(n, 'eagle')) n.cooldown = 22 + Math.random() * 10;
    }
    if (n.family && !flying && (n.state === 'wander' || n.state === 'pause')) {
      const near = n.strollAt && time < n.strollUntil ? 35 : 25;
      // sale a recibirla si ella anda cerca de su casa; si no hay casa, cuando pasa cerca
      const meet = home ? Math.hypot(p.x - home.x, p.z - home.z) < HOME_RANGE.meet && n.meetCooldown <= 0 : false;
      // recién aterrizada: solo se acercan los que están cerca
      const landed = time - lastFlight < 10;
      if ((meet && distH < (landed ? LAND_NEAR : 160)) || (n.cooldown <= 0 && distH < (landed ? Math.min(near, LAND_NEAR) : near))) {
        n.state = 'approach'; n.stateT = 40; n.slotPos = null;
      }
    }

    switch (n.state) {
      case 'lookup': {
        face(n, p.x, p.z, dt);
        n.rig.lookUp = Math.min(1, Math.atan2(Math.max(0, alt), Math.max(distH, 1)));
        n.rig.setAnim(n.family ? 'wave' : 'idle');
        if (n.pendingLine) trySay(n, n.pendingLine);
        if (!flying || (!eagleHome && n.stateT <= 0 && distH > 30) || n.stateT <= -12) { n.state = 'wander'; n.cooldown = Math.max(n.cooldown, 2); }
        return;
      }
      case 'approach': {
        // viene de lejos y no se lo ve: que entre corriendo por el borde del cuadro
        if (n.hiddenT > 0.3 && distH > 9 && time - n.stagedT > 2.5) stageEntry(n);
        const tgt = slotTarget(n);
        const dT = Math.hypot(tgt.x - n.pos.x, tgt.z - n.pos.z);
        const run = dT > WALK_NEAR;
        const spd = run ? (n.look.build === 'kid' ? 3.2 : RUN_SPEED) : n.speed;
        let r: 'arrived' | 'moving' | 'blocked';
        if (dT > 20 && !clearLine(n.pos.x, n.pos.z, tgt.x, tgt.z) && n.road >= 0 && !index.empty) {
          // lejos y sin camino directo: ir por las calles hacia ella
          const wp = nextWaypoint(n);
          r = moveToward(n, wp.x, wp.z, spd, dt, 0.6);
          if (r === 'arrived') { advanceWaypoint(n, p); r = 'moving'; }
          if (r === 'blocked') { n.dir = (-n.dir) as 1 | -1; advanceWaypoint(n, p); }
        } else {
          r = moveToward(n, tgt.x, tgt.z, spd, dt, 0.3);
        }
        // nunca más cerca que MIN_DIST: si el paso lo dejó adentro, frena en el borde
        const ex = n.pos.x - p.x, ez = n.pos.z - p.z, eL = Math.hypot(ex, ez);
        if (eL < MIN_DIST && eL > 1e-3) { const k = MIN_DIST / eL; const qx = p.x + ex * k, qz = p.z + ez * k; if (!blocked(qx, qz)) { n.pos.x = qx; n.pos.z = qz; } }
        n.rig.setAnim(r === 'moving' ? (run ? 'run' : 'walk') : 'idle');
        n.rig.waveArm = distH < WAVE_FROM ? 1 : 0; // se lo ve venir saludando
        if (r === 'blocked') n.stuckT += dt; else n.stuckT = 0;
        const nearEnough = distH < (n.slotFar ? CALL_DIST + 0.4 : GREET_DIST + 0.5);
        if (r === 'arrived' || eL <= MIN_DIST + 0.05 || (nearEnough && r !== 'moving')) {
          n.state = 'greet'; n.stateT = GREET_TIME; n.reslot = false;
          trySay(n, n.slotFar ? 'call' : 'greet');
        } else if (n.stuckT > 2 || n.stateT <= 0 || (!homeOf(n) && distH > 30)) {
          n.state = 'wander'; n.cooldown = 6; n.meetCooldown = 30; n.stuckT = 0;
        }
        return;
      }
      case 'greet': {
        // si la cámara orbitó y quedó escondido (detrás de ella, fuera de cuadro o tapado), se reacomoda
        const tg = slotTarget(n);
        const bad = slotCost(n, n.pos.x, n.pos.z, n.slotFar ? CALL_DIST : GREET_DIST) > slotCost(n, tg.x, tg.z, n.slotFar ? CALL_DIST : GREET_DIST) + 6;
        const moved = (bad || n.reslot) && moveToward(n, tg.x, tg.z, n.speed * 1.4, dt, 0.35) === 'moving';
        n.reslot = moved;
        if (!moved && distH < MIN_DIST - 0.15 && distH > 1e-3) {
          // ella se le vino encima: un pasito atrás, sin darle la espalda
          const k = Math.min(0.9 * dt, MIN_DIST - distH) / distH;
          const qx = n.pos.x + (n.pos.x - p.x) * k, qz = n.pos.z + (n.pos.z - p.z) * k;
          if (!blocked(qx, qz)) { n.pos.x = qx; n.pos.z = qz; n.curSpeed = 0.9; }
        }
        if (!n.reslot) faceGreet(n, dt);
        n.rig.setAnim(n.reslot ? 'walk' : 'wave');
        if (n.pendingLine) trySay(n, n.pendingLine);
        if (distH > 8) n.stateT = Math.min(n.stateT, 0.3);
        if (n.stateT <= 0) {
          n.pendingLine = null;
          n.state = 'pause'; n.stateT = 1.2;
          n.cooldown = 45 + Math.random() * 10; // que el saludo no canse
          n.meetCooldown = 90;
        }
        return;
      }
      case 'pause': {
        n.rig.setAnim('idle');
        if (n.family && distH < 25) face(n, p.x, p.z, dt * 0.5);
        if (n.stateT <= 0) n.state = 'wander';
        return;
      }
      case 'wander': {
        const wp = nextWaypoint(n);
        const r = moveToward(n, wp.x, wp.z, n.speed, dt, 0.6);
        if (r === 'arrived') advanceWaypoint(n);
        if (r === 'blocked') {
          n.stuckT += dt;
          n.dir = (-n.dir) as 1 | -1;
          if (n.road >= 0) n.idx = THREE.MathUtils.clamp(n.idx + n.dir, 0, index.roads[n.road].length - 1);
          n.free = null;
        } else n.stuckT = 0;
        n.rig.setAnim(r === 'moving' ? 'walk' : 'idle');
        if (n.stuckT > 3) {
          const a = n.family ? anchorOf(n) : playerPos();
          respawnAround(n, a.x, a.z, n.family ? 10 : CROWD_RANGE.spawnMin, n.family ? 40 : CROWD_RANGE.spawnMax);
        }
        return;
      }
    }
  }

  async function makeNpc(look: Look, def: CharacterDef | null, slot: number, seed: number): Promise<Npc> {
    const family = !!def;
    const rig = await buildFromLook(look, { shadows: family && ctx.quality === 'high', seed });
    const n: Npc = {
      rig, look, def, family, slot, lines: LINES[look.id] ?? DEFAULT_LINES,
      spoken: family ? spokenFor(look.id, look.label ?? look.name) : null,
      strollUntil: 0, strollAt: null, introPending: false, slotPos: null, slotT: 0, voicePending: null, bubbleEmoji: '',
      pos: new THREE.Vector3(), heading: Math.random() * Math.PI * 2,
      state: 'wander', stateT: 0, cooldown: family ? 0.5 + Math.random() : Math.random() * 20, meetCooldown: 0,
      road: -1, idx: 0, dir: 1, free: null,
      offset: 2.2 + Math.random() * 2.2,
      speed: (look.build === 'kid' ? 1.0 : 1.25) * (0.85 + Math.random() * 0.3), curSpeed: 0,
      label: null, portrait: null, lookV: new THREE.Vector3(), bubble: null, bubbleT: 0, pendingLine: null, lastLine: '', said: new Map(), reslot: false, slotFar: false, stagedT: -1e9, animAcc: 0, hiddenT: 0, stuckT: 0,
    };
    if (look.showLabel && look.label) {
      n.label = makeLabel(look.label, look.shirt);
      n.label.position.y = rig.topY + 0.14;
      rig.root.add(n.label);
    }
    if (family && look.ring && rig.hasPhoto) {
      n.portrait = makePortrait(look.id, look.ring);
      n.portrait.visible = false;
      rig.root.add(n.portrait);
    }
    ctx.scene.add(rig.root);
    return n;
  }

  const api: CharactersApi = {
    async init(c: GameContext) {
      ctx = c;
      index.sync(ctx.world?.roads ?? []);
      const famDefs = CHARACTERS.filter((d) => d.role === 'npc');
      const fam = famDefs.map((d, i) => makeNpc(lookFor(d), d, i - (famDefs.length - 1) / 2, i));
      const nCrowd = ctx.quality === 'low' ? 6 : 14;
      const crowd = Array.from({ length: nCrowd }, (_, i) => makeNpc(randomLook(i + 1), null, 0, i + 7));
      const all = await Promise.all([...fam, ...crowd]);
      npcs.push(...all);
      familyRegistry.length = 0;
      familyRegistry.push(...all.filter((n) => n.family));
      debugNpcs.place = (id, x, z, h) => { const n = npcs.find((q) => q.look.id === id); if (n) { placeAt(n, x, z); n.heading = h ?? 0; n.state = 'pause'; n.stateT = 999; } };
      debugNpcs.approach = (id) => { const n = npcs.find((q) => q.look.id === id); if (n) { n.state = 'approach'; n.stateT = 40; n.slotPos = null; n.cooldown = 0; } };
      if (import.meta.env.DEV) {
        // solo en dev: para pruebas automáticas en el juego real (el render por software es muy lento)
        (window as unknown as Record<string, unknown>).__chars = { ctx, debug: debugNpcs, step: (dt: number, k: number) => { const pz = debugNpcs.paused; debugNpcs.paused = false; for (let i = 0; i < k; i++) api.update(dt); debugNpcs.paused = pz; } };
      }
      debugNpcs.groundErr = () => { let max = 0; for (const n of npcs) max = Math.max(max, Math.abs(n.rig.root.position.y - ground(n.pos.x, n.pos.z))); return { max: +max.toFixed(3), n: npcs.length }; };
      debugNpcs.list = () => npcs.filter((n) => n.family).map((n) => ({ id: n.look.id, state: n.state, x: +n.pos.x.toFixed(1), y: +n.pos.y.toFixed(2), z: +n.pos.z.toFixed(1), h: +n.heading.toFixed(2), bubble: !!n.bubble, far: n.slotFar, vis: inView(n.pos.x, n.pos.y, n.pos.z) }));
      ctx.camera.updateMatrixWorld();
      projM.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projM);
      // para que haya vida desde el primer minuto: el familiar que vive más cerca del inicio (Barbara, ~360 m)
      // empieza paseando por la plaza, a la vista, y después vuelve a su casa
      const p0 = playerPos();
      const start = { x: p0.x, z: p0.z };
      const nearest = npcs.filter((n) => n.family && homeOf(n)).map((n) => ({ n, d: Math.hypot(homeOf(n)!.x - start.x, homeOf(n)!.z - start.z) }))
        .sort((a, b) => a.d - b.d)[0];
      if (nearest && nearest.d < STROLL.homeMax) {
        nearest.n.strollAt = start;
        nearest.n.strollUntil = STROLL.secs;
        nearest.n.introPending = true;
      }
      for (const n of npcs) {
        if (n.family) {
          const h = homeOf(n);
          if (n.introPending) respawnAround(n, start.x, start.z, STROLL.rmin, STROLL.rmax); // se reubica a la vista en update
          else if (h) respawnAround(n, h.x, h.z, 3, 30); else respawnAround(n, playerPos().x, playerPos().z, 12, 35);
        } else respawnAround(n, playerPos().x, playerPos().z, 15, CROWD_RANGE.spawnMax);
      }
    },

    update(dt: number) {
      if (!ctx || debugNpcs.paused) return;
      time += dt;
      syncT -= dt;
      if (syncT <= 0) { index.sync(ctx.world.roads ?? []); syncT = 2; }
      projM.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projM);
      const p = playerPos();
      const cam = ctx.camera.position;
      const flyingNow = playerFlying();
      hudT -= dt;
      if (hudT <= 0) { refreshHud(); hudT = 0.5; }
      if (flyingNow) lastFlight = time;

      for (const n of npcs) {
        if (n.introPending && n.strollAt) {
          // las calles llegan de a poco: reintentar ubicarla a la vista hasta encontrar lugar
          // (desde el centro de la jugadora, cuando la cámara ya está ubicada detrás de ella)
          if (time > 20) n.introPending = false;
          else if (time > 0.4 && placeCentered(n, p.x, p.z, STROLL.rmin, STROLL.rmax)) { n.introPending = false; n.heading = Math.atan2(-(p.x - n.pos.x), -(p.z - n.pos.z)); }
        }
        const distH = Math.hypot(p.x - n.pos.x, p.z - n.pos.z);
        const vis = inView(n.pos.x, n.pos.y, n.pos.z);
        n.hiddenT = vis ? 0 : n.hiddenT + dt;
        if (n.family) {
          const a = anchorOf(n);
          const dA = Math.hypot(a.x - n.pos.x, a.z - n.pos.z);
          if (a.home) {
            // la jugadora está lejos: vuelve a su casa (si nadie lo ve, aparece directamente allá)
            if (dA > HOME_RANGE.respawnFar && n.hiddenT > 1) { respawnAround(n, a.x, a.z, 3, 30); continue; }
          } else if (n.state === 'approach' && distH > 50 && n.hiddenT > 1) {
            // viene a recibirla desde lejos: acortar camino fuera de cámara
            const h = homeOf(n);
            const dir = h ? Math.atan2(h.x - p.x, h.z - p.z) : Math.random() * Math.PI * 2;
            const r = 30 + Math.random() * 8;
            const x = p.x + Math.sin(dir) * r, z = p.z + Math.cos(dir) * r;
            if (!blocked(x, z) && !inView(x, ground(x, z), z)) n.pos.set(x, ground(x, z), z);
          } else if (!flyingNow && n.state !== 'approach' && (distH > FAMILY_RANGE.respawnFar || (distH > FAMILY_RANGE.max && n.hiddenT > 2))) {
            respawnAround(n, p.x, p.z, FAMILY_RANGE.spawnMin, FAMILY_RANGE.spawnMax);
            continue;
          }
        } else if (distH > CROWD_RANGE.respawnFar || (distH > CROWD_RANGE.max && n.hiddenT > 2)) {
          respawnAround(n, p.x, p.z, CROWD_RANGE.spawnMin, CROWD_RANGE.spawnMax);
          continue;
        }
        think(n, dt);
        // la siguen con la mirada cuando anda cerca (la familia desde más lejos)
        if (!playerFlying() && distH < (n.family ? 12 : 5)) n.rig.lookAt = n.lookV.set(p.x, p.y + 0.82, p.z);
        else n.rig.lookAt = null;
        if (n.voicePending) {
          if (n.state !== 'greet' && n.state !== 'lookup') n.voicePending = null;
          else {
            const t = speak(n, n.voicePending);
            if (t) {
              n.voicePending = null;
              if (n.bubble) { n.rig.root.remove(n.bubble); disposeSprite(n.bubble); }
              n.bubble = makeBubble(n.bubbleEmoji, t);
              n.rig.root.add(n.bubble);
              n.bubbleT = 3.2;
            }
          }
        }
        // no encimarse con otros NPC ni con la jugadora
        for (const o of npcs) {
          if (o === n) continue;
          const dx = n.pos.x - o.pos.x, dz = n.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
          if (d2 < 0.81 && d2 > 1e-6) {
            const d = Math.sqrt(d2), push = (0.9 - d) * 0.5;
            const nx = n.pos.x + (dx / d) * push, nz = n.pos.z + (dz / d) * push;
            if (!blocked(nx, nz)) { n.pos.x = nx; n.pos.z = nz; }
          }
        }
        // nadie se le encima: la familia nunca a menos de MIN_DIST (llegue como llegue, o si ella camina hacia él);
        // los peatones, a 1,2 m. Si atrás hay pared, se corre de costado.
        const dNow = Math.hypot(p.x - n.pos.x, p.z - n.pos.z);
        const minD = n.family ? MIN_DIST : 1.2;
        if (!playerFlying() && dNow < minD && dNow > 1e-3) {
          const ux = (n.pos.x - p.x) / dNow, uz = (n.pos.z - p.z) / dNow;
          for (const a of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
            const c = Math.cos(a), si = Math.sin(a);
            const vx = ux * c - uz * si, vz = ux * si + uz * c;
            const qx = p.x + vx * minD, qz = p.z + vz * minD;
            if (!blocked(qx, qz)) { n.pos.x = qx; n.pos.z = qz; break; }
          }
        }
        n.pos.y = ground(n.pos.x, n.pos.z);
        const root = n.rig.root;
        root.position.copy(n.pos);
        root.rotation.y = n.heading;
        n.rig.setSpeed(n.curSpeed);

        const dc = cam.distanceTo(n.pos);
        root.visible = dc < (n.family ? 400 : 220);
        n.animAcc += dt;
        const every = !vis ? 0.25 : dc > 70 ? 0.1 : dc > 35 ? 0.05 : 0;
        if (root.visible && n.animAcc >= every) { n.rig.update(n.animAcc); n.animAcc = 0; }

        // de cerca: etiqueta con el nombre; de lejos (>6 m): retrato redondo de tamaño casi fijo en pantalla
        if (n.label) {
          const show = dc < (n.portrait ? 9 : 30) && !n.bubble; // la etiqueta se oculta mientras habla
          n.label.visible = show;
          if (show) {
            const k = Math.max(1, dc / 9);
            const img = n.label.material.map!.image as HTMLCanvasElement;
            n.label.scale.set((0.26 * k * img.width) / img.height, 0.26 * k, 1);
            n.label.material.opacity = n.portrait ? THREE.MathUtils.clamp((9 - dc) / 2, 0, 1) : THREE.MathUtils.clamp((30 - dc) / 6, 0, 1);
          }
        }
        if (n.portrait) {
          const a = THREE.MathUtils.clamp((dc - 6) / 3, 0, 1);
          n.portrait.visible = a > 0.01 && !n.bubble && dc < 260;
          if (n.portrait.visible) {
            const sz = THREE.MathUtils.clamp(0.075 * dc, 0.5, 9);
            const img = n.portrait.material.map!.image as HTMLCanvasElement;
            n.portrait.scale.set((sz * img.width) / img.height, sz, 1);
            n.portrait.position.y = n.rig.topY + 0.12 + 0.006 * dc;
            n.portrait.material.opacity = a;
          }
        }
        if (n.bubble) {
          n.bubbleT -= dt;
          const img = n.bubble.material.map!.image as HTMLCanvasElement;
          const k = Math.max(1, dc / 7);
          const h = 0.0042 * img.height * k;
          n.bubble.scale.set((h * img.width) / img.height, h, 1);
          n.bubble.position.y = n.rig.topY + 0.14;
          n.bubble.material.opacity = Math.min(1, n.bubbleT * 2);
          placeBubble(n, n.bubble, dt);
          if (n.bubbleT <= 0) { root.remove(n.bubble); disposeSprite(n.bubble); n.bubble = null; }
        }
      }
    },
  };
  return api;
}
