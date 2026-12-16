// Harness de desarrollo del mundo: /src/world/dev.html?q=high|low&lm=catedral&h=60&d=120&yaw=0&pitch=-20
// Teclas: WASD mover, QE bajar/subir, mouse arrastrar = OrbitControls. window.__world para pruebas.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GameContext, InputState } from '../core/types';
import { createWorld } from './index';

const P = new URLSearchParams(location.search);
const quality = (P.get('q') as 'low' | 'high') || 'high';
const renderer = new THREE.WebGLRenderer({ antialias: quality === 'high', logarithmicDepthBuffer: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = quality === 'high';
document.getElementById('app')!.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.5, 20000);
const input: InputState = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, jump: false, sprint: false, transform: false };
const focus = new THREE.Vector3();
const ctx = { scene, camera, renderer, input, uiRoot: document.getElementById('ui')!, quality, player: { position: focus } } as unknown as GameContext;
const world = createWorld();
ctx.world = world;
(window as unknown as Record<string, unknown>).__world = world;
(window as unknown as Record<string, unknown>).__three = { scene, camera, renderer, THREE };

const controls = new OrbitControls(camera, renderer.domElement);
const keys = new Set<string>();
addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

/** Ubica la cámara: target sobre el hito, a h m sobre el suelo y d m de distancia, mirando con yaw (0 = norte). */
function place(lmId: string, h: number, d: number, yawDeg: number, tx = 0, tz = 0) {
  const lm = world.landmarks.find((l) => l.id === lmId) ?? { x: 0, z: 0 };
  const x = lm.x + tx, z = lm.z + tz;
  const yaw = (yawDeg * Math.PI) / 180;
  const gy = world.groundHeight(x, z);
  controls.target.set(x, gy + Math.min(h, 2), z);
  camera.position.set(x - Math.sin(yaw) * d, gy + h, z + Math.cos(yaw) * d);
  controls.update();
}
(window as unknown as Record<string, unknown>).__place = place;
/** Mira la fachada de una casa de la familia desde la vereda de enfrente (back m hacia la calle, side m de costado). */
function placeHome(id: string, back = 16, side = 5, h = 1.6) {
  const m = (world as unknown as { debug: { meta: { landmarks: { id: string; fx?: number; fz?: number }[] } } }).debug.meta.landmarks.find((l) => l.id === id);
  const lm = world.landmarks.find((l) => l.id === id);
  if (!m || !lm) return;
  const fx = m.fx ?? 0, fz = m.fz ?? 1;
  const gy = world.groundHeight(lm.x, lm.z);
  controls.target.set(lm.x + fx * 7, gy + 2.6, lm.z + fz * 7);
  camera.position.set(lm.x - fx * back - fz * side, gy + h, lm.z - fz * back + fx * side);
  controls.update();
}
(window as unknown as Record<string, unknown>).__placeHome = placeHome;
/** Parado en la vereda de la calle residencial más cercana al hito, mirando a lo largo de la cuadra. */
function placeStreet(id: string, h = 1.6, shift = 0) {
  const lm = world.landmarks.find((l) => l.id === id) ?? { x: 0, z: 0 };
  let best: { d: number; x: number; z: number; ux: number; uz: number } | null = null;
  for (const r of world.roads) {
    if (r.kind !== 'residential') continue;
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i], b = r.points[i + 1]; const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 60) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, d = Math.hypot(mx - lm.x, mz - lm.z);
      if (!best || d < best.d) best = { d, x: a.x + (b.x - a.x) * 0.25, z: a.z + (b.z - a.z) * 0.25, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L };
    }
  }
  if (!best) return;
  const off = 0.6 + shift; // cerca del eje (los autos estacionan junto al cordón), mirando a lo largo
  const x = best.x - best.uz * off, z = best.z + best.ux * off;
  const gy = world.groundHeight(x, z);
  camera.position.set(x, gy + h, z);
  controls.target.set(x + best.ux * 40, gy + h - 0.6, z + best.uz * 40);
  controls.update();
}
(window as unknown as Record<string, unknown>).__placeStreet = placeStreet;

await world.init(ctx);
place(P.get('lm') || 'catedral', +(P.get('h') ?? 60), +(P.get('d') ?? 160), +(P.get('yaw') ?? 0), +(P.get('tx') ?? 0), +(P.get('tz') ?? 0));

const hud = document.getElementById('hud')!;
const clock = new THREE.Clock();
let frames = 0, acc = 0, fps = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const sp = (keys.has('shift') ? 120 : 30) * dt;
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const mv = new THREE.Vector3();
  if (keys.has('w')) mv.add(fwd); if (keys.has('s')) mv.sub(fwd); if (keys.has('d')) mv.add(right); if (keys.has('a')) mv.sub(right);
  if (keys.has('e')) mv.y += 1; if (keys.has('q')) mv.y -= 1;
  if (mv.lengthSq()) { mv.multiplyScalar(sp); camera.position.add(mv); controls.target.add(mv); }
  controls.update();
  focus.copy(controls.target);
  world.update(dt, focus);
  renderer.render(scene, camera);
  frames++; acc += dt;
  if (acc > 0.5) { fps = frames / acc; frames = 0; acc = 0;
    const st = (world as unknown as { debug: { terrain: { stats(): object } | null } }).debug?.terrain?.stats();
    hud.textContent = `fps ${fps.toFixed(0)}  calls ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1e3).toFixed(0)}k\n` +
      `cam ${camera.position.x.toFixed(0)},${camera.position.y.toFixed(0)},${camera.position.z.toFixed(0)}  suelo ${world.groundHeight(focus.x, focus.z).toFixed(1)}  sup ${world.surfaceHeight(focus.x, focus.z).toFixed(1)}  bloq ${world.isBlocked(focus.x, focus.z)}\n` + JSON.stringify(st);
    (window as unknown as Record<string, unknown>).__fps = fps;
  }
});
