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

/**
 * Prueba de colisiones "mundo real" sin Google: convierte la geometría OSM visible alrededor de un hito (paredes,
 * techos, suelo maqueta, autos, troncos y copas) en UNA malla, le arma el BVH y corre el MISMO código de colisión
 * (GCollide) que se usa con las teselas de Google. Compara contra los sólidos horneados.
 */
async function testCollide(lmId = 'casa-barbara', R = 60, withCrowns = false) {
  const { MeshRaySource, GCollide } = await import('./gcollide');
  const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const w = world as unknown as { landmarks: { id: string; x: number; z: number }[]; solids: { find(x: number, z: number): unknown }; propTop(x: number, z: number): number; bakedGround(x: number, z: number): number; isBlocked(x: number, z: number): boolean };
  const lm = w.landmarks.find((l) => l.id === lmId)!;
  const geos: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4(), mi = new THREE.Matrix4();
  const take = (g: THREE.BufferGeometry, mat: THREE.Matrix4) => {
    let c = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k);
    c.applyMatrix4(mat);
    c.computeBoundingBox();
    const b = c.boundingBox!;
    if (b.max.x < lm.x - R - 30 || b.min.x > lm.x + R + 30 || b.max.z < lm.z - R - 30 || b.min.z > lm.z + R + 30) return;
    geos.push(c);
  };
  scene.updateMatrixWorld(true);
  scene.traverseVisible((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const name = (m.name || '') + ' ' + (m.parent?.name || '');
    const im = m as unknown as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      // autos y árboles (troncos/copas cercanas); nada de pasto ni juncos
      if (/juncos|globos|pajaros|trenes|barcos|near-crowns/.test(m.name)) return;
      // sin copas: la prueba mide edificios, autos, troncos y pendientes (aparte: copas que flotan sobre la vereda)
      if (!withCrowns && im.material === (world as unknown as { mats: { crown: THREE.Material } }).mats.crown) return;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, mi);
        m4.multiplyMatrices(im.matrixWorld, mi);
        const p = new THREE.Vector3().setFromMatrixPosition(m4);
        if (Math.abs(p.x - lm.x) > R + 20 || Math.abs(p.z - lm.z) > R + 20) continue;
        take(im.geometry, m4);
      }
      return;
    }
    if (/paredes|techos|ground |casa |detalle/.test(name) || /^ground /.test(m.name)) take(m.geometry, m.matrixWorld);
  //: la prueba mide edificios, autos y pendientes (los árboles fotogramétricos bajan al suelo y bloquean) */);
  });
  const merged = mergeGeometries(geos, false);
  const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial());
  const src = new MeshRaySource();
  const t0 = performance.now(); const tris = src.add(mesh, 1); const tBvh = performance.now() - t0;
  const gc = new GCollide(src, (x, z) => w.bakedGround(x, z), () => true, { maxErr: 5 });
  gc.budget = 1e9;
  const out = { geos: geos.length, tris, tBvh: +tBvh.toFixed(0), n: 0, solid: 0, solidHit: 0, free: 0, freeBlocked: 0, prop: 0, propHit: 0, groundErr: 0, groundMax: 0, nullPts: 0, ms: 0, usPerQuery: 0, examples: [] as unknown[] };
  const tq = performance.now();
  let gsum = 0, gn = 0;
  for (let dz = -R; dz <= R; dz += 1) for (let dx = -R; dx <= R; dx += 1) {
    const x = lm.x + dx + 0.5, z = lm.z + dz + 0.5;
    const p = gc.query(x, z); out.n++;
    if (!p) { out.nullPts++; continue; }
    const solid = !!w.solids.find(x, z), prop = w.propTop(x, z) > -Infinity;
    // borde: a <1 m de un sólido/auto la respuesta puede ir para cualquier lado (celdas de 1 m)
    let edge = false; for (const [ex, ez] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [0.6, 0.6], [-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6]]) { const sx = x + ex, sz = z + ez; if (!!w.solids.find(sx, sz) !== solid || (w.propTop(sx, sz) > -Infinity) !== prop) edge = true; }
    if (edge) continue;
    if (solid) { out.solid++; if (p.blocked) out.solidHit++; else if (out.examples.length < 6) out.examples.push(['sólido libre', +x.toFixed(1), +z.toFixed(1), +(p.top - p.street).toFixed(2)]); }
    else if (prop) { out.prop++; if (p.blocked) out.propHit++; }
    else {
      out.free++;
      if (p.blocked) { out.freeBlocked++; if (out.examples.length < 12) out.examples.push(['libre bloqueado', +x.toFixed(1), +z.toFixed(1), +(p.top - p.street).toFixed(2)]); }
      else { const e = Math.abs(p.ground - w.bakedGround(x, z)); gsum += e; gn++; out.groundMax = Math.max(out.groundMax, +e.toFixed(2)); }
    }
  }
  out.ms = +(performance.now() - tq).toFixed(0); out.usPerQuery = +((performance.now() - tq) / out.n * 1000).toFixed(0);
  // cableado: la API pública del mundo con esta malla como "Google" visible (mezcla 1)
  const W = world as unknown as { gcol: unknown; googleActive: boolean; gBlend: number; fade: { phase: number }; groundHeight(x: number, z: number): number; surfaceHeight(x: number, z: number): number; isBlocked(x: number, z: number): boolean; lowObstacleHeight(x: number, z: number): number };
  const saved = { gcol: W.gcol, act: W.googleActive, bl: W.gBlend };
  W.gcol = gc; W.gBlend = 1;
  let apiMismatch = 0, apiN = 0, minDelta = 0;
  for (let k = 0; k < 400; k++) {
    const x = lm.x + (Math.random() - 0.5) * 2 * R, z = lm.z + (Math.random() - 0.5) * 2 * R;
    const p = gc.query(x, z); if (!p) continue; apiN++;
    const gh = W.groundHeight(x, z), sh = W.surfaceHeight(x, z), bl = W.isBlocked(x, z);
    if (Math.abs(gh - Math.max(p.ground, -1e9)) > 0.01 || Math.abs(sh - p.top) > 0.01 && sh < p.top || bl !== p.blocked) apiMismatch++;
    minDelta = Math.min(minDelta, gh - w.bakedGround(x, z));
  }
  // mezcla a medias: la altura queda entre horneado y malla (sin saltos)
  W.gBlend = 0.5; const xm = lm.x + 3, zm = lm.z + 3, pm = gc.query(xm, zm);
  const half = pm ? +(W.groundHeight(xm, zm) - (w.bakedGround(xm, zm) + pm.ground) / 2).toFixed(3) : null;
  W.gcol = saved.gcol; W.gBlend = saved.bl;
  Object.assign(out, { apiN, apiMismatch, halfBlendErr: half, minGroundMinusBaked: +minDelta.toFixed(2) });
  out.groundErr = +(gsum / Math.max(1, gn)).toFixed(3);
  return { ...out, rays: src.rays, usPerRay: +(src.rayMs / src.rays * 1000).toFixed(1) };
}
(window as unknown as Record<string, unknown>).__testCollide = testCollide;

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
