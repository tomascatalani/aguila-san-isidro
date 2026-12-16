// Jugador: nena en tercera persona + transformación en águila + vuelo + cámara 360°.
import * as THREE from 'three';
import type { GameContext, HumanoidAnim, HumanoidRig, PlayerApi, PlayerMode } from '../core/types';
import { BOUNDS, latLonToLocal } from '../core/geo';
import { placeholderGirl } from './girl';
import { loadEagle, type EagleModel } from './eagle';
import { TransformFx } from './fx';
import { PlayerAudio } from './audio';

// ---------- parámetros de sensación ----------
const WALK_SPEED = 2.8;      // m/s
const RUN_SPEED = 6.5;       // m/s (sprint)
const GROUND_ACCEL = 16;
const AIR_ACCEL = 5;
const JUMP_V = 5.4;
const GRAVITY = 22;
const BODY_R = 0.28;

const FLY_CRUISE = 15;       // m/s
const FLY_MIN = 7;
const FLY_MAX = 50;
const FLY_CEIL = 600;        // m
const FLY_CLEAR = 2.5;       // m sobre la superficie
const TURN_RATE = 1.15;      // rad/s por rad de alabeo
const MAX_BANK = 0.95;

const TO_FLY_DUR = 1.0;
const TO_WALK_DUR = 0.9;
const EDGE_MARGIN = 250;

const CAM_PITCH_MIN = -0.45;
const CAM_PITCH_MAX = 1.35;
const BASE_FOV = 65;

const TAU = Math.PI * 2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, t: number) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

function localBounds() {
  const nw = latLonToLocal(BOUNDS.north, BOUNDS.west);
  const se = latLonToLocal(BOUNDS.south, BOUNDS.east);
  return { minX: nw.x, maxX: se.x, minZ: nw.z, maxZ: se.z };
}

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
  let landing = false;
  let flapSoundT = 0;
  let tuck = 0;

  // transformación
  let transDir: 'toFly' | 'toWalk' = 'toFly';
  let transT = 0;

  // cámara
  let camYaw = 0, camPitch = 0.28, camDist = 4.5, lookIdle = 10;
  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  let camInit = false;
  let fov = BASE_FOV;
  let camRoll = 0;

  // visuales
  const girlHolder = new THREE.Group();
  const eagleHolder = new THREE.Group();
  eagleHolder.rotation.order = 'YXZ';
  let rig!: HumanoidRig;
  let eagle!: EagleModel;
  let fx!: TransformFx;
  let audio: PlayerAudio | null = null;

  // ---------- mundo (tolerante a errores) ----------
  const W = () => ctx.world;
  const safe = (f: () => number, fb = 0) => { try { const v = f(); return Number.isFinite(v) ? v : fb; } catch { return fb; } };
  const ground = (x: number, z: number) => safe(() => W().groundHeight(x, z));
  const surface = (x: number, z: number) => safe(() => W().surfaceHeight(x, z), ground(x, z));
  const isBlk = (x: number, z: number) => { try { return W().isBlocked(x, z); } catch { return false; } };
  /** altura donde se apoya la nena: el techo si está arriba de un edificio, si no el suelo */
  function support(x: number, z: number, y: number) {
    if (isBlk(x, z)) { const s = surface(x, z); if (y >= s - 0.6) return s; }
    return ground(x, z);
  }
  function blockedAt(x: number, z: number, y: number) {
    const pts = [[0, 0], [BODY_R, 0], [-BODY_R, 0], [0, BODY_R], [0, -BODY_R]];
    for (const [dx, dz] of pts) {
      const px = x + dx, pz = z + dz;
      if (isBlk(px, pz) && y < surface(px, pz) - 0.6) return true;
    }
    return false;
  }
  function clampBounds(p: THREE.Vector3, m = 2) {
    p.x = clamp(p.x, B.minX + m, B.maxX - m);
    p.z = clamp(p.z, B.minZ + m, B.maxZ - m);
  }

  function setAnim(a: HumanoidAnim) {
    if (a !== curAnim) { curAnim = a; try { rig.setAnim(a); } catch { /* */ } }
  }

  // ---------- inicio: Plaza Mitre mirando a la Catedral ----------
  function pickStart() {
    let sx = -28, sz = -28; // ~40 m al NO de la Catedral (origen)
    let look = { x: 0, z: 0 };
    try {
      const lms = W().landmarks ?? [];
      const plaza = lms.find((l) => /mitre/i.test(l.id + ' ' + l.name));
      const cat = lms.find((l) => /catedral/i.test(l.id + ' ' + l.name));
      if (cat) look = { x: cat.x, z: cat.z };
      if (plaza && Math.hypot(plaza.x - look.x, plaza.z - look.z) < 400) {
        const dx = plaza.x - look.x, dz = plaza.z - look.z, d = Math.hypot(dx, dz) || 1;
        const r = Math.min(40, d);
        sx = look.x + (dx / d) * r; sz = look.z + (dz / d) * r;
      }
    } catch { /* */ }
    if (blockedAt(sx, sz, ground(sx, sz))) {
      outer: for (let r = 2; r < 120; r += 2) {
        for (let a = 0; a < TAU; a += 0.3) {
          const x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r;
          if (!blockedAt(x, z, ground(x, z))) { sx = x; sz = z; break outer; }
        }
      }
    }
    pos.set(sx, ground(sx, sz), sz);
    facing = Math.atan2(look.x - sx, -(look.z - sz));
    camYaw = facing;
    camPitch = 0.22;
  }

  // ---------- transformación ----------
  function startToFly() {
    mode = 'transforming';
    transDir = 'toFly';
    transT = 0;
    heading = facing; pitch = 0.5; bank = 0; flySpeed = 8; landing = false;
    fx.trigger(pos.clone().add(new THREE.Vector3(0, 0.8, 0)));
    audio?.sparkle(true);
    audio?.scream();
    eagleHolder.visible = true;
    eagleHolder.scale.setScalar(0.001);
  }
  function startToWalk() {
    mode = 'transforming';
    transDir = 'toWalk';
    transT = 0;
    landing = false;
    fx.trigger(pos.clone());
    audio?.sparkle(false);
    girlHolder.visible = true;
    girlHolder.scale.setScalar(0.001);
    setAnim('fall');
  }

  function updateTransform(dt: number) {
    transT += dt;
    const fwd = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
    if (transDir === 'toFly') {
      const t = transT / TO_FLY_DUR;
      pos.y += (1.5 + 10 * t) * dt;
      const nx = pos.x + fwd.x * 6 * t * dt, nz = pos.z + fwd.z * 6 * t * dt;
      if (!(isBlk(nx, nz) && pos.y < surface(nx, nz))) { pos.x = nx; pos.z = nz; }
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
        takeoffT = 1.6;
        flySpeed = 12;
        pitch = 0.45;
        lookIdle = Math.max(lookIdle, 1.2); // la cámara vuelve atrás del águila enseguida
      }
    } else {
      const t = transT / TO_WALK_DUR;
      flySpeed *= Math.exp(-dt * 4);
      const nx = pos.x + fwd.x * flySpeed * dt, nz = pos.z + fwd.z * flySpeed * dt;
      if (!blockedAt(nx, nz, pos.y)) { pos.x = nx; pos.z = nz; }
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
        vel.set(fwd.x, 0, fwd.z).multiplyScalar(Math.min(flySpeed, 2));
        grounded = true;
        camPitch = clamp(camPitch, 0.1, 0.6);
      }
    }
  }

  // ---------- caminar ----------
  function updateWalk(dt: number) {
    const inp = ctx.input;
    const mx = clamp(inp.move.x, -1, 1), my = clamp(inp.move.y, -1, 1);
    // movimiento relativo a la cámara
    let wx = Math.cos(camYaw) * mx + Math.sin(camYaw) * my;
    let wz = Math.sin(camYaw) * mx - Math.cos(camYaw) * my;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const maxSpd = inp.sprint ? RUN_SPEED : WALK_SPEED;
    const tvx = wx * maxSpd, tvz = wz * maxSpd;
    const acc = (grounded ? GROUND_ACCEL : AIR_ACCEL) * dt;
    const dvx = tvx - vel.x, dvz = tvz - vel.z, dl = Math.hypot(dvx, dvz);
    if (dl > acc) { vel.x += (dvx / dl) * acc; vel.z += (dvz / dl) * acc; } else { vel.x = tvx; vel.z = tvz; }

    if (wl > 0.1) {
      const tf = Math.atan2(wx, -wz);
      facing = wrap(facing + wrap(tf - facing) * damp(grounded ? 12 : 5, dt));
    }

    if (inp.jump && !jumpHeld && grounded) { vel.y = JUMP_V; grounded = false; }
    jumpHeld = inp.jump;
    vel.y -= GRAVITY * dt;

    // horizontal, deslizando contra paredes
    const nx = pos.x + vel.x * dt, nz = pos.z + vel.z * dt;
    if (!blockedAt(nx, nz, pos.y)) { pos.x = nx; pos.z = nz; }
    else if (!blockedAt(nx, pos.z, pos.y)) { pos.x = nx; vel.z = 0; }
    else if (!blockedAt(pos.x, nz, pos.y)) { pos.z = nz; vel.x = 0; }
    else { vel.x = 0; vel.z = 0; }
    const bx = pos.x, bz = pos.z;
    clampBounds(pos);
    if (bx !== pos.x) vel.x = 0;
    if (bz !== pos.z) vel.z = 0;

    // vertical
    pos.y += vel.y * dt;
    const sup = support(pos.x, pos.z, pos.y);
    if (pos.y <= sup) { pos.y = sup; vel.y = 0; grounded = true; }
    else if (grounded && vel.y <= 0 && pos.y - sup < 0.4) { pos.y = sup; vel.y = 0; }
    else grounded = false;

    const hs = Math.hypot(vel.x, vel.z);
    if (!grounded) setAnim(vel.y > 0 ? 'jump' : 'fall');
    else if (hs > 4.0) setAnim('run');
    else if (hs > 0.3) setAnim('walk');
    else setAnim('idle');

    // la cámara se acomoda sola detrás si la nena avanza y no se está mirando
    if (hs > 1 && lookIdle > 1.5) {
      const d = wrap(facing - camYaw);
      if (Math.abs(d) < 1.9) camYaw = wrap(camYaw + d * damp(0.9 * Math.min(1, hs / RUN_SPEED), dt));
    }
    audio?.wind(hs, false);
    girlHolder.position.copy(pos);
    girlHolder.rotation.y = -facing;
    rig.update(dt);
  }

  // ---------- volar ----------
  function updateFly(dt: number) {
    const inp = ctx.input;
    const mx = clamp(inp.move.x, -1, 1), my = clamp(inp.move.y, -1, 1);
    const flap = inp.jump;
    const fwdX = Math.sin(heading), fwdZ = -Math.cos(heading);
    const here = surface(pos.x, pos.z);

    // --- cabeceo objetivo ---
    let pt = -0.06; // planeo: pierde ~1 m/s
    if (landing) {
      const h = pos.y - here;
      const vs = -clamp(h * 0.6, 3, 40);
      pt = Math.asin(clamp(vs / Math.max(flySpeed, 6), -0.8, 0.1));
    } else {
      if (my > 0.05) pt = -0.7 * my;          // picar
      else if (my < -0.05) pt = 0.4 * -my;    // subir sin aletear (pierde velocidad)
      if (flap) pt = Math.max(pt, 0.5);
      if (inp.sprint) pt = Math.min(pt, -0.9);
      if (takeoffT > 0) pt = Math.max(pt, 0.45 * Math.min(1, takeoffT));
    }
    // evitar obstáculos mirando adelante
    let need = here + (landing ? 0.3 : FLY_CLEAR);
    const la = Math.max(1, flySpeed / 12);
    for (const d of [6, 14, 26, 42]) {
      const sh = surface(pos.x + fwdX * d * la, pos.z + fwdZ * d * la);
      if (landing) { if (sh > pos.y - 2.5) need = Math.max(need, sh + 1.5); } // solo lo que chocaría
      else if (sh > here + 1) need = Math.max(need, sh + 3);
      else need = Math.max(need, sh + FLY_CLEAR);
    }
    const margin = landing ? 0.5 : 3;
    if (pos.y < need + margin) pt = Math.max(pt, clamp((need + margin - pos.y) / 8, 0, 1.0));
    // techo de vuelo
    if (pos.y > FLY_CEIL - 40) pt = Math.min(pt, -((pos.y - (FLY_CEIL - 40)) / 40) * 0.35);

    pitch += (pt - pitch) * damp(landing ? 3 : 2.6, dt);

    // --- velocidad (energía arcade) ---
    let acc = -9.8 * Math.sin(pitch) * 0.9;
    acc += ((landing ? 11 : FLY_CRUISE) - flySpeed) * 0.35;
    if (flap) acc += 9;
    if (inp.sprint && !landing) acc += 4;
    flySpeed = clamp(flySpeed + acc * dt, FLY_MIN, landing ? 40 : FLY_MAX);

    // --- giro con alabeo ---
    let bt = mx * MAX_BANK;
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
    heading = wrap(heading + bank * TURN_RATE * dt * clamp(18 / flySpeed, 0.5, 1.3));

    // --- integrar ---
    const cp = Math.cos(pitch);
    const nx = pos.x + Math.sin(heading) * cp * flySpeed * dt;
    const nz = pos.z - Math.cos(heading) * cp * flySpeed * dt;
    let ny = pos.y + Math.sin(pitch) * flySpeed * dt;
    const shN = surface(nx, nz);
    const wall = isBlk(nx, nz) && shN - pos.y > 1;
    if (wall) {
      // pared: no atravesar; frenar y subir
      ny = pos.y + Math.max(8, flySpeed * 0.6) * dt;
      flySpeed = Math.max(FLY_MIN, flySpeed * Math.exp(-dt * 3));
      pitch = Math.max(pitch, 0.6);
    } else {
      pos.x = nx; pos.z = nz;
      const minY = shN + (landing ? 0.3 : 1.2);
      if (ny < minY) { ny = minY; if (pitch < 0) pitch *= 0.5; }
    }
    pos.y = Math.min(ny, FLY_CEIL);
    clampBounds(pos, 5);
    takeoffT = Math.max(0, takeoffT - dt);

    // --- visual ---
    const flapping = flap || takeoffT > 0 || pitch > 0.2 || flySpeed < 10 || (landing && pos.y - here < 12);
    tuck += ((inp.sprint || pitch < -0.6 ? 1 : 0) - tuck) * damp(3, dt);
    eagle.update(dt, flapping ? 1 : 0, flap ? 1.7 : 1.1, tuck);
    eagleHolder.position.copy(pos);
    eagleHolder.rotation.set(pitch * 0.8, -heading, -bank);
    if (flapping) {
      flapSoundT -= dt;
      if (flapSoundT <= 0) { audio?.flap(flap ? 1 : 0.6); flapSoundT = flap ? 0.42 : 0.7; }
    }
    audio?.wind(flySpeed, true);

    // --- aterrizaje ---
    if (landing && pos.y - surface(pos.x, pos.z) < 2.5) startToWalk();
  }

  // ---------- cámara ----------
  /** recorta la distancia para que la cámara no se meta en edificios ni en el suelo */
  function clipDistance(target: THREE.Vector3, dir: THREE.Vector3, dist: number) {
    const step = 0.4;
    for (let d = step; d <= dist; d += step) {
      const x = target.x + dir.x * d, y = target.y + dir.y * d, z = target.z + dir.z * d;
      if (y < ground(x, z) + 0.35 || (isBlk(x, z) && y < surface(x, z) + 0.35)) return Math.max(0.6, d - step);
    }
    return dist;
  }

  const _focus = new THREE.Vector3();
  const _back = new THREE.Vector3();
  function updateCamera(dt: number) {
    const cam = ctx.camera;
    const flying = mode === 'fly' || (mode === 'transforming' && transDir === 'toFly' && transT > 0.5);
    const focus = _focus.copy(pos);
    focus.y += flying ? 0.4 : (mode === 'transforming' ? 1.0 : 1.25);

    if (flying && lookIdle > 2.2) {
      // la cámara vuelve sola detrás del águila
      camYaw = wrap(camYaw + wrap(heading - camYaw) * damp(2.2, dt));
      const wantPitch = clamp(0.26 - pitch * 0.35, 0.08, 0.7);
      camPitch += (wantPitch - camPitch) * damp(2.2, dt);
    }
    camPitch = clamp(camPitch, CAM_PITCH_MIN, CAM_PITCH_MAX);

    const spd = mode === 'fly' ? flySpeed : Math.hypot(vel.x, vel.z);
    const wantDist = flying ? 6.5 + clamp((spd - 10) * 0.08, 0, 3)
      : mode === 'transforming' ? 6 : 4.3 + 0.5 * clamp(spd / RUN_SPEED, 0, 1);

    if (!camInit) { camTarget.copy(focus); camDist = wantDist; }
    camTarget.lerp(focus, damp(flying ? 12 : 18, dt));

    const cp = Math.cos(camPitch);
    const back = _back.set(-Math.sin(camYaw) * cp, Math.sin(camPitch), Math.cos(camYaw) * cp);
    const allowed = clipDistance(camTarget, back, wantDist);
    // se acerca rápido si hay obstáculo, se aleja suave
    camDist += (Math.min(wantDist, allowed) - camDist) * damp(allowed < camDist ? 25 : 3, dt);
    camDist = Math.min(camDist, allowed);
    camPos.copy(camTarget).addScaledVector(back, camDist);
    const floor = Math.max(ground(camPos.x, camPos.z), isBlk(camPos.x, camPos.z) ? surface(camPos.x, camPos.z) : -Infinity) + 0.3;
    if (camPos.y < floor) camPos.y = floor;
    camInit = true;

    cam.position.copy(camPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(camTarget);
    const wantRoll = mode === 'fly' ? -bank * 0.3 : 0;
    camRoll += (wantRoll - camRoll) * damp(3, dt);
    cam.rotateZ(camRoll);

    const wantFov = BASE_FOV + (mode === 'fly' ? 22 * clamp((flySpeed - 15) / 30, 0, 1) : 3 * clamp(spd / RUN_SPEED, 0, 1));
    fov += (wantFov - fov) * damp(2.5, dt);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  const api: PlayerApi = {
    get position() { return pos; },
    get heading() { const h = mode === 'walk' ? facing : heading; return ((h % TAU) + TAU) % TAU; },
    get mode() { return mode; },
    get speed() { return mode === 'walk' ? Math.hypot(vel.x, vel.z) : flySpeed; },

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
      girlHolder.add(rig.root);
      girlHolder.name = 'player-girl';
      eagle = await loadEagle(shadows);
      eagleHolder.add(eagle.root);
      eagleHolder.name = 'player-eagle';
      eagleHolder.visible = false;
      c.scene.add(girlHolder, eagleHolder);
      fx = new TransformFx(c.scene);
      try { audio = new PlayerAudio(); } catch { audio = null; }
      pickStart();
      girlHolder.position.copy(pos);
      girlHolder.rotation.y = -facing;
      setAnim('idle');
      updateCamera(1);
    },

    update(dt: number) {
      if (!ctx || !rig) return;
      dt = clamp(dt, 0, 0.1);
      const inp = ctx.input;
      // mirar 360°: se consume el delta
      const ldx = inp.look.dx, ldy = inp.look.dy;
      inp.look.dx = 0; inp.look.dy = 0;
      if (ldx !== 0 || ldy !== 0) {
        camYaw = wrap(camYaw + ldx);
        camPitch = clamp(camPitch + ldy, CAM_PITCH_MIN, CAM_PITCH_MAX);
        lookIdle = 0;
      } else lookIdle += dt;
      // transformación (pulso)
      if (inp.transform) {
        inp.transform = false;
        if (mode === 'walk') startToFly();
        else if (mode === 'fly') {
          if (pos.y - surface(pos.x, pos.z) < 2.5) startToWalk();
          else landing = !landing; // otro toque durante el descenso lo cancela
        }
      }
      if (mode === 'walk') updateWalk(dt);
      else if (mode === 'fly') updateFly(dt);
      if (mode === 'transforming') {
        updateTransform(dt);
        girlHolder.position.copy(pos);
        eagleHolder.position.copy(pos);
        rig.update(dt);
      }
      fx.update(dt, _focus.copy(pos).setY(pos.y + 0.6));
      updateCamera(dt);
    },
  };
  // diagnóstico (no forma parte del contrato)
  Object.defineProperty(api, 'debug', {
    get: () => ({ landing, pitch, bank, camYaw, camPitch, camDist, grounded, anim: curAnim, fov }),
  });
  return api;
}
