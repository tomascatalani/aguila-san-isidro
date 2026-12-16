// Harness de desarrollo del jugador: mundo falso (plano ondulado + cajas) e input por teclado/mouse.
// Abrir con `npm run dev` en /src/player/dev.html
import * as THREE from 'three';
import type { GameContext, InputState, WorldApi, PlayerApi } from '../core/types';
import { createPlayer } from './index';
import { loadEagle } from './eagle';
import { buildHumanoid } from '../characters';

const VIEW = new URLSearchParams(location.search).get('view') ?? 'game';

/** Vitrina del águila: costado, arriba, atrás y 3/4 (para revisar el modelo) */
async function eagleShowcase() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setScissorTest(true);
  document.getElementById('app')!.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9cc8ef');
  scene.add(new THREE.HemisphereLight('#eaf4ff', '#7a8a5a', 1.3));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2); sun.position.set(3, 6, 2); scene.add(sun);
  const e = await loadEagle(false);
  scene.add(e.root);
  const flap = Number(new URLSearchParams(location.search).get('flap') ?? '0');
  const views: [number, number, number][] = [[4, 0.2, 0], [0, 4.5, 0.01], [0, 0.8, 4], [-2.6, 1.6, -2.6]];
  const cams = views.map((v) => { const c = new THREE.PerspectiveCamera(35, (innerWidth / 2) / (innerHeight / 2), 0.1, 100); c.position.set(...v); c.lookAt(0, 0, 0); return c; });
  const dev = { t: 0, step(sec: number) { for (let t = 0; t < sec; t += 1 / 30) e.update(1 / 30, flap, 1, 0); draw(); } };
  const draw = () => {
    const w = innerWidth / 2, h = innerHeight / 2;
    cams.forEach((c, i) => { const x = (i % 2) * w, y = (1 - Math.floor(i / 2)) * h; renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h); renderer.render(scene, c); });
  };
  (window as unknown as { __dev: unknown }).__dev = dev;
  dev.step(0.1);
}


interface Box { x0: number; x1: number; z0: number; z1: number; top: number; }

function rand(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

export const counts = { g: 0, s: 0, b: 0 };
function createFakeWorld(): WorldApi {
  const boxes: Box[] = [];
  const CELL = 50;
  const hash = new Map<string, Box[]>();
  const gh = (x: number, z: number) => 4 * Math.sin(x / 140) * Math.cos(z / 170) + 2 * Math.sin((x + z) / 60) * 0.3;
  const addBox = (cx: number, cz: number, w: number, d: number, h: number) => {
    const base = gh(cx, cz);
    const b: Box = { x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, top: base + h };
    boxes.push(b);
    for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++)
      for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
        const k = i + ',' + j; if (!hash.has(k)) hash.set(k, []); hash.get(k)!.push(b);
      }
    return b;
  };
  const find = (x: number, z: number) => {
    const l = hash.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    if (!l) return null;
    let best: Box | null = null;
    for (const b of l) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && (!best || b.top > best.top)) best = b;
    return best;
  };
  // "Catedral": nave + torre en el origen
  addBox(0, 10, 22, 50, 18);
  addBox(0, -18, 9, 9, 62);
  // pasillo de 2 m de ancho (pruebas de cámara)
  addBox(-43, 35, 4, 30, 8);
  addBox(-37, 35, 4, 30, 8);
  // calle de 12 m entre paredes de 50 m (pruebas de vuelo)
  addBox(-1509, -600, 6, 800, 50);
  addBox(-1491, -600, 6, 800, 50);
  // manzana gigante sin suelo libre (prueba de aterrizaje en techo)
  addBox(1300, 2200, 400, 400, 30);
  // manzanas
  const r = rand(7);
  for (let bx = -1200; bx <= 1200; bx += 110) for (let bz = -1200; bz <= 1200; bz += 110) {
    if (Math.abs(bx) < 120 && Math.abs(bz) < 120) continue; // plaza
    const n = 2 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const w = 12 + r() * 25, d = 12 + r() * 25;
      const h = r() < 0.08 ? 30 + r() * 50 : 4 + r() * 12;
      addBox(bx + (r() - 0.5) * 50, bz + (r() - 0.5) * 50, w, d, h);
    }
  }
  return {
    roads: [],
    landmarks: [{ id: 'catedral', name: 'Catedral de San Isidro', x: 0, z: 0 }],
    async init(ctx: GameContext) {
      const s = ctx.scene;
      s.background = new THREE.Color('#9cc8ef');
      s.fog = new THREE.Fog('#b8d6f0', 200, 2500);
      s.add(new THREE.HemisphereLight('#dff0ff', '#6b8a4a', 1.2));
      const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
      sun.position.set(80, 140, 60);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 400 });
      s.add(sun, sun.target);
      (this as unknown as { sun: THREE.DirectionalLight }).sun = sun;
      // terreno
      const size = 6000, seg = 200;
      const g = new THREE.PlaneGeometry(size, size, seg, seg);
      g.rotateX(-Math.PI / 2);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, gh(p.getX(i), p.getZ(i)));
      g.computeVertexNormals();
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const x = c.getContext('2d')!;
      x.fillStyle = '#6f9a4c'; x.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 3000; i++) { x.fillStyle = `rgba(${40 + Math.random() * 60},${90 + Math.random() * 60},40,0.4)`; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
      x.strokeStyle = '#ffffff40'; x.lineWidth = 2; x.strokeRect(0, 0, 256, 256);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(size / 20, size / 20); t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
      m.receiveShadow = true;
      s.add(m);
      // edificios
      const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
      const im = new THREE.InstancedMesh(geo, mat, boxes.length);
      const M = new THREE.Matrix4(); const col = new THREE.Color();
      boxes.forEach((b, i) => {
        const base = b.top - (b.top - gh((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2)) - 3;
        M.compose(new THREE.Vector3((b.x0 + b.x1) / 2, base, (b.z0 + b.z1) / 2), new THREE.Quaternion(), new THREE.Vector3(b.x1 - b.x0, b.top - base, b.z1 - b.z0));
        im.setMatrixAt(i, M);
        im.setColorAt(i, i < 2 ? col.set('#e9dccb') : col.setHSL(0.08 + r() * 0.05, 0.2 + r() * 0.2, 0.55 + r() * 0.25));
      });
      im.castShadow = true; im.receiveShadow = true;
      s.add(im);
    },
    update(_dt, focus) {
      const sun = (this as unknown as { sun: THREE.DirectionalLight }).sun;
      sun.position.set(focus.x + 80, focus.y + 140, focus.z + 60);
      sun.target.position.copy(focus);
    },
    groundHeight(x, z) { counts.g++; return gh(x, z); },
    surfaceHeight(x, z) { counts.s++; const b = find(x, z); return b ? Math.max(b.top, gh(x, z)) : gh(x, z); },
    isBlocked(x, z) { counts.b++; return !!find(x, z); },
  };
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
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 8000);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

  const input: InputState = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, jump: false, sprint: false, transform: false };
  const ctx = { scene, camera, renderer, input, uiRoot: document.getElementById('ui')!, quality: 'high' } as GameContext;
  ctx.buildHumanoid = buildHumanoid;
  ctx.world = createFakeWorld();
  ctx.player = createPlayer();
  await ctx.world.init(ctx);
  await ctx.player.init(ctx);

  // teclado
  const keys = new Set<string>();
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'KeyE' && !e.repeat) input.transform = true;
    if (e.code === 'Space') e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  let drag = false;
  renderer.domElement.addEventListener('mousedown', () => { drag = true; renderer.domElement.requestPointerLock?.(); });
  addEventListener('mouseup', () => { drag = false; });
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement || drag) { input.look.dx += e.movementX * 0.003; input.look.dy += e.movementY * 0.003; }
  });
  const readKeys = () => {
    if (dev.manual) return;
    input.move.x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    input.move.y = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    input.jump = keys.has('Space');
    input.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  };

  const hud = document.getElementById('hud')!;
  const p = ctx.player as PlayerApi & { debug: Record<string, unknown> };
  const frame = (dt: number, render = true) => {
    readKeys();
    p.update(dt);
    ctx.world.update(dt, p.position);
    if (!render) return;
    renderer.render(scene, camera);
    const d = p.debug;
    hud.textContent = `modo ${p.mode}  vel ${p.speed.toFixed(1)} m/s  rumbo ${(p.heading * 180 / Math.PI).toFixed(0)}°\n` +
      `pos ${p.position.x.toFixed(1)}, ${p.position.y.toFixed(1)}, ${p.position.z.toFixed(1)}  alt ${(p.position.y - ctx.world.surfaceHeight(p.position.x, p.position.z)).toFixed(1)}\n` +
      `${d.landing ? 'ATERRIZANDO ' : ''}anim ${d.anim}  fov ${(d.fov as number).toFixed(0)}\n` +
      `WASD mover · mouse mirar · Espacio saltar/aletear · Shift correr/picar · E transformar`;
  };
  const dev = {
    ctx, player: p, manual: false, paused: false, counts,
    /** avanza `sec` segundos con pasos fijos (para pruebas automáticas) */
    step(sec: number, dt = 1 / 30, render = true) { for (let t = 0; t < sec - 1e-6; t += dt) frame(dt, render && t + dt >= sec - 1e-6); },
    frame,
  };
  (window as unknown as { __dev: typeof dev }).__dev = dev;
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => { const dt = Math.min(clock.getDelta(), 0.05); if (!dev.paused) frame(dt); });
}
(VIEW === 'eagle' ? eagleShowcase() : main()).catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="color:red">${e}</pre>`); });
