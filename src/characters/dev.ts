// Banco de pruebas del módulo personajes (no entra en el build). Abrir /src/characters/dev.html con `npm run dev`.
import * as THREE from 'three';
import type { GameContext, HumanoidAnim, HumanoidRig, InputState, PlayerApi, PlayerMode, RoadPath, WorldApi } from '../core/types';
import { buildHumanoid, createCharacters } from './index';
import { buildFromLook } from './humanoid';
import { randomLook } from './styles';
import { debugNpcs } from './npcs';

const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'game';

// ---------------------------------------------------------------- mundo falso: plano con calles en cruz + manzanas
function fakeWorld(scene: THREE.Scene): WorldApi {
  const roads: RoadPath[] = [];
  const blocks: { x0: number; x1: number; z0: number; z1: number }[] = [];
  const S = 100, N = 4; // grilla de calles cada 100 m, de -400 a 400
  for (let i = -N; i <= N; i++) {
    const pts = (fn: (t: number) => { x: number; z: number }) => Array.from({ length: 2 * N * 2 + 1 }, (_, k) => fn(-N * S + k * (S / 2)));
    roads.push({ kind: 'residential', points: pts((t) => ({ x: i * S, z: t })) });
    roads.push({ kind: 'residential', points: pts((t) => ({ x: t, z: i * S })) });
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: 0x6f9e4f, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.95 });
  const walkMat = new THREE.MeshStandardMaterial({ color: 0xb9b2a5, roughness: 0.95 });
  for (let i = -N; i <= N; i++) {
    for (const [w, mat, y] of [[14, walkMat, 0.01], [9, roadMat, 0.02]] as const) {
      const a = new THREE.Mesh(new THREE.PlaneGeometry(w, 2 * N * S), mat);
      a.rotation.x = -Math.PI / 2; a.position.set(i * S, y, 0); a.receiveShadow = true; scene.add(a);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(2 * N * S, w), mat);
      b.rotation.x = -Math.PI / 2; b.position.set(0, y, i * S); b.receiveShadow = true; scene.add(b);
    }
  }
  // edificios en cada manzana
  const bm = new THREE.MeshStandardMaterial({ color: 0xd8c8b0, roughness: 0.9 });
  for (let i = -N; i < N; i++) for (let j = -N; j < N; j++) {
    for (const [ox, oz] of [[0.25, 0.25], [0.75, 0.75], [0.25, 0.75]]) {
      const x = i * S + ox * S, z = j * S + oz * S, w = 26, h = 6 + ((i * 7 + j * 13) & 7) * 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), bm);
      m.position.set(x, h / 2, z); m.castShadow = m.receiveShadow = true; scene.add(m);
      blocks.push({ x0: x - w / 2, x1: x + w / 2, z0: z - w / 2, z1: z + w / 2 });
    }
  }
  const isBlocked = (x: number, z: number) => blocks.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
  return {
    async init() {}, update() {},
    groundHeight: () => 0,
    surfaceHeight: (x, z) => (isBlocked(x, z) ? 10 : 0),
    isBlocked, roads,
    landmarks: q.get('homes') ? [{ id: 'casa-tom', name: 'Casa de Tom', x: 200, z: -50 }, { id: 'casa-giuli', name: 'Casa de Giuli', x: -50, z: 200 }, { id: 'casa-barbara', name: 'Casa de Barbara', x: 0, z: -150 }] : [],
  };
}

// ---------------------------------------------------------------- jugador falso (usa buildHumanoid('nena'))
function fakePlayer(input: InputState): PlayerApi & { rig?: HumanoidRig; set(x: number, y: number, z: number, h: number, m: PlayerMode): void } {
  const position = new THREE.Vector3(0, 0, 0);
  let heading = 0, mode: PlayerMode = 'walk', speed = 0;
  const api = {
    rig: undefined as HumanoidRig | undefined,
    get position() { return position; }, get heading() { return heading; }, get mode() { return mode; }, get speed() { return speed; },
    async init(ctx: GameContext) {
      api.rig = await ctx.buildHumanoid!('nena');
      ctx.scene.add(api.rig.root);
    },
    update(dt: number) {
      heading -= input.move.x * dt * 2;
      speed = input.move.y * (mode === 'fly' ? 15 : input.sprint ? 3.5 : 1.4);
      position.x += -Math.sin(heading) * speed * dt;
      position.z += -Math.cos(heading) * speed * dt;
      if (input.transform) { mode = mode === 'walk' ? 'fly' : 'walk'; input.transform = false; }
      position.y += ((mode === 'fly' ? 25 : 0) - position.y) * Math.min(1, dt * 2);
      if (api.rig) {
        api.rig.root.position.copy(position);
        api.rig.root.rotation.y = heading;
        api.rig.setAnim(mode === 'fly' ? 'fall' : speed > 3 ? 'run' : speed > 0.1 ? 'walk' : 'idle');
        api.rig.setSpeed?.(Math.abs(speed));
        api.rig.update(dt);
      }
    },
    set(x: number, y: number, z: number, h: number, m: PlayerMode) { position.set(x, y, z); heading = h; mode = m; },
  };
  return api;
}

async function main() {
  const app = document.getElementById('app')!;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  app.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b8e8);
  scene.fog = new THREE.Fog(0x87b8e8, 150, 600);
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 3000);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x5a6a40, 1.6));
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
  sun.position.set(30, 60, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 200 });
  scene.add(sun, sun.target);

  const input: InputState = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, jump: false, sprint: false, transform: false };
  const world = fakeWorld(scene);
  const player = fakePlayer(input);
  const ctx = { scene, camera, renderer, input, world, player, uiRoot: document.getElementById('ui')!, quality: q.get('quality') === 'low' ? 'low' : 'high' } as GameContext;
  ctx.buildHumanoid = buildHumanoid;
  const tick: ((dt: number) => void)[] = [];
  let camFollow = true;
  const rigs: HumanoidRig[] = [];

  if (view === 'lineup') {
    const anim = (q.get('anim') ?? 'idle') as HumanoidAnim;
    const ids = (q.get('ids') ?? 'nena,tom,giuli,barbara').split(',');
    for (const id of ids) rigs.push(id.startsWith('p') && /^p\d+$/.test(id) ? await buildFromLook(randomLook(+id.slice(1))) : await buildHumanoid(id));
    rigs.forEach((r, i) => {
      r.root.position.set((i - (rigs.length - 1) / 2) * 1.1, 0, 0);
      r.root.rotation.y = Math.PI; // de frente a la cámara (que mira a -Z desde +Z)
      r.setAnim(anim);
      scene.add(r.root);
      tick.push((dt) => r.update(dt));
    });
    camera.position.set(0, 1.3, 4.2);
    camera.lookAt(0, 1.0, 0);
    camFollow = false;
    if (q.get('lineupSide')) rigs.forEach((r) => (r.root.rotation.y = Math.PI / 2));
  } else {
    await player.init(ctx);
    const chars = createCharacters();
    await chars.init(ctx);
    tick.push((dt) => { player.update(dt); chars.update(dt); });
  }

  const keys = new Set<string>();
  addEventListener('keydown', (e) => { keys.add(e.code); if (e.code === 'Space') input.transform = true; });
  addEventListener('keyup', (e) => keys.delete(e.code));
  const camDist = +(q.get('camDist') ?? 5);
  const followCam = () => {
    if (!camFollow) return;
    const p = player.position, h = player.heading;
    camera.position.set(p.x + Math.sin(h) * camDist, p.y + 2.2, p.z + Math.cos(h) * camDist);
    camera.lookAt(p.x, p.y + 1.3, p.z);
  };
  const step = (dt: number) => {
    input.move.y = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    input.move.x = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    input.sprint = keys.has('ShiftLeft');
    for (const f of tick) f(dt);
    followCam();
    camera.updateMatrixWorld();
  };
  // API para Playwright
  (window as any).__dev = {
    ready: true, scene, camera, player, input, npcs: debugNpcs, rigs, V3: THREE.Vector3,
    step(sec: number, dt = 1 / 30) { for (let t = 0; t < sec; t += dt) step(dt); renderer.render(scene, camera); },
    setCam(px: number, py: number, pz: number, lx: number, ly: number, lz: number) { camFollow = false; camera.position.set(px, py, pz); camera.lookAt(lx, ly, lz); camera.updateMatrixWorld(); },
    follow() { camFollow = true; },
    render() { renderer.render(scene, camera); },
  };
  if (q.get('manual') == null) {
    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => { step(Math.min(clock.getDelta(), 0.05)); renderer.render(scene, camera); });
  } else { step(0.1); renderer.render(scene, camera); }
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
}
main().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;bottom:0;color:#fff;background:#000a">${String(e?.stack ?? e)}</pre>`); });
