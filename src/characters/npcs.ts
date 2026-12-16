// NPCs: familia (Tom, Barbara, Almendrita) que "da vueltas" cerca de la jugadora y la saluda, + peatones genéricos.
import * as THREE from 'three';
import type { CharactersApi, GameContext, RoadPath } from '../core/types';
import { CHARACTERS } from '../core/config';
import { buildFromLook, loadBase, type HumanoidRigEx } from './humanoid';
import { DEFAULT_LINES, LINES, lookFor, randomLook, type Lines, type Look } from './styles';
import { disposeSprite, makeBubble, makeLabel } from './sprites';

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

  /** nodos de calle a distancia <= r de (x,z) */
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

interface Npc {
  rig: HumanoidRigEx;
  look: Look;
  family: boolean;
  lines: Lines;
  pos: THREE.Vector3;
  heading: number;
  state: State;
  stateT: number;
  cooldown: number;
  road: number; idx: number; dir: 1 | -1;
  free: { x: number; z: number } | null; // destino libre (sin calles o plaza)
  offset: number;
  speed: number;
  label: THREE.Sprite | null;
  bubble: THREE.Sprite | null;
  bubbleT: number;
  lastLine: string;
  animAcc: number;
  hiddenT: number;
  stuckT: number;
  idleUntil: number;
  greetDist: number;
}

const FAMILY_RANGE = { min: 20, max: 80, respawnFar: 115, spawnMin: 25, spawnMax: 60 };
const CROWD_RANGE = { max: 150, respawnFar: 175, spawnMin: 45, spawnMax: 140 };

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

/** Solo para el banco de pruebas: mover un NPC a mano. */
export const debugNpcs = { place: (_id: string, _x: number, _z: number) => {}, list: () => [] as { id: string; state: string; x: number; z: number; bubble: boolean }[] };

export function createCharactersImpl(): CharactersApi {
  let ctx: GameContext;
  const npcs: Npc[] = [];
  const index = new RoadIndex();
  const frustum = new THREE.Frustum();
  const projM = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  let time = 0;
  let syncT = 0;

  const blocked = (x: number, z: number) => { try { return ctx.world.isBlocked(x, z); } catch { return false; } };
  const ground = (x: number, z: number) => { try { return ctx.world.groundHeight(x, z) || 0; } catch { return 0; } };
  const inView = (x: number, y: number, z: number) => frustum.containsPoint(tmp.set(x, y + 1, z));
  const playerPos = () => ctx.player?.position ?? new THREE.Vector3();
  const playerFlying = () => ctx.player && ctx.player.mode !== 'walk';

  function say(n: Npc, eagle: boolean) {
    const pool = eagle ? n.lines.eagle : n.lines.greet;
    let line = pool[(Math.random() * pool.length) | 0];
    if (line === n.lastLine && pool.length > 1) line = pool[(pool.indexOf(line) + 1) % pool.length];
    n.lastLine = line;
    if (n.bubble) { n.rig.root.remove(n.bubble); disposeSprite(n.bubble); }
    n.bubble = makeBubble(line);
    n.bubble.position.y = n.look.heightM + (n.label ? 0.42 : 0.18);
    n.rig.root.add(n.bubble);
    n.bubbleT = 3.8;
  }

  function placeAt(n: Npc, x: number, z: number, road = -1, idx = 0) {
    n.pos.set(x, ground(x, z), z);
    n.road = road; n.idx = idx; n.dir = Math.random() < 0.5 ? 1 : -1;
    if (road >= 0) {
      const pts = index.roads[road];
      n.idx = THREE.MathUtils.clamp(idx, 0, pts.length - 1);
    }
    n.free = null;
    n.state = 'wander';
    n.stuckT = 0;
    n.hiddenT = 0;
    n.rig.root.position.copy(n.pos);
  }

  /** reaparecer cerca de la jugadora, fuera de cámara */
  function respawn(n: Npc, rmin: number, rmax: number) {
    const p = playerPos();
    const ok = (x: number, z: number) => !blocked(x, z) && !inView(x, ground(x, z), z);
    const okLoose = (x: number, z: number) => !blocked(x, z);
    const r = index.randomInRing(p.x, p.z, rmin, rmax, ok) ?? index.randomInRing(p.x, p.z, rmin, rmax, okLoose);
    if (r) return placeAt(n, r.x, r.z, r.road, r.idx);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, d = rmin + Math.random() * (rmax - rmin);
      const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
      if (!blocked(x, z) && (i > 20 || !inView(x, ground(x, z), z))) return placeAt(n, x, z);
    }
    placeAt(n, p.x + rmin, p.z);
  }

  /** siguiente destino del paseo */
  function nextWaypoint(n: Npc): { x: number; z: number } {
    const p = playerPos();
    const maxR = n.family ? FAMILY_RANGE.max : CROWD_RANGE.max;
    if (n.road < 0 || index.empty) {
      if (!n.free) {
        // sin calles: pasear al azar alrededor de la jugadora
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * Math.PI * 2, d = (n.family ? 25 : 40) + Math.random() * (maxR - 30);
          const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
          if (!blocked(x, z)) { n.free = { x, z }; break; }
        }
        n.free ??= { x: n.pos.x + (Math.random() - 0.5) * 20, z: n.pos.z + (Math.random() - 0.5) * 20 };
      }
      return n.free;
    }
    const pts = index.roads[n.road];
    const a = pts[n.idx];
    // sobre la vereda: corrido a la derecha del sentido de marcha
    const prev = pts[THREE.MathUtils.clamp(n.idx - n.dir, 0, pts.length - 1)];
    let dx = a.x - prev.x, dz = a.z - prev.z;
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const tx = a.x - dz * n.offset, tz = a.z + dx * n.offset;
    return blocked(tx, tz) ? a : { x: tx, z: tz };
  }

  function advanceWaypoint(n: Npc) {
    const p = playerPos();
    if (n.road < 0 || index.empty) { n.free = null; return; }
    const pts = index.roads[n.road];
    const node = pts[n.idx];
    const maxR = n.family ? FAMILY_RANGE.max : CROWD_RANGE.max;
    const farAway = Math.hypot(node.x - p.x, node.z - p.z) > (n.family ? 40 : maxR * 0.8);
    // opciones: seguir, volver, o doblar en una esquina (nodos compartidos con otras calles)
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
      // volver hacia la jugadora
      pick = opts.reduce((best, o) => {
        const q = index.roads[o.road][o.idx], b = index.roads[best.road][best.idx];
        return Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? o : best;
      });
    } else {
      pick = opts.length > 1 && Math.random() < 0.45 ? opts[1 + ((Math.random() * (opts.length - 1)) | 0)] : opts[0];
    }
    n.road = pick.road; n.idx = pick.idx; n.dir = pick.dir;
    // de vez en cuando se queda un ratito parado
    if (Math.random() < (n.family ? 0.12 : 0.2)) { n.state = 'pause'; n.stateT = 1.5 + Math.random() * 3; }
  }

  function moveToward(n: Npc, tx: number, tz: number, speed: number, dt: number, stopAt: number): 'arrived' | 'moving' | 'blocked' {
    const dx = tx - n.pos.x, dz = tz - n.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= stopAt) return 'arrived';
    const step = Math.min(d - stopAt * 0.5, speed * dt);
    const nx = n.pos.x + (dx / d) * step, nz = n.pos.z + (dz / d) * step;
    if (blocked(nx, nz)) {
      // probar desviándose un poco
      for (const a of [0.6, -0.6, 1.2, -1.2]) {
        const c = Math.cos(a), s = Math.sin(a);
        const ux = (dx / d) * c - (dz / d) * s, uz = (dx / d) * s + (dz / d) * c;
        const ax = n.pos.x + ux * step, az = n.pos.z + uz * step;
        if (!blocked(ax, az)) {
          n.pos.x = ax; n.pos.z = az;
          n.heading = angleLerp(n.heading, Math.atan2(-ux, -uz), Math.min(1, dt * 6));
          return 'moving';
        }
      }
      return 'blocked';
    }
    n.pos.x = nx; n.pos.z = nz;
    n.heading = angleLerp(n.heading, Math.atan2(-dx, -dz), Math.min(1, dt * 6));
    return 'moving';
  }

  function face(n: Npc, x: number, z: number, dt: number) {
    n.heading = angleLerp(n.heading, Math.atan2(-(x - n.pos.x), -(z - n.pos.z)), Math.min(1, dt * 5));
  }

  function think(n: Npc, dt: number) {
    const p = playerPos();
    const distH = Math.hypot(p.x - n.pos.x, p.z - n.pos.z);
    const alt = p.y - ground(p.x, p.z);
    const flying = playerFlying() && alt > 4;
    n.cooldown -= dt;
    n.stateT -= dt;
    n.rig.lookUp = 0;

    // reacción al águila
    if (flying && distH < (n.family ? 50 : 28) && (n.state === 'wander' || n.state === 'pause' || n.state === 'lookup')) {
      if (n.state !== 'lookup') {
        n.state = 'lookup';
        n.stateT = n.family ? 4 + Math.random() * 2 : 2.5;
        if (!n.family && n.cooldown <= 0) { if (Math.random() < 0.3) say(n, true); n.cooldown = 25; }
      }
      if (n.family && n.cooldown <= 0) { say(n, true); n.cooldown = 7 + Math.random() * 4; }
    }
    if (n.family && !flying && n.cooldown <= 0 && distH < 18 && (n.state === 'wander' || n.state === 'pause')) {
      n.state = 'approach';
      n.stateT = 8;
    }

    switch (n.state) {
      case 'lookup': {
        face(n, p.x, p.z, dt);
        n.rig.lookUp = Math.min(1, Math.atan2(Math.max(0, alt), Math.max(distH, 1)) / 1.0);
        n.rig.setAnim(n.family ? 'wave' : 'idle');
        if (!flying || n.stateT <= 0 && distH > 30) { n.state = 'wander'; n.cooldown = Math.max(n.cooldown, 2); }
        if (n.stateT <= -6) n.state = 'wander';
        return;
      }
      case 'approach': {
        const r = moveToward(n, p.x, p.z, n.speed * 1.6, dt, n.greetDist);
        n.rig.setAnim(r === 'moving' ? 'run' : 'idle');
        if (r === 'arrived') { n.state = 'greet'; n.stateT = 3.5; say(n, false); }
        else if (r === 'blocked' || distH > 22 || n.stateT <= 0) { n.state = 'wander'; n.cooldown = 6; }
        return;
      }
      case 'greet': {
        face(n, p.x, p.z, dt);
        n.rig.setAnim('wave');
        if (n.stateT <= 0) { n.state = 'pause'; n.stateT = 1.2; n.cooldown = 18 + Math.random() * 10; }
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
        if (n.stuckT > 3) respawn(n, n.family ? FAMILY_RANGE.spawnMin : CROWD_RANGE.spawnMin, n.family ? FAMILY_RANGE.spawnMax : CROWD_RANGE.spawnMax);
        return;
      }
    }
  }

  async function makeNpc(look: Look, family: boolean, seed: number): Promise<Npc> {
    const rig = await buildFromLook(look, { shadows: family && ctx.quality === 'high', seed });
    const n: Npc = {
      rig, look, family, lines: LINES[look.id] ?? DEFAULT_LINES,
      pos: new THREE.Vector3(), heading: Math.random() * Math.PI * 2,
      state: 'wander', stateT: 0, cooldown: family ? 2 + Math.random() * 3 : Math.random() * 20,
      road: -1, idx: 0, dir: 1, free: null,
      offset: 2.2 + Math.random() * 2.2,
      speed: (look.heightM < 1.45 ? 1.05 : 1.25) * (0.85 + Math.random() * 0.3),
      label: null, bubble: null, bubbleT: 0, lastLine: '', animAcc: 0, hiddenT: 0, stuckT: 0, idleUntil: 0, greetDist: 2.6 + (seed % 3) * 0.9,
    };
    if (look.label) {
      n.label = makeLabel(look.name, look.shirt);
      n.label.position.y = look.heightM + 0.12;
      rig.root.add(n.label);
    }
    rig.root.traverse((o) => { o.userData.npc = look.id; });
    ctx.scene.add(rig.root);
    return n;
  }

  return {
    async init(c: GameContext) {
      ctx = c;
      index.sync(ctx.world?.roads ?? []);
      await loadBase();
      const fam = CHARACTERS.filter((d) => d.role === 'npc').map((d, i) => makeNpc(lookFor(d), true, i));
      const nCrowd = ctx.quality === 'low' ? 8 : 16;
      const crowd = Array.from({ length: nCrowd }, (_, i) => makeNpc(randomLook(i + 1), false, i + 7));
      const all = await Promise.all([...fam, ...crowd]);
      npcs.push(...all);
      familyRegistry.length = 0;
      familyRegistry.push(...all.filter((n) => n.family));
      debugNpcs.place = (id, x, z) => { const n = npcs.find((q) => q.look.id === id); if (n) { placeAt(n, x, z); n.heading = 0; } };
      debugNpcs.list = () => npcs.filter((n) => n.family).map((n) => ({ id: n.look.id, state: n.state, x: +n.pos.x.toFixed(1), z: +n.pos.z.toFixed(1), bubble: !!n.bubble }));
      ctx.camera.updateMatrixWorld();
      projM.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projM);
      for (const n of npcs) {
        if (n.family) respawn(n, 12, 35);
        else respawn(n, 15, CROWD_RANGE.spawnMax);
      }
    },

    update(dt: number) {
      if (!ctx) return;
      time += dt;
      syncT -= dt;
      if (syncT <= 0) { index.sync(ctx.world.roads ?? []); syncT = 2; }
      projM.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projM);
      const p = playerPos();
      const cam = ctx.camera.position;

      for (const n of npcs) {
        const distH = Math.hypot(p.x - n.pos.x, p.z - n.pos.z);
        const vis = inView(n.pos.x, n.pos.y, n.pos.z);
        // reaparecer si quedó muy lejos
        const R = n.family ? FAMILY_RANGE : CROWD_RANGE;
        n.hiddenT = vis ? 0 : n.hiddenT + dt;
        if (distH > R.respawnFar || (distH > R.max && n.hiddenT > 2)) {
          respawn(n, R.spawnMin, R.spawnMax);
          continue;
        }
        think(n, dt);
        // no encimarse con otros NPC
        for (const o of npcs) {
          if (o === n) continue;
          const dx = n.pos.x - o.pos.x, dz = n.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
          if (d2 < 1.0 && d2 > 1e-6) {
            const d = Math.sqrt(d2), push = (1 - d) * 0.5;
            const nx = n.pos.x + (dx / d) * push, nz = n.pos.z + (dz / d) * push;
            if (!blocked(nx, nz)) { n.pos.x = nx; n.pos.z = nz; }
          }
        }
        n.pos.y = ground(n.pos.x, n.pos.z);
        const root = n.rig.root;
        root.position.copy(n.pos);
        root.rotation.y = n.heading;

        // LOD de animación: lejos y fuera de cámara se actualiza menos seguido
        const dc = cam.distanceTo(n.pos);
        root.visible = dc < (n.family ? 400 : 220);
        n.animAcc += dt;
        const every = !vis ? 0.25 : dc > 70 ? 0.1 : dc > 35 ? 0.05 : 0;
        if (root.visible && n.animAcc >= every) { n.rig.update(n.animAcc); n.animAcc = 0; }

        if (n.label) {
          const show = dc < 30;
          n.label.visible = show;
          if (show) {
            const k = Math.max(1, dc / 9);
            n.label.scale.set((0.26 * k * n.label.material.map!.image.width) / n.label.material.map!.image.height, 0.26 * k, 1);
            n.label.material.opacity = THREE.MathUtils.clamp((30 - dc) / 6, 0, 1);
          }
        }
        if (n.bubble) {
          n.bubbleT -= dt;
          const img = n.bubble.material.map!.image as HTMLCanvasElement;
          const k = Math.max(1, dc / 7);
          const h = 0.0042 * img.height * k;
          n.bubble.scale.set((h * img.width) / img.height, h, 1);
          n.bubble.position.y = n.look.heightM + (n.label && n.label.visible ? 0.16 + n.label.scale.y : 0.18);
          n.bubble.material.opacity = Math.min(1, n.bubbleT * 2);
          if (n.bubbleT <= 0) { root.remove(n.bubble); disposeSprite(n.bubble); n.bubble = null; }
        }
      }
    },
  };
}
