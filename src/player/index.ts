// Jugador: Almendrita (4 años) en tercera persona + transformación en águila + vuelo + cámara 360°.
// Todo pensado para una nena chiquita: nada brusco, imposible trabarse o perderse.
import * as THREE from 'three';
import type { GameContext, HumanoidAnim, HumanoidRig, PlayerApi, PlayerMode } from '../core/types';
import { BOUNDS, latLonToLocal } from '../core/geo';
import { CHARACTERS } from '../core/config';
import { placeholderGirl } from './girl';
import { loadEagle, type EagleModel } from './eagle';
import { EdgeCurtain, SparkTrail, TransformFx, WindStreaks, glowSprite } from './fx';
import { PlayerAudio } from './audio';

// ---------- parámetros de sensación ----------
const GIRL_H = CHARACTERS.find((c) => c.id === 'nena')?.heightM ?? 1.05;
const WALK_SPEED = 2.6;      // m/s
const RUN_SPEED = 6.0;       // m/s (botón Correr)
const JOY_RUN = 5.0;         // m/s (joystick a fondo)
const GROUND_ACCEL = 16;
const AIR_ACCEL = 6;
const GRAVITY = 18;
const JUMP_H = 0.9;          // m
const JUMP_V = Math.sqrt(2 * GRAVITY * JUMP_H);
const BODY_R = 0.25;

const FLY_CRUISE = 19;      // crucero sin tocar nada (~20 m/s planeando)
const FLY_MIN = 7;
const FLY_MAX = 58;
const FLY_CEIL = 600;        // m
const FLY_CLEAR = 6;         // m sobre la superficie (copas de árboles incluidas)
const TURN_RATE = 1.15;      // rad/s por rad de alabeo
const MAX_BANK = 0.95;
const EAGLE_R = 2.0;         // radio de "no tocar paredes"

const TO_FLY_DUR = 1.0;
const TO_WALK_DUR = 0.9;
const EDGE_MARGIN = 250;

const CAM_PITCH_MIN = -0.45;
const CAM_PITCH_MAX = 1.35;
const BASE_FOV = 65;
const BASE_HFOV = 90;        // FOV horizontal buscado en pantallas anchas

const TAU = Math.PI * 2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, t: number) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function localBounds() {
  const nw = latLonToLocal(BOUNDS.north, BOUNDS.west);
  const se = latLonToLocal(BOUNDS.south, BOUNDS.east);
  return { minX: nw.x, maxX: se.x, minZ: nw.z, maxZ: se.z };
}

interface Landing { t: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; p2: THREE.Vector3; p3: THREE.Vector3; prev: THREE.Vector3; }

export function createPlayer(): PlayerApi {
  let ctx!: GameContext;
  const B = localBounds();

  const pos = new THREE.Vector3();
  let mode: PlayerMode = 'walk';

  // caminar
  const vel = new THREE.Vector3();
  let facing = 0;
  let grounded = true;
  let jumpHeld = false;
  let curAnim: HumanoidAnim | null = null;

  // volar
  let heading = 0, pitch = 0, bank = 0, flySpeed = FLY_CRUISE;
  let takeoffT = 0;
  let land: Landing | null = null;
  let flapSoundT = 0;
  let tuck = 0;
  let needS = -Infinity;     // altura necesaria suavizada (robusta a superficies ruidosas)
  let climbAssist = 0;
  let avoidBank = 0, avoidSide = 0, avoidHold = 0, sideT = 0, sideL = 0, sideR = 0, aheadFrame = 0;
  const AHEAD_T = [0.15, 0.35, 0.6, 1.0, 1.5, 2.1];
  const aheadSh = new Array<number>(AHEAD_T.length).fill(NaN);

  // transformación
  let transDir: 'toFly' | 'toWalk' = 'toFly';
  let transT = 0;

  // cámara
  let camYaw = 0, camPitch = 0.25, camDist = 3.5, lookIdle = 10, camPitchAuto = 0;
  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  let camInit = false;
  let glideSign = 1;
  const kbKeys = new Set<string>();
  let kbWalk = false, kbStraightT = 0;
  let lastBaseFov = BASE_FOV;
  const tune = { flyDist: 2.4, flyPitch: 0.34 }; // cerca y un poco desde arriba: águila ≥20% del alto en celular apaisado
  const KB_TURN = 1.75; // rad/s: ←/→ giran la vista (~100°/s): giro con A/D o flechas (la cámara acompaña)
  let focusReq: { x: number; z: number; t: number; yaw: number; side: number; replan: number; npc: string | null; npcT: number } | null = null;
  let reframeT = 0; // tras volver a ser nena: encuadre normal de a pie en ~1 s
  const WALK_PITCH = 0.15;
  let ctrlYaw = 0, stickIdle = 1, followRamp = 0, camYawAuto = 0, whiskerT = 0, girlAlpha = 1;
  let girlMats: THREE.Material[] = [];
  let fov = BASE_FOV;
  let camRoll = 0, lookUpS = 0;

  // visuales
  const girlHolder = new THREE.Group();
  const eagleHolder = new THREE.Group();
  eagleHolder.rotation.order = 'YXZ';
  let rig!: HumanoidRig;
  let eagle!: EagleModel;
  let fx!: TransformFx;
  let trail!: SparkTrail;
  let wind!: WindStreaks;
  let curtain!: EdgeCurtain;
  const halo = glowSprite();
  let audio: PlayerAudio | null = null;

  // ---------- mundo (tolerante a errores) ----------
  const W = () => ctx.world;
  // memo por cuadro: en el mundo real estas consultas pueden ser raycasts contra teselas
  const memoG = new Map<number, number>(), memoS = new Map<number, number>(), memoB = new Map<number, boolean>(), memoL = new Map<number, number>();
  const key = (x: number, z: number) => Math.round(x * 20) * 1e7 + Math.round(z * 20);
  const ground = (x: number, z: number) => {
    const k = key(x, z); const m = memoG.get(k); if (m !== undefined) return m;
    let v = 0; try { v = num(W().groundHeight(x, z)); } catch { /* */ }
    memoG.set(k, v); return v;
  };
  const surface = (x: number, z: number) => {
    const k = key(x, z); const m = memoS.get(k); if (m !== undefined) return m;
    let v = NaN; try { v = W().surfaceHeight(x, z); } catch { /* */ }
    if (!Number.isFinite(v)) v = ground(x, z);
    memoS.set(k, v); return v;
  };
  const isBlk = (x: number, z: number) => {
    const k = key(x, z); const m = memoB.get(k); if (m !== undefined) return m;
    let v = false; try { v = !!W().isBlocked(x, z); } catch { /* */ }
    memoB.set(k, v); return v;
  };
  /** altura donde se apoya la nena: el techo si está arriba de un edificio, si no el suelo */
  /** Altura de lo sólido en (x,z): suelo si está libre; si está bloqueado, el obstáculo bajo (auto, banco,
   *  cerco…) cuando el mundo lo informa, si no el techo. Una copa de árbol sobre un auto NO es techo. */
  const solid = (x: number, z: number) => {
    if (!isBlk(x, z)) return ground(x, z);
    const k = key(x, z); const m = memoL.get(k); if (m !== undefined) return m;
    const g = ground(x, z);
    let v = NaN;
    const w = W();
    if (typeof w.lowObstacleHeight === 'function') { try { v = w.lowObstacleHeight(x, z); } catch { /* */ } }
    if (!(Number.isFinite(v) && v > g + 0.05)) {
      const sf = surface(x, z);
      v = sf > g + 0.05 ? sf : g + 30; // bloqueado sin altura conocida (p.ej. tronco sin copa): pared alta
    }
    memoL.set(k, v); return v;
  };
  function support(x: number, z: number, y: number) {
    if (isBlk(x, z)) { const s = solid(x, z); if (y >= s - 0.6) return s; }
    return ground(x, z);
  }
  const RING = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function blockedAt(x: number, z: number, y: number, r = BODY_R) {
    if (r <= 0) return isBlk(x, z) && y < solid(x, z) - 0.6;
    for (const [dx, dz] of RING) {
      const px = x + dx * r, pz = z + dz * r;
      if (isBlk(px, pz) && y < solid(px, pz) - 0.6) return true;
    }
    return false;
  }
  const inBounds = (x: number, z: number, m: number) => x > B.minX + m && x < B.maxX - m && z > B.minZ + m && z < B.maxZ - m;
  function clampBounds(p: THREE.Vector3, m = 2) {
    p.x = clamp(p.x, B.minX + m, B.maxX - m);
    p.z = clamp(p.z, B.minZ + m, B.maxZ - m);
  }
  const isWaterAt = (x: number, z: number) => {
    const w = W();
    if (typeof w.isWater === 'function') { try { return !!w.isWater(x, z); } catch { /* */ } }
    if (typeof w.waterLevel === 'number' && Number.isFinite(w.waterLevel)) return !isBlk(x, z) && ground(x, z) < w.waterLevel - 0.1;
    const sg = surface(x, z) - ground(x, z); return sg > 0.3 && sg < 2.5 && !isBlk(x, z);
  };
  /** sin agua alrededor (orilla): el agua es superficie plana sobre el lecho, sin edificio */
  function dryRing(x: number, z: number) {
    for (let j = 0; j < 4; j++) {
      const b = (j / 4) * TAU, px = x + Math.cos(b) * 4, pz = z + Math.sin(b) * 4;
      if (isWaterAt(px, pz)) return false;
    }
    return true;
  }
  /** sin nada sólido (setos, rejas, autos) a menos de clearR */
  function spotClear(x: number, z: number, clearR: number) {
    for (const rr of clearR > 1.6 ? [1.1, clearR] : [clearR]) {
      const n = rr > 1.6 ? 8 : 6;
      for (let j = 0; j < n; j++) { const b = (j / n) * TAU; if (isBlk(x + Math.cos(b) * rr, z + Math.sin(b) * rr)) return false; }
    }
    return true;
  }
  /** punto de calle/vereda libre y seco cerca de (cx,cz) (mejor que un jardín cerrado) */
  function roadSpot(cx: number, cz: number, maxR: number): { x: number; z: number } | null {
    let roads: { points: { x: number; z: number }[] }[] = [];
    try { roads = W().roads ?? []; } catch { return null; }
    const cands: { x: number; z: number; d: number }[] = [];
    for (const r of roads) {
      const pts = r.points;
      if (!pts || pts.length < 2) continue;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz;
        if (!(L2 > 1e-6)) continue;
        const u = clamp(((cx - a.x) * vx + (cz - a.z) * vz) / L2, 0, 1);
        const px = a.x + vx * u, pz = a.z + vz * u;
        const d = Math.hypot(px - cx, pz - cz);
        if (d > maxR) continue;
        const L = Math.sqrt(L2);
        // el punto más cercano y algunos más a lo largo del tramo
        for (let k = -3; k <= 3; k++) {
          const uu = u + (k * 6) / L;
          if (uu < 0 || uu > 1) continue;
          const qx = a.x + vx * uu, qz = a.z + vz * uu;
          const dd = Math.hypot(qx - cx, qz - cz);
          if (dd <= maxR) cands.push({ x: qx, z: qz, d: dd });
        }
      }
    }
    cands.sort((p, q) => p.d - q.d);
    let tested = 0;
    for (const c of cands) {
      if (tested++ > 120) break;
      if (!inBounds(c.x, c.z, 6) || isBlk(c.x, c.z) || isWaterAt(c.x, c.z)) continue;
      if (surface(c.x, c.z) - ground(c.x, c.z) > 0.3) continue; // bajo una copa: no
      if (!dryRing(c.x, c.z) || !spotClear(c.x, c.z, 2.2)) continue;
      return { x: c.x, z: c.z };
    }
    return null;
  }
  /** al aterrizar: el rumbo con mejor vista (cámara libre detrás, abierto y cuesta abajo adelante) */
  function bestViewYaw(pref: number) {
    const head = _fc2.set(pos.x, pos.y + GIRL_H * 0.9, pos.z);
    const g0 = ground(pos.x, pos.z);
    let best = pref, bs = -Infinity;
    for (let k = 0; k < 8; k++) {
      const yaw = wrap(pref + (k * TAU) / 8);
      const clear = clipDistance(head, backDir(yaw, WALK_PITCH, _back), 3.3, g0);
      const fx = Math.sin(yaw), fz = -Math.cos(yaw);
      let open = 24;
      for (const d of [3, 6, 10, 16, 24]) { const x = pos.x + fx * d, z = pos.z + fz * d; if (isBlk(x, z) && solid(x, z) > ground(x, z) + 0.5) { open = d; break; } }
      const down = clamp(g0 - ground(pos.x + fx * 15, pos.z + fz * 15), -5, 5);
      const sc = 3 * Math.min(1, clear / 3.3) + 0.08 * open + 0.15 * down - 0.25 * Math.abs(wrap(yaw - pref));
      if (sc > bs) { bs = sc; best = yaw; }
    }
    return best;
  }
  /** lugar libre en el suelo (calle/plaza) más cercano a (cx,cz) */
  function findFreeGround(cx: number, cz: number, maxR: number, clearR = 2.5, dry = false): { x: number; z: number } | null {
    for (let r = 0; r <= maxR; r += 3) {
      const nA = Math.max(1, Math.round((TAU * r) / 3));
      for (let k = 0; k < nA; k++) {
        const a = (k / nA) * TAU;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (!inBounds(x, z, 6)) continue;
        if (isBlk(x, z)) continue;
        // seco: la superficie coincide con el suelo (en el río la superficie es el agua, por encima del lecho)
        if (dry && (surface(x, z) - ground(x, z) > 0.3 || isWaterAt(x, z) || !dryRing(x, z))) continue;
        if (spotClear(x, z, clearR)) return { x, z };
      }
    }
    return null;
  }

  function setAnim(a: HumanoidAnim) {
    if (a !== curAnim) { curAnim = a; try { rig.setAnim(a); } catch { /* */ } }
  }
  function setRigSpeed(v: number) { try { rig.setSpeed?.(v); } catch { /* */ } }

  // ---------- inicio: Plaza Mitre mirando a la Catedral ----------
  function pickStart() {
    // Centro de Plaza Mitre, lugar libre (≥8 m despejados), a 60–100 m de la Catedral, mirándola.
    let sx = -50, sz = -50;
    let look = { x: 0, z: 0 };
    try {
      const lms = W().landmarks ?? [];
      const plaza = lms.find((l) => l.id === 'plaza-mitre') ?? lms.find((l) => /plaza/i.test(l.id + ' ' + l.name));
      const cat = lms.find((l) => l.id === 'catedral') ?? lms.find((l) => /catedral/i.test(l.id + ' ' + l.name));
      if (cat) look = { x: cat.x, z: cat.z };
      if (plaza) { sx = plaza.x; sz = plaza.z; }
      else if (cat) { sx = cat.x - 55; sz = cat.z - 55; }
    } catch { /* */ }
    const distOk = (x: number, z: number) => { const d = Math.hypot(x - look.x, z - look.z); return d >= 60 && d <= 100; };
    // empujar el centro a la franja 60–100 m si hace falta
    {
      const dx = sx - look.x, dz = sz - look.z, d = Math.hypot(dx, dz) || 1;
      const r = clamp(d, 70, 90);
      sx = look.x + (dx / d) * r; sz = look.z + (dz / d) * r;
    }
    const clear8 = (x: number, z: number) => {
      if (isBlk(x, z)) return false;
      for (let r = 3; r <= 8; r += 2.5) for (let j = 0; j < 8; j++) { const a = (j / 8) * TAU; if (isBlk(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false; }
      return true;
    };
    let found = clear8(sx, sz) && distOk(sx, sz);
    for (let r = 2; r <= 60 && !found; r += 2) {
      const n = Math.max(6, Math.round((TAU * r) / 2));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU, x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r;
        if (distOk(x, z) && clear8(x, z)) { sx = x; sz = z; found = true; break; }
      }
    }
    if (!found && blockedAt(sx, sz, ground(sx, sz), 1)) {
      const f = findFreeGround(sx, sz, 150, 1.2);
      if (f) { sx = f.x; sz = f.z; }
    }
    pos.set(sx, ground(sx, sz), sz);
    facing = Math.atan2(look.x - sx, -(look.z - sz));
    camYaw = facing; ctrlYaw = facing;
    camPitch = -0.34; // desde abajo: entra la aguja entera de la Catedral
  }

  /** ctx.focusOn: encuadrar suavemente un punto junto con la nena durante unos segundos */
  function focusOn(x: number, z: number, seconds = 3) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const t = clamp(num(seconds) || 3, 0.5, 15);
    // si el punto es un familiar (NPC), seguirlo mientras se mueve
    let npc: string | null = null;
    try {
      let bd = 4;
      for (const n of ctx.npcPositions?.() ?? []) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; npc = n.id; } }
    } catch { /* */ }
    if (focusReq) { // re-llamado (p.ej. la UI actualiza la posición): conservar el lado elegido
      focusReq.x = x; focusReq.z = z; focusReq.t = Math.max(focusReq.t, t); focusReq.npc = npc ?? focusReq.npc; focusReq.replan = Math.min(focusReq.replan, 0.05);
    } else focusReq = { x, z, t, yaw: camYaw, side: 0, replan: 0, npc, npcT: 0 };
  }

  // ---------- transformación ----------
  function startToFly() {
    mode = 'transforming';
    transDir = 'toFly';
    transT = 0;
    heading = facing; pitch = 0.5; bank = 0; flySpeed = 8; land = null; avoidBank = 0; needS = -Infinity; aheadSh.fill(NaN); avoidSide = 0;
    fx.trigger(pos.clone().add(new THREE.Vector3(0, 0.6, 0)));
    audio?.sparkle(true);
    audio?.scream();
    eagleHolder.visible = true;
    eagleHolder.scale.setScalar(0.001);
    setRigSpeed(0);
  }
  function startToWalk() {
    mode = 'transforming';
    transDir = 'toWalk';
    transT = 0;
    reframeT = 2.2;
    if (support(pos.x, pos.z, pos.y) > pos.y - 3) heading = bestViewYaw(heading); // mirar hacia lo abierto
    land = null;
    fx.trigger(pos.clone());
    audio?.sparkle(false);
    girlHolder.visible = true;
    girlHolder.scale.setScalar(0.001);
    setAnim('fall');
    setRigSpeed(0);
  }

  /** "Paracaídas mágico": bajada guiada de 1,2–3,2 s a un lugar libre del suelo, con chispas. */
  function startLanding() {
    const h = pos.y - surface(pos.x, pos.z);
    if (h < 2.5 && !isBlk(pos.x, pos.z) && !isWaterAt(pos.x, pos.z) && surface(pos.x, pos.z) - ground(pos.x, pos.z) < 0.3) { startToWalk(); return; }
    const fx_ = Math.sin(heading), fz = -Math.cos(heading);
    const ahead = clamp(h * 0.35, 4, 50);
    const cx = pos.x + fx_ * ahead, cz = pos.z + fz * ahead;
    // nunca al agua: primero un lugar seco; si no hay (muy raro), cualquier lugar libre más lejos
    const free = roadSpot(cx, cz, 90) ?? findFreeGround(cx, cz, 90, 2.5, true) ?? roadSpot(pos.x, pos.z, 200) ?? findFreeGround(pos.x, pos.z, 240, 2.5, true) ?? findFreeGround(pos.x, pos.z, 150);
    // sin suelo libre cerca: aterrizar arriba del techo del punto actual
    const spot = free ?? { x: pos.x, z: pos.z };
    const ty = (free ? ground(spot.x, spot.z) : surface(spot.x, spot.z)) + 1.0;
    const p0 = pos.clone();
    const p3 = new THREE.Vector3(spot.x, ty, spot.z);
    // lo más alto en el camino (para no atravesar edificios)
    let top = ty;
    for (let i = 1; i < 16; i++) {
      const u = i / 16;
      top = Math.max(top, surface(p0.x + (p3.x - p0.x) * u, p0.z + (p3.z - p0.z) * u));
    }
    const lead = Math.min(Math.max(h, 4) * 0.35, 20);
    const p1 = new THREE.Vector3(p0.x + fx_ * lead, Math.max(p0.y, top + 4), p0.z + fz * lead);
    const p2 = new THREE.Vector3(p3.x, Math.max(p3.y + Math.min(Math.max(h, 4) * 0.35, 18), top + 4), p3.z);
    const dur = clamp(1.0 + h / 140, 1.2, 3.2);
    land = { t: 0, dur, p0, p1, p2, p3, prev: p0.clone() };
    audio?.sparkle(false);
  }

  const _b = new THREE.Vector3();
  function bezier(L: Landing, u: number, out: THREE.Vector3) {
    const v = 1 - u;
    out.set(0, 0, 0)
      .addScaledVector(L.p0, v * v * v).addScaledVector(L.p1, 3 * v * v * u)
      .addScaledVector(L.p2, 3 * v * u * u).addScaledVector(L.p3, u * u * u);
    return out;
  }
  function updateLanding(dt: number) {
    const L = land!;
    L.t = Math.min(1, L.t + dt / L.dur);
    const u = 1 - (1 - L.t) * (1 - L.t); // rápido al principio, frena al final
    bezier(L, u, _b);
    // seguridad: nunca dentro de un edificio ni bajo el suelo
    const sh = surface(_b.x, _b.z);
    if (L.t < 0.95 && _b.y < sh + 0.5) _b.y = sh + 0.5;
    const dx = _b.x - L.prev.x, dy = _b.y - L.prev.y, dz = _b.z - L.prev.z;
    const hd = Math.hypot(dx, dz);
    if (dt > 0) flySpeed = Math.hypot(hd, dy) / dt;
    if (hd > 1e-4) {
      const nh = Math.atan2(dx, -dz);
      const dh = wrap(nh - heading);
      heading = wrap(heading + dh * damp(6, dt));
      bank += (clamp(dh * 3, -0.6, 0.6) - bank) * damp(4, dt);
    }
    const pt = Math.atan2(dy, Math.max(hd, 1e-3));
    pitch += (clamp(pt, -1.0, 0.6) - pitch) * damp(6, dt);
    pos.copy(_b);
    L.prev.copy(_b);
    eagle.update(dt, L.t > 0.55 ? 1 : 0.3, L.t > 0.55 ? 1.9 : 1.2, L.t < 0.5 ? 0.6 : 0);
    eagleHolder.position.copy(pos);
    eagleHolder.rotation.set(pitch * 0.6, -heading, -bank);
    audio?.wind(Math.min(flySpeed, 40), true);
    if (L.t >= 1) startToWalk();
  }

  function updateTransform(dt: number) {
    transT += dt;
    const fwdX = Math.sin(heading), fwdZ = -Math.cos(heading);
    if (transDir === 'toFly') {
      const t = transT / TO_FLY_DUR;
      pos.y += (1.5 + 10 * t) * dt;
      const step = 6 * t * dt;
      const nx = pos.x + fwdX * step, nz = pos.z + fwdZ * step;
      // avanzar solo si delante hay lugar para el águila (no pegarse a la pared)
      if (!blockedAt(nx + fwdX * EAGLE_R, nz + fwdZ * EAGLE_R, pos.y, 0.5)) { pos.x = nx; pos.z = nz; }
      else if (!blockedAt(pos.x - fwdX * 0.5, pos.z - fwdZ * 0.5, pos.y, 0.5)) { pos.x -= fwdX * 2.5 * dt; pos.z -= fwdZ * 2.5 * dt; } // alejarse de la pared
      const gs = 1 - smooth(0.05, 0.5, t);
      girlHolder.scale.set(gs, gs * (1 + 0.4 * (1 - gs)), gs);
      girlHolder.rotation.y = -facing + t * t * 14;
      girlHolder.visible = gs > 0.01;
      const es = smooth(0.35, 0.85, t);
      eagleHolder.scale.setScalar(Math.max(0.001, es * (1 + 0.25 * Math.sin(Math.PI * smooth(0.35, 1, t)))));
      eagleHolder.rotation.set(0.45, -heading, Math.sin(t * 20) * 0.2 * (1 - t));
      setAnim('jump');
      eagle.update(dt, 1, 2.2, 0);
      if (t >= 1) {
        mode = 'fly';
        girlHolder.visible = false;
        eagleHolder.scale.setScalar(1);
        takeoffT = 0.001;
        flySpeed = 12;
        pitch = 0.45;
        lookIdle = Math.max(lookIdle, 1.2); // la cámara vuelve atrás del águila enseguida
      }
    } else {
      const t = transT / TO_WALK_DUR;
      flySpeed *= Math.exp(-dt * 5);
      const nx = pos.x + fwdX * flySpeed * dt, nz = pos.z + fwdZ * flySpeed * dt;
      if (!blockedAt(nx, nz, pos.y, 0.6)) { pos.x = nx; pos.z = nz; }
      clampBounds(pos);
      const sup = support(pos.x, pos.z, pos.y);
      pos.y = Math.max(sup, pos.y + (sup - pos.y) * damp(6, dt));
      const es = 1 - smooth(0.2, 0.65, t);
      eagleHolder.scale.setScalar(Math.max(0.001, es));
      eagleHolder.rotation.set(0.6 * es, -heading, 0);
      eagleHolder.visible = es > 0.01;
      eagle.update(dt, 1, 2.5, 0);
      const gs = smooth(0.4, 0.95, t);
      girlHolder.scale.setScalar(Math.max(0.001, gs * (1 + 0.15 * Math.sin(Math.PI * gs))));
      girlHolder.rotation.y = -heading - (1 - t) * (1 - t) * 10;
      if (t >= 1) {
        mode = 'walk';
        facing = heading;
        eagleHolder.visible = false;
        girlHolder.scale.setScalar(1);
        pos.y = sup;
        vel.set(0, 0, 0);
        grounded = true;
        camPitch = clamp(camPitch, 0.1, 0.6);
        reframeT = 1.1;
        lookIdle = 10;
        ctrlYaw = camYaw;
      }
    }
  }

  // ---------- caminar ----------
  function updateWalk(dt: number) {
    const inp = ctx.input;
    const mx = clamp(num(inp.move.x), -1, 1), my = clamp(num(inp.move.y), -1, 1);

    // si por algo quedó dentro de un edificio (mundo cargado tarde, etc.): al lugar libre más cercano,
    // y si no hay ninguno cerca, arriba del techo (una sola vez, no busca cada cuadro)
    if (blockedAt(pos.x, pos.z, pos.y, 0)) {
      const f = findFreeGround(pos.x, pos.z, 30, 0.8);
      if (f) { pos.x = f.x; pos.z = f.z; pos.y = ground(f.x, f.z); }
      else pos.y = solid(pos.x, pos.z);
      vel.set(0, 0, 0);
    }

    // Marco de control: el stick se interpreta relativo a ctrlYaw (= cámara al empezar a empujar).
    // De costado ctrlYaw sigue lento a la cámara -> curva amplia y estable; hacia atrás no la sigue -> va recto.
    // PC (teclado): W/S y ↑/↓ avanzan/retroceden, A/D = paso lateral SIN girar la vista; ←/→ giran la
    // VISTA (~100°/s). Todo relativo a la cámara; la cámara de seguimiento automática queda para el joystick.
    const kA = kbKeys.has('KeyA'), kD = kbKeys.has('KeyD'), kL = kbKeys.has('ArrowLeft'), kR = kbKeys.has('ArrowRight');
    const kbx = (kD ? 1 : 0) - (kA ? 1 : 0);
    const kby = (kbKeys.has('KeyW') || kbKeys.has('ArrowUp') ? 1 : 0) - (kbKeys.has('KeyS') || kbKeys.has('ArrowDown') ? 1 : 0);
    const kbTurn = (kR ? 1 : 0) - (kL ? 1 : 0);
    // el teclado manda solo si la UI está pasando movimiento (si la UI está deshabilitada, move = 0)
    kbWalk = (kbx !== 0 || kby !== 0 || kbTurn !== 0) && Math.hypot(mx, my) > 0.3;
    if (kbWalk && kbTurn !== 0) {
      camYaw = wrap(camYaw + kbTurn * KB_TURN * dt);
      lookIdle = 0; focusReq = null; reframeT = 0;
    }
    let mxE = mx, myE = my;
    if (kbWalk) {
      const l = Math.hypot(kbx, kby) || 1;
      mxE = (kbx / l) * 0.7; myE = (kby / l) * 0.7; // teclado: caminar (Shift corre)
      ctrlYaw = camYaw; // paso lateral en línea recta respecto de la vista actual
      if (kbx === 0 && kby > 0) kbStraightT += dt; else kbStraightT = 0;
    } else kbStraightT = 0;
    const stick = Math.hypot(mxE, myE);
    if (stick < 0.15) { stickIdle += dt; if (stickIdle > 0.15) ctrlYaw = camYaw; }
    else {
      stickIdle = 0;
      const side = Math.abs(mxE) / Math.max(stick, 1e-6); // |sin| del ángulo del stick
      const d = wrap(camYaw - ctrlYaw);
      const rate = 0.32 * side * Math.min(1, Math.abs(d) / 0.5);
      ctrlYaw = wrap(ctrlYaw + Math.sign(d) * Math.min(Math.abs(d), rate * dt));
    }
    let wx = Math.cos(ctrlYaw) * mxE + Math.sin(ctrlYaw) * myE;
    let wz = Math.sin(ctrlYaw) * mxE - Math.cos(ctrlYaw) * myE;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }

    // borde del mapa: la componente hacia afuera se convierte en caminar a lo largo del borde
    // (nunca queda empujando quieta contra una pared invisible; además se ve la cortina mágica)
    const EDGE_SOFT = 4;
    const soft = (d: number) => clamp(1 - d / EDGE_SOFT, 0, 1);
    const kW = soft(pos.x - B.minX), kE = soft(B.maxX - pos.x), kN = soft(pos.z - B.minZ), kS = soft(B.maxZ - pos.z);
    if ((kW > 0 && wx < 0) || (kE > 0 && wx > 0)) {
      const out = Math.abs(wx) * (wx < 0 ? kW : kE);
      wx -= Math.sign(wx) * out;
      wz += (wz !== 0 ? Math.sign(wz) : (Math.sin(facing) * Math.cos(facing) >= 0 ? 1 : -1)) * out;
    }
    if ((kN > 0 && wz < 0) || (kS > 0 && wz > 0)) {
      const out = Math.abs(wz) * (wz < 0 ? kN : kS);
      wz -= Math.sign(wz) * out;
      wx += (wx !== 0 ? Math.sign(wx) : 1) * out;
    }

    // contra una pared: en vez de quedarse empujando, camina a lo largo de la pared
    if (Math.hypot(wx, wz) > 0.1 && grounded) {
      const L = 0.45;
      if (blockedAt(pos.x + wx * L, pos.z + wz * L, pos.y)) {
        const bX = blockedAt(pos.x + wx * L, pos.z, pos.y), bZ = blockedAt(pos.x, pos.z + wz * L, pos.y);
        const m = Math.min(1, Math.hypot(wx, wz));
        if (bX && !bZ) { wz = (Math.abs(wz) > 0.08 ? Math.sign(wz) : glideSign) * m; wx = 0; glideSign = Math.sign(wz); }
        else if (bZ && !bX) { wx = (Math.abs(wx) > 0.08 ? Math.sign(wx) : glideSign) * m; wz = 0; glideSign = Math.sign(wx); }
        else {
          // pared en diagonal o de frente: buscar el giro más chico que quede libre (prefiriendo el lado de antes)
          const a0 = Math.atan2(wx, -wz);
          for (const da of [0.45, 0.8, 1.15, 1.45]) {
            let hit = false;
            for (const sg of [glideSign, -glideSign]) {
              const a = a0 + sg * da, ux = Math.sin(a), uz = -Math.cos(a);
              if (!blockedAt(pos.x + ux * L, pos.z + uz * L, pos.y)) { wx = ux * m; wz = uz * m; glideSign = sg; hit = true; break; }
            }
            if (hit) break;
          }
        }
      }
    }

    // un dedo: medio recorrido = caminar, a fondo = correr; el botón Correr suma un poco más
    const mag = Math.min(1, Math.hypot(wx, wz));
    let spd = mag <= 0.55 ? WALK_SPEED * (mag / 0.55) : WALK_SPEED + (JOY_RUN - WALK_SPEED) * smooth(0.55, 0.95, mag);
    if (inp.sprint && mag > 0.1) spd = Math.max(spd, RUN_SPEED);
    const k = mag > 1e-6 ? spd / mag : 0;
    const tvx = wx * k, tvz = wz * k;
    const acc = (grounded ? GROUND_ACCEL : AIR_ACCEL) * dt;
    const dvx = tvx - vel.x, dvz = tvz - vel.z, dl = Math.hypot(dvx, dvz);
    if (dl > acc) { vel.x += (dvx / dl) * acc; vel.z += (dvz / dl) * acc; } else { vel.x = tvx; vel.z = tvz; }

    const wl2 = Math.hypot(wx, wz);
    if (wl2 > 0.1) {
      const tf = Math.atan2(wx, -wz);
      facing = wrap(facing + wrap(tf - facing) * damp(grounded ? 12 : 5, dt));
    }

    // salto (integración exacta de la parábola: misma altura con cualquier dt)
    if (inp.jump && !jumpHeld && grounded) { vel.y = JUMP_V; grounded = false; }
    jumpHeld = !!inp.jump;
    const vy0 = vel.y;
    if (!grounded) { vel.y -= GRAVITY * dt; } else if (vel.y < 0) vel.y = 0;

    // horizontal, deslizando contra paredes
    const nx = pos.x + vel.x * dt, nz = pos.z + vel.z * dt;
    // el agua del río también frena (no se mete caminando)
    // si ya está rozando un obstáculo (p.ej. un banco que apareció pegado), no quedar presa: se permite
    // cualquier paso que no la meta más adentro
    const ringHits = (x: number, z: number) => { let n = 0; for (const [dx, dz] of RING) { const px = x + dx * BODY_R, pz = z + dz * BODY_R; if (isBlk(px, pz) && pos.y < solid(px, pz) - 0.6) n++; } return n; };
    const hereHits = ringHits(pos.x, pos.z);
    const stop = (x: number, z: number) =>
      (hereHits > 0 ? (blockedAt(x, z, pos.y, 0) || ringHits(x, z) > hereHits) : blockedAt(x, z, pos.y)) ||
      (grounded && isWaterAt(x, z) && !isWaterAt(pos.x, pos.z));
    if (!stop(nx, nz)) { pos.x = nx; pos.z = nz; }
    else if (!stop(nx, pos.z)) { pos.x = nx; vel.z = 0; }
    else if (!stop(pos.x, nz)) { pos.z = nz; vel.x = 0; }
    else {
      // trabada contra un borde irregular (cantero, banco en diagonal): probar girando la dirección
      let moved = false;
      const sp = Math.hypot(vel.x, vel.z);
      if (sp > 0.2) {
        const a0 = Math.atan2(vel.x, -vel.z);
        for (const da of [0.5, 0.9, 1.3, 1.6, 2.0]) {
          for (const sg of [glideSign, -glideSign]) {
            const a = a0 + sg * da, tx = pos.x + Math.sin(a) * sp * dt, tz = pos.z - Math.cos(a) * sp * dt;
            if (!stop(tx, tz)) { pos.x = tx; pos.z = tz; glideSign = sg; moved = true; break; }
          }
          if (moved) break;
        }
      }
      if (!moved) { vel.x = 0; vel.z = 0; }
    }
    const bx = pos.x, bz = pos.z;
    clampBounds(pos, 0.5);
    if (bx !== pos.x) vel.x = 0;
    if (bz !== pos.z) vel.z = 0;

    // vertical
    if (!grounded) pos.y += vy0 * dt - 0.5 * GRAVITY * dt * dt;
    const sup = support(pos.x, pos.z, pos.y);
    if (pos.y <= sup) { pos.y = sup; vel.y = 0; grounded = true; }
    else if (grounded && pos.y - sup < 0.4) { pos.y = sup; vel.y = 0; }   // bajar cordones/pendientes pegada al piso
    else if (grounded) { grounded = false; vel.y = 0; }                      // se cayó de un borde

    const hs = Math.hypot(vel.x, vel.z);
    if (!grounded) setAnim(vel.y > 0 ? 'jump' : 'fall');
    else if (hs > 3.8) setAnim('run');
    else if (hs > 0.25) setAnim('walk');
    else setAnim('idle');
    setRigSpeed(grounded ? hs : 0);

    // cámara de seguimiento (estilo juego infantil): gira sola hacia el rumbo de la nena,
    // arranque suave (~0,4 s), más lenta cuanto menor el ángulo, máx ~60°/s. El dedo de mirar manda (pausa 2 s).
    if (stick > 0.15 && hs > 0.4 && grounded) followRamp = Math.min(1, followRamp + dt / 0.4);
    else followRamp = Math.max(0, followRamp - dt / 0.25);
    if (kbWalk) {
      // teclado: la vista no gira sola; solo se recentra MUY suave detrás al avanzar recto con W
      if (kbStraightT > 1.5 && lookIdle > 1.5) {
        const d = wrap(facing - camYaw);
        camYaw = wrap(camYaw + Math.sign(d) * Math.min(Math.abs(d), 0.3 * dt));
        ctrlYaw = camYaw;
      }
    } else if (lookIdle > 2 && followRamp > 0) {
      const d = wrap(facing - camYaw);
      const rate = Math.min(1.1, 1.15 * Math.abs(d)) * smooth(0, 1, followRamp);
      camYaw = wrap(camYaw + Math.sign(d) * Math.min(Math.abs(d), rate * dt));
    }
    audio?.wind(hs, false);
    girlHolder.position.copy(pos);
    girlHolder.rotation.y = -facing;
    rig.update(dt);
  }

  // ---------- volar ----------
  function freeAhead(h: number, d: number, y: number) {
    // altura máxima de obstáculos en una dirección
    let m = -Infinity;
    const dd = Math.min(d, 50);
    for (let r = 2.5; r <= dd + 1e-6; r += 2.5) m = Math.max(m, surface(pos.x + Math.sin(h) * r, pos.z - Math.cos(h) * r));
    return m - y;
  }
  function updateFly(dt: number) {
    const inp = ctx.input;
    const mx = clamp(num(inp.move.x), -1, 1), my = clamp(num(inp.move.y), -1, 1);
    const flap = !!inp.jump;
    const fwdX = Math.sin(heading), fwdZ = -Math.cos(heading);
    const here = surface(pos.x, pos.z);

    // --- cabeceo objetivo ---
    // adelante (joystick/W) = avanzar más rápido casi a la misma altura (bajada muy suave que se
    // nivela sola a ≥30 m sobre la superficie); atrás = frenar subiendo suave; la picada fuerte es
    // solo el botón Picada/Shift; Aletear/Espacio sube.
    let pt = -0.06; // planeo: pierde ~1 m/s
    const aglS = pos.y - here;
    if (my > 0.05) pt = 0.01; // adelante: mantiene la altura (la velocidad la da el empuje)
    else if (my < -0.05) pt = 0.22 * -my;
    if (my > 0.05 && aglS < 30) pt = Math.max(pt, clamp((30 - aglS) / 40, 0, 0.25)); // se nivela sola
    if (flap) pt = Math.max(pt, 0.5);
    if (inp.sprint) pt = Math.min(pt, -0.9);
    if (takeoffT > 0) {
      // despegue decidido hasta ≥25 m sobre el suelo
      if (pos.y - ground(pos.x, pos.z) >= 25 || takeoffT > 8) takeoffT = 0;
      else { pt = Math.max(pt, 0.55); climbAssist = 1; }
    }

    // --- mirar adelante, proporcional a la velocidad (mitad de las muestras por cuadro, alternadas) ---
    const v = Math.max(flySpeed, 10);
    aheadFrame ^= 1;
    for (let i = aheadFrame; i < AHEAD_T.length; i += 2) {
      const d = AHEAD_T[i] * v;
      aheadSh[i] = surface(pos.x + fwdX * d, pos.z + fwdZ * d);
    }
    let need = here + FLY_CLEAR;
    let wallD = Infinity, wallTop = -Infinity;
    for (let i = 0; i < AHEAD_T.length; i++) {
      const sh = aheadSh[i], d = AHEAD_T[i] * v;
      if (!Number.isFinite(sh)) continue;
      if (sh > here + 1) {
        need = Math.max(need, sh + FLY_CLEAR);
        if (sh + 2 > pos.y && d < wallD) { wallD = d; wallTop = sh; }
      } else need = Math.max(need, sh + FLY_CLEAR);
    }
    // suavizado: sube rápido, baja lento (teselas ruidosas / árboles no hacen temblar)
    needS = needS === -Infinity ? need : needS + (need - needS) * damp(need > needS ? 8 : 1.2, dt);
    if (pos.y < needS + 3) pt = Math.max(pt, clamp((needS + 3 - pos.y) / 8, 0, 0.9));
    // obstáculo alto adelante: esquivar de costado solo si un lado está claramente libre
    // (con histéresis del lado elegido); si no, SUBIR por encima sin frenar.
    let wantAvoid = 0;
    climbAssist = Math.max(0, climbAssist - dt * 2);
    avoidHold = Math.max(0, avoidHold - dt);
    sideT -= dt;
    if (wallD < Infinity) {
      const climb = wallTop + 3 - pos.y;
      if (climb / wallD > 0.5) {
        climbAssist = Math.max(climbAssist, 0.7); // aletea solo para no perder velocidad
        if (sideT <= 0) { sideT = 0.25; const pd = Math.max(wallD + 8, 20); sideL = freeAhead(heading - 0.8, pd, pos.y); sideR = freeAhead(heading + 0.8, pd, pos.y); }
        const lFree = sideL < -2, rFree = sideR < -2;
        if (avoidSide !== 0 && !(avoidSide < 0 ? lFree : rFree) && avoidHold <= 0) avoidSide = 0;
        if (avoidSide === 0 && (lFree || rFree)) avoidSide = lFree && rFree ? (sideL <= sideR ? -1 : 1) : lFree ? -1 : 1;
        if (avoidSide !== 0) {
          if (avoidSide < 0 ? lFree : rFree) avoidHold = 1.5; // histéresis: se mantiene mientras ese lado siga libre
          wantAvoid = avoidSide * 0.6 * clamp(1.6 - wallD / (v * 1.2), 0.4, 1);
        } else {
          pt = Math.max(pt, clamp((climb / wallD) * 1.2, 0.3, 0.75));
          climbAssist = 1;
        }
      }
    }
    if (avoidHold <= 0) avoidSide = 0;
    avoidBank += (wantAvoid - avoidBank) * damp(5, dt);
    // techo de vuelo
    if (pos.y > FLY_CEIL - 40) pt = Math.min(pt, -((pos.y - (FLY_CEIL - 40)) / 40) * 0.35);

    pitch += (pt - pitch) * damp(2.6, dt);

    // --- velocidad (energía arcade) ---
    let acc = -9.8 * Math.sin(pitch) * 0.9;
    if (!(my > 0.05) || inp.sprint) acc += (FLY_CRUISE - flySpeed) * 0.35;
    if (flap) acc += 9;
    else if (climbAssist > 0) acc += 9 * climbAssist; // sube aleteando solo, sin perder velocidad
    if (inp.sprint) acc += 4;
    else if (my > 0.05) {
      // adelante sostenido: hasta 32 m/s bajo 40 m, y "viento a favor" arriba: hasta ~55 m/s a ≥90 m;
      // cerca de obstáculos (o trepando para esquivarlos) no pasa de 30
      let tv = 20 + (12 + 23 * smooth(40, 90, aglS)) * my;
      if (wallD < Infinity || climbAssist > 0.3) tv = Math.min(tv, 30); acc += (tv - flySpeed) * (flySpeed < tv ? 1.4 * Math.min(1, my * 1.5) : 0.7) + 9.8 * Math.sin(pitch) * 0.9 * (pitch > 0 ? 1 : 0); } // adelante: de ~20 a ~32 m/s en ~2 s
    else if (my < -0.05) acc -= 2.5 * -my; // atrás: frenar
    flySpeed = clamp(flySpeed + acc * dt, FLY_MIN, FLY_MAX);

    // --- giro con alabeo ---
    let bt = clamp(mx * MAX_BANK + avoidBank, -MAX_BANK, MAX_BANK);
    const edge = Math.max(
      B.minX + EDGE_MARGIN - pos.x, pos.x - (B.maxX - EDGE_MARGIN),
      B.minZ + EDGE_MARGIN - pos.z, pos.z - (B.maxZ - EDGE_MARGIN));
    if (edge > 0) {
      const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
      const want = Math.atan2(cx - pos.x, -(cz - pos.z));
      const k = clamp(edge / EDGE_MARGIN, 0, 1);
      bt = bt * (1 - k) + clamp(wrap(want - heading) * 1.5, -MAX_BANK, MAX_BANK) * k;
    }
    bank += (bt - bank) * damp(3, dt);
    heading = wrap(heading + bank * TURN_RATE * dt * clamp(18 / flySpeed, 0.4, 1.3)); // rápido: giros más amplios

    // --- integrar con radio: nunca a menos de EAGLE_R de una pared ---
    const cp = Math.cos(pitch);
    const hx = Math.sin(heading) * cp * flySpeed * dt, hz = -Math.cos(heading) * cp * flySpeed * dt;
    let ny = pos.y + Math.sin(pitch) * flySpeed * dt;
    const hits = (x: number, z: number, y: number) => {
      const fx = Math.sin(heading), fz = -Math.cos(heading);
      for (const [ox, oz] of [[0, 0], [fx, fz], [fz, -fx], [-fz, fx]]) {
        const px = x + ox * EAGLE_R, pz = z + oz * EAGLE_R;
        if (isBlk(px, pz) && y < surface(px, pz) + 0.5) return true;
      }
      return false;
    };
    // a alta velocidad (o con pocos cuadros) el paso puede ser de varios metros: revisar también en el medio
    const stepL = Math.hypot(hx, hz);
    const hitsPath = () => {
      const n = Math.ceil(stepL / 2);
      for (let k = 1; k <= n; k++) { const u = k / n; if (hits(pos.x + hx * u, pos.z + hz * u, pos.y + (ny - pos.y) * u)) return true; }
      return false;
    };
    if (stepL > 2 ? !hitsPath() : !hits(pos.x + hx, pos.z + hz, ny)) { pos.x += hx; pos.z += hz; }
    else if (!hits(pos.x + hx, pos.z, ny)) { pos.x += hx; heading = wrap(heading + wrap(Math.atan2(hx, 0) - heading) * damp(3, dt)); }
    else if (!hits(pos.x, pos.z + hz, ny)) { pos.z += hz; heading = wrap(heading + wrap(Math.atan2(0, -hz) - heading) * damp(3, dt)); }
    else {
      // de frente contra la pared: girar para salir (nunca quedarse pegada)
      heading = wrap(heading + (avoidBank >= 0 ? 1 : -1) * 2.2 * dt);
      flySpeed = Math.max(11, flySpeed * Math.exp(-dt * 1));
      ny = pos.y + 4 * dt;
      climbAssist = 1;
    }
    // piso/techos: empuje suave hacia arriba (sin saltos por ruido)
    const shN = surface(pos.x, pos.z);
    const minY = shN + 2.5;
    if (ny < minY) { ny = Math.max(shN + 0.4, ny + (minY - ny) * damp(14, dt)); if (pitch < 0) pitch *= 0.6; }
    pos.y = Math.min(ny, FLY_CEIL);
    clampBounds(pos, 5);
    if (takeoffT > 0) takeoffT += dt; // cuenta el tiempo de despegue (tope 8 s)

    // --- visual ---
    const flapping = flap || climbAssist > 0 || takeoffT > 0 || pitch > 0.2 || flySpeed < 10;
    tuck += ((inp.sprint || pitch < -0.6 ? 1 : 0) - tuck) * damp(3, dt);
    eagle.update(dt, flapping ? 1 : 0, flap ? 1.7 : 1.1, tuck);
    eagleHolder.position.copy(pos);
    eagleHolder.rotation.set(pitch * 0.8, -heading, -bank);
    if (flapping) {
      flapSoundT -= dt;
      if (flapSoundT <= 0) { audio?.flap(flap ? 1 : 0.6); flapSoundT = flap ? 0.42 : 0.7; }
    }
    audio?.wind(flySpeed, true);
  }

  // ---------- cámara ----------
  const camHit = (x: number, y: number, z: number) =>
    y < ground(x, z) + 0.25 || (isBlk(x, z) && y < solid(x, z) + 0.25);
  /** distancia libre desde target en dirección dir (puede acercarse hasta casi la cabeza) */
  function clipDistance(target: THREE.Vector3, dir: THREE.Vector3, dist: number, g0: number) {
    // pasos gruesos + refinamiento; el terreno se interpola entre los extremos (es suave)
    // terreno real a lo largo del rayo (barrancas y pendientes no son lineales)
    const hit = (d: number) => {
      const x = target.x + dir.x * d, y = target.y + dir.y * d, z = target.z + dir.z * d;
      if (y < (d < 0.2 ? g0 : ground(x, z)) + 0.25) return true;
      return isBlk(x, z) && y < solid(x, z) + 0.25;
    };
    const step = 0.45;
    let prev = 0;
    for (let d = Math.min(0.3, dist); d <= dist + 1e-6; d = Math.min(dist, d + step)) {
      if (hit(d)) {
        let lo = prev, hi = d;
        for (let k = 0; k < 2; k++) { const m = (lo + hi) / 2; if (hit(m)) hi = m; else lo = m; }
        return Math.max(0.25, lo - 0.2);
      }
      prev = d;
      if (d >= dist) break;
    }
    return dist;
  }

  function setGirlAlpha(a: number) {
    const wasT = girlAlpha < 0.999;
    girlAlpha = a;
    const isT = a < 0.999;
    for (const m of girlMats) {
      m.opacity = a;
      if (wasT !== isT) { m.transparent = isT; m.needsUpdate = true; }
    }
  }

  const _focus = new THREE.Vector3();
  const _back = new THREE.Vector3();
  const backDir = (yaw: number, p: number, out: THREE.Vector3) => { const c = Math.cos(p); return out.set(-Math.sin(yaw) * c, Math.sin(p), Math.cos(yaw) * c); };
  let wantYawAuto = 0, wantPitchAuto = 0;
  const WHISKERS = [[0.45, 0], [-0.45, 0], [0.9, 0], [-0.9, 0], [1.5, 0], [-1.5, 0], [0, 0.35], [0.45, 0.3], [-0.45, 0.3]];
  const WHISKERS_PITCH = [[0, 0.35], [0, 0.7]];
  /** Elige el yaw de cámara para que la nena (al centro) y el punto (a ~30–40° del centro) se vean
   *  los dos: cámara a un costado-detrás de la nena; prueba ambos lados y prefiere el que tiene vista libre. */
  const _fc = new THREE.Vector3();
  const _fc2 = new THREE.Vector3();
  function planFocus(fr: NonNullable<typeof focusReq>, flyingCam: boolean, dist: number, pitchW: number) {
    const cam = ctx.camera;
    const dx = fr.x - pos.x, dz = fr.z - pos.z, D = Math.hypot(dx, dz);
    const beta = Math.atan2(dx, -dz);
    if (D < 1.2) { fr.yaw = camYaw; return; }
    const hh = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (cam.aspect > 0 ? cam.aspect : 1.78));
    const aim = clamp(0.6, 0.3, hh - 0.22); // ángulo del punto respecto del centro
    const head = _fc.set(pos.x, pos.y + (flyingCam ? 0.4 : GIRL_H * 0.9), pos.z);
    const g0 = ground(head.x, head.z);
    const py = ground(fr.x, fr.z) + 1.0;
    type Opt = { yaw: number; free: boolean; clear: number; turn: number; side: number };
    const opts: Opt[] = [];
    for (const side of [1, -1]) {
      let yaw = beta, ang = 0;
      for (let d = 0; d <= 1.6; d += 0.08) {
        yaw = wrap(beta + side * d);
        const bx = -Math.sin(yaw) * dist, bz = Math.cos(yaw) * dist; // cámara detrás de la nena
        const cx = pos.x + bx, cz = pos.z + bz;
        ang = Math.abs(wrap(Math.atan2(fr.x - cx, -(fr.z - cz)) - yaw));
        if (ang >= aim) break;
      }
      const back = backDir(yaw, pitchW, _back);
      const clear = clipDistance(head, back, dist, g0);
      const cx = head.x + back.x * clear, cy = head.y + back.y * clear, cz = head.z + back.z * clear;
      let free = true;
      for (let k = 1; k < 14 && free; k++) {
        const u = k / 14, x = cx + (fr.x - cx) * u, y = cy + (py - cy) * u, z = cz + (fr.z - cz) * u;
        if (isBlk(x, z) && y < solid(x, z)) free = false;
      }
      opts.push({ yaw, free, clear, turn: Math.abs(wrap(yaw - camYaw)), side });
    }
    const score = (o: Opt) => (o.free ? 0 : 10) + (o.clear < dist * 0.7 ? 5 : 0) + o.turn * 0.5 + (fr.side === o.side ? -0.6 : 0);
    opts.sort((a, b) => score(a) - score(b));
    fr.yaw = opts[0].yaw; fr.side = opts[0].side;
  }

  function updateCamera(dt: number) {
    const cam = ctx.camera;
    const flyingCam = mode === 'fly' || land !== null || (mode === 'transforming' && transDir === 'toFly' && transT > 0.5);
    const focus = _focus.copy(pos);
    focus.y += flyingCam ? 0.4 : (mode === 'transforming' ? GIRL_H * 0.8 : GIRL_H * 0.9);

    if (focusReq) {
      const fr = focusReq;
      // encuadrar el punto pedido junto con la nena (cámara a un costado-detrás, punto a ~35° del centro)
      fr.t -= dt;
      const wantP = flyingCam ? 0.3 : 0.3; // a pie, un poco desde arriba: se ve por encima de bancos y autos
      fr.npcT -= dt;
      if (fr.npc && fr.npcT <= 0) {
        fr.npcT = 0.1;
        try { const n = ctx.npcPositions?.().find((q) => q.id === fr.npc); if (n && Number.isFinite(n.x) && Number.isFinite(n.z)) { fr.x = n.x; fr.z = n.z; } } catch { /* */ }
      }
      // ¿el punto está fuera de cuadro o lejos del centro? -> orbitar YA (≥120°/s)
      const vAng = Math.abs(wrap(Math.atan2(fr.x - camPos.x, -(fr.z - camPos.z)) - camYaw));
      const urgent = vAng > 0.78;
      fr.replan -= dt;
      if (fr.replan <= 0) { fr.replan = urgent ? 0.1 : 0.25; planFocus(fr, flyingCam, flyingCam ? 4 : 3.6, wantP); }
      const dy = wrap(fr.yaw - camYaw), ad = Math.abs(dy);
      const stepY = Math.min(ad, Math.max(ad * damp(4, dt), (ad > 0.12 ? 2.3 : ad * 6) * dt));
      camYaw = wrap(camYaw + Math.sign(dy) * stepY);
      camPitch += (wantP - camPitch) * damp(2, dt);
      camPitchAuto *= 1 - damp(3, dt);
      wantYawAuto = 0; reframeT = 0;
      ctrlYaw = stickIdle > 0.15 ? camYaw : ctrlYaw;
      lookIdle = 0; // al terminar, el seguimiento normal retoma tras su pausa habitual
      if (fr.t <= 0) focusReq = null;
    } else if (reframeT > 0 && (mode === 'walk' || (mode === 'transforming' && transDir === 'toWalk'))) {
      // recién aterrizada: volver al encuadre normal de a pie (detrás, con horizonte)
      reframeT -= dt;
      camYaw = wrap(camYaw + wrap((mode === 'walk' ? facing : heading) - camYaw) * damp(3, dt));
      camPitch += (WALK_PITCH - camPitch) * damp(4, dt);
      camPitchAuto *= 1 - damp(4, dt);
      if (mode === 'walk') camDist += (3.3 - camDist) * damp(4, dt);
    } else if (flyingCam && lookIdle > 2.2) {
      // la cámara vuelve sola detrás del águila
      camYaw = wrap(camYaw + wrap(heading - camYaw) * damp(2.2, dt));
      const wantPitch = clamp(tune.flyPitch - pitch * 0.35, 0.08, 0.7);
      camPitch += (wantPitch - camPitch) * damp(2.2, dt);
    }
    camPitch = clamp(camPitch, CAM_PITCH_MIN, CAM_PITCH_MAX);

    const spd = mode === 'fly' || land ? Math.min(flySpeed, land ? 45 : FLY_MAX) : Math.hypot(vel.x, vel.z);
    const fovK = Math.pow(Math.tan(THREE.MathUtils.degToRad(25)) / Math.tan(THREE.MathUtils.degToRad(lastBaseFov / 2)), 0.6); // pantalla menos ancha: un poco más cerca
    const wantDist = flyingCam ? tune.flyDist * fovK + clamp((spd - 10) * 0.02, 0, 0.4)
      : mode === 'transforming' ? 5 : 3.3 + 0.5 * clamp(spd / RUN_SPEED, 0, 1);

    if (!camInit) { camTarget.copy(focus); camDist = wantDist; }
    // en vuelo, sin atraso (a 55 m/s un suavizado deja al águila metros adelante y se ve chiquita)
    if (mode === 'fly' && !land) camTarget.copy(focus); else camTarget.lerp(focus, damp(land ? 25 : 18, dt));
    const g0 = ground(camTarget.x, camTarget.z);
    // muy arriba de todo: no hace falta buscar obstáculos (ahorra consultas)
    const farAbove = flyingCam && camTarget.y - Math.max(g0, surface(camTarget.x, camTarget.z)) > 45;

    // "bigotes" (a pie): si atrás hay obstáculo, correr la cámara hacia el lado libre o un poco más arriba
    const pitchNow = () => clamp(camPitch + camPitchAuto, CAM_PITCH_MIN, CAM_PITCH_MAX);
    let allowed = farAbove ? wantDist : clipDistance(camTarget, backDir(camYaw, pitchNow(), _back), wantDist, g0);
    whiskerT += dt;
    if (!flyingCam && whiskerT >= 0.1) {
      whiskerT = 0;
      if (allowed < wantDist * 0.7) {
        let best = allowed, by = 0, bp = camPitchAuto;
        const opts = lookIdle > 0.6 && !kbWalk ? WHISKERS : WHISKERS_PITCH; // con teclado la vista no gira sola
        for (const [oy, op] of opts) {
          const pp = clamp(camPitch + op, CAM_PITCH_MIN, CAM_PITCH_MAX);
          const a = clipDistance(camTarget, backDir(camYaw + oy, pp, _back), wantDist, g0);
          if (a > best + 0.5) { best = a; by = oy; bp = op; }
        }
        wantYawAuto = by; wantPitchAuto = bp;
      } else {
        wantYawAuto = 0;
        if (camPitchAuto > 0.01) {
          const a0 = clipDistance(camTarget, backDir(camYaw, camPitch, _back), wantDist, g0);
          wantPitchAuto = a0 > wantDist * 0.9 ? 0 : camPitchAuto;
        } else wantPitchAuto = 0;
      }
    }
    if (flyingCam) { wantYawAuto = 0; wantPitchAuto = 0; }
    if (kbWalk) wantYawAuto = 0;
    // el corrimiento de costado se aplica al yaw de la cámara (máx ~70°/s), así el control coincide con lo que se ve
    if (wantYawAuto !== 0) {
      const stepY = Math.sign(wantYawAuto) * Math.min(Math.abs(wantYawAuto), 1.2 * dt);
      camYaw = wrap(camYaw + stepY); wantYawAuto -= stepY;
      if (Math.abs(wantYawAuto) < 1e-3) wantYawAuto = 0;
    }
    camPitchAuto += (wantPitchAuto - camPitchAuto) * damp(3, dt);
    const back = backDir(camYaw, pitchNow(), _back);
    allowed = farAbove ? wantDist : clipDistance(camTarget, back, wantDist, g0);
    // hacia adentro: inmediato (nunca dentro de la pared); hacia afuera: suave
    if (allowed < camDist) camDist = allowed;
    else camDist += (Math.min(wantDist, allowed) - camDist) * damp(2.5, dt);
    camPos.copy(camTarget).addScaledVector(back, camDist);
    // piso: solo el terreno (y el techo únicamente si la nena está parada arriba de ese techo)
    let floor = g0 + 0.25;
    if (!farAbove && isBlk(camPos.x, camPos.z)) { const s = solid(camPos.x, camPos.z); if (camTarget.y > s) floor = Math.max(floor, s + 0.25); }
    if (camPos.y < floor) camPos.y = floor;
    camInit = true;

    // muy cerca de la cabeza: fundido suave de la nena (sin parpadeos)
    if (mode === 'walk') {
      const t = smooth(0.45, 1.05, camDist);
      let a = clamp(girlAlpha + (t - girlAlpha) * damp(8, dt), 0, 1);
      if (t === 1 && a > 0.98) a = 1;
      if (a !== girlAlpha) setGirlAlpha(a);
      girlHolder.visible = girlAlpha > 0.03;
    } else if (girlAlpha !== 1) setGirlAlpha(1);

    cam.position.copy(camPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(camTarget);
    // vuelo: la cámara está arriba-detrás del águila pero MIRA casi horizontal: horizonte a ~30% desde
    // arriba y el águila en el tercio inferior. Baja la vista en picada o muy bajo; la sube al trepar.
    {
      let want = 0;
      if (flyingCam) {
        const half = THREE.MathUtils.degToRad(cam.fov / 2);
        let viewDown = Math.atan(0.33 * Math.tan(half));
        viewDown += Math.max(0, -pitch) * 0.35;
        const agl = pos.y - surface(pos.x, pos.z);
        viewDown += 0.14 * (1 - smooth(10, 25, agl));
        viewDown -= Math.max(0, pitch) * 0.25;
        if (land) viewDown += 0.12;
        const orbit = Math.atan2(camPos.y - camTarget.y, Math.hypot(camPos.x - camTarget.x, camPos.z - camTarget.z));
        want = clamp(orbit - Math.max(0.02, viewDown), 0, 0.6);
      }
      lookUpS += (want - lookUpS) * damp(4, dt);
      if (lookUpS > 1e-4) cam.rotateX(lookUpS);
    }
    const wantRoll = mode === 'fly' ? -bank * 0.06 : 0;
    camRoll += (wantRoll - camRoll) * damp(3, dt);
    cam.rotateZ(camRoll);

    // pantalla ancha (celular apaisado ~844x390): FOV vertical más cerrado -> nena y águila más grandes
    const aspect = cam.aspect > 0 ? cam.aspect : 16 / 9;
    const baseFov = clamp((2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_HFOV / 2)) / aspect) * 180) / Math.PI, 46, BASE_FOV);
    lastBaseFov = baseFov;
    const wantFov = baseFov + (flyingCam ? (9 * clamp((spd - 15) / 30, 0, 1) + 4 * clamp((spd - 42) / 13, 0, 1)) : 3 * clamp(spd / RUN_SPEED, 0, 1));
    fov += (wantFov - fov) * damp(2.5, dt);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  function updateEdge(dt: number) {
    const d = [pos.x - B.minX, B.maxX - pos.x, pos.z - B.minZ, B.maxZ - pos.z];
    let i = 0; for (let k = 1; k < 4; k++) if (d[k] < d[i]) i = k;
    const ex = i === 0 ? B.minX : i === 1 ? B.maxX : clamp(pos.x, B.minX, B.maxX);
    const ez = i === 2 ? B.minZ : i === 3 ? B.maxZ : clamp(pos.z, B.minZ, B.maxZ);
    const nx = i === 0 ? 1 : i === 1 ? -1 : 0, nz = i === 2 ? 1 : i === 3 ? -1 : 0;
    curtain.update(dt, pos.x, pos.y, pos.z, ex, ez, nx, nz, d[i], ground(ex, ez));
  }

  const api: PlayerApi = {
    get position() { return pos; },
    get heading() { const h = mode === 'walk' ? facing : heading; return ((h % TAU) + TAU) % TAU; },
    get mode() { return mode; },
    get speed() { return mode === 'walk' ? Math.hypot(vel.x, vel.z) : Math.min(flySpeed, land ? 45 : FLY_MAX); },

    async init(c: GameContext) {
      ctx = c;
      const shadows = !!c.renderer?.shadowMap?.enabled;
      let r: HumanoidRig | null = null;
      if (c.buildHumanoid) {
        try {
          r = await Promise.race([
            c.buildHumanoid('nena'),
            new Promise<HumanoidRig>((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000)),
          ]);
          if (!r || !r.root || typeof r.setAnim !== 'function' || typeof r.update !== 'function') r = null;
        } catch (e) {
          console.warn('[player] buildHumanoid falló, uso nena de reemplazo', e);
          r = null;
        }
      }
      rig = r ?? placeholderGirl(shadows);
      // materiales propios (los del muñeco pueden ser compartidos con los NPC) para poder hacer fundido
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (Array.isArray(m.material)) m.material = m.material.map((x) => { const c = x.clone(); girlMats.push(c); return c; });
        else if (m.material) { m.material = m.material.clone(); girlMats.push(m.material); }
      });
      girlHolder.add(rig.root);
      girlHolder.name = 'player-girl';
      eagle = await loadEagle(shadows);
      eagleHolder.add(eagle.root);
      c.scene.add(halo);
      eagleHolder.name = 'player-eagle';
      eagleHolder.visible = false;
      c.scene.add(girlHolder, eagleHolder);
      fx = new TransformFx(c.scene);
      trail = new SparkTrail(c.scene);
      wind = new WindStreaks(c.scene);
      curtain = new EdgeCurtain(c.scene);
      try { audio = new PlayerAudio(); } catch { audio = null; }
      c.focusOn = focusOn;
      // teclado (PC): solo para saber si el giro viene de A/D/flechas (no consume nada ni previene nada)
      if (typeof window !== 'undefined') {
        window.addEventListener('keydown', (e) => { kbKeys.add(e.code); }, true);
        window.addEventListener('keyup', (e) => { kbKeys.delete(e.code); }, true);
        window.addEventListener('blur', () => kbKeys.clear());
      }
      if (typeof location !== 'undefined' && location.search.includes('debug')) Object.assign(window as unknown as Record<string, unknown>, { __player: api, __playerCtx: c });
      pickStart();
      girlHolder.position.copy(pos);
      girlHolder.rotation.y = -facing;
      setAnim('idle');
      updateCamera(1);
    },

    update(dtIn: number) {
      if (!ctx || !rig) return;
      const dt = Number.isFinite(dtIn) ? clamp(dtIn, 0, 0.1) : 0;
      memoG.clear(); memoS.clear(); memoB.clear(); memoL.clear();
      const inp = ctx.input;
      // mirar 360°: se consume el delta
      const ldx = num(inp.look.dx), ldy = num(inp.look.dy);
      inp.look.dx = 0; inp.look.dy = 0;
      if (ldx !== 0 || ldy !== 0) {
        camYaw = wrap(camYaw + ldx);
        focusReq = null; reframeT = 0;
        ctrlYaw = wrap(ctrlYaw + ldx);
        camPitch = clamp(camPitch + ldy, CAM_PITCH_MIN, CAM_PITCH_MAX);
        lookIdle = 0;
      } else lookIdle += dt;
      // transformación (pulso). Durante la bajada o la transformación, un toque extra se ignora.
      if (inp.transform) {
        inp.transform = false;
        if (mode === 'walk') startToFly();
        else if (mode === 'fly' && !land) startLanding();
      }
      if (mode === 'walk') updateWalk(dt);
      else if (mode === 'fly') { if (land) updateLanding(dt); else updateFly(dt); }
      if (mode === 'transforming') {
        updateTransform(dt);
        girlHolder.position.copy(pos);
        eagleHolder.position.copy(pos);
        rig.update(dt);
      }
      trail.update(dt, pos, land ? 240 : 0);
      wind.update(dt, pos, heading, flySpeed, mode === 'fly' && !land ? smooth(34, 52, flySpeed) : 0);
      const hm = halo.material as THREE.SpriteMaterial;
      hm.opacity += ((land ? 0.85 : 0) - hm.opacity) * damp(6, dt);
      halo.visible = hm.opacity > 0.02;
      if (halo.visible) { halo.position.copy(pos); halo.scale.setScalar(3.5 + Math.sin(performance.now() * 0.008) * 0.4); }
      fx.update(dt, _focus.copy(pos).setY(pos.y + 0.6));
      updateEdge(dt);
      updateCamera(dt);
    },
  };
  // solo para pruebas automáticas del harness (no forma parte del contrato)
  (api as unknown as { __debugSet: (o: { heading?: number; speed?: number; pitch?: number }) => void }).__debugSet = (o) => {
    if (o.heading !== undefined) { heading = o.heading; facing = o.heading; }
    if (o.speed !== undefined) flySpeed = o.speed;
    if (o.pitch !== undefined) pitch = o.pitch;
  };
  // diagnóstico (no forma parte del contrato)
  Object.defineProperty(api, 'debug', {
    get: () => ({ landing: !!land, pitch, bank, camYaw, camPitch, camDist, camPitchAuto, grounded, anim: curAnim, fov, camPos: camPos.toArray(), girlVisible: girlHolder.visible, girlAlpha, baseFovNow: lastBaseFov, objs: { girl: girlHolder, eagle: eagleHolder }, tune, kbWalk, avoidSide, climbAssist, sideL, sideR, needS }),
  });
  return api;
}
