// Harness de desarrollo de la UI: player y world falsos, sin three.js.
// Abrir con `npx vite` -> http://localhost:5173/src/ui/dev.html  (?fast salta la carga falsa, ?npcs agrega NPCs)
import * as THREE from 'three';
import type { GameContext, InputState, Landmark, PlayerApi, PlayerMode, RoadPath, WorldApi } from '../core/types';
import { latLonToLocal } from '../core/geo';
import { createUi } from './index';

const params = new URLSearchParams(location.search);
const L = (id: string, name: string, lat: number, lon: number): Landmark => ({ id, name, ...latLonToLocal(lat, lon) });
const landmarks: Landmark[] = [
  L('catedral', 'Catedral de San Isidro', -34.47165, -58.51275),
  L('hipodromo', 'Hipódromo de San Isidro', -34.4805, -58.5275),
  L('pueyrredon', 'Quinta Pueyrredón', -34.4697, -58.5160),
  L('ocampo', 'Villa Ocampo', -34.4672, -58.5113),
  L('estacion', 'Estación San Isidro', -34.4718, -58.5098),
  L('rio', 'Costa del Río de la Plata', -34.4630, -58.5050),
];
// Casas (ids de HOMES en core/config). Coordenadas aproximadas, sólo para probar.
if (!params.has('nohomes')) landmarks.push(
  L('casa-barbara', 'Casa de Barbara', -34.4740, -58.5190),
  L('casa-tom', 'Casa de Tom', -34.4880, -58.5050),
  L('casa-giuli', 'Casa de Giuli', -34.4950, -58.5130),
);

// Calles falsas: cuadrícula girada como la de San Isidro + algunas avenidas.
const roads: RoadPath[] = [];
const ang = 0.7, ca = Math.cos(ang), sa = Math.sin(ang);
const rot = (u: number, v: number) => ({ x: u * ca - v * sa, z: u * sa + v * ca });
for (let i = -30; i <= 30; i++) {
  const kind = i % 8 === 0 ? 'primary' : i % 4 === 0 ? 'secondary' : 'residential';
  roads.push({ kind, points: [rot(i * 110, -3300), rot(i * 110, 3300)] });
  roads.push({ kind: i % 10 === 0 ? 'primary' : 'residential', points: [rot(-3300, i * 110), rot(3300, i * 110)] });
}
const curve: { x: number; z: number }[] = [];
for (let t = 0; t <= 60; t++) curve.push({ x: -2500 + t * 85, z: -900 + Math.sin(t / 6) * 300 });
roads.push({ kind: 'trunk', points: curve });
for (let t = 0; t < 40; t++) roads.push({ kind: 'footway', points: [{ x: 50 + t * 9, z: 40 }, { x: 50 + t * 9, z: 120 }] });

const world: WorldApi = {
  async init() {},
  update() {},
  groundHeight: (x, z) => 10 + Math.sin(x / 400) * 4 + Math.cos(z / 300) * 3,
  surfaceHeight: (x, z) => world.groundHeight(x, z),
  isBlocked: () => false,
  roads,
  landmarks,
};
// mapa real / dibujado (contrato de WorldApi): disponible a los 2 s, salvo ?nomap
if (!params.has('nomap')) {
  const w = world as WorldApi & { mapStyle?: 'real' | 'dibujado'; realAvailable?: boolean; setMapStyle?: (s: 'real' | 'dibujado') => void };
  w.realAvailable = false;
  w.mapStyle = params.has('slowmap') || params.has('failmap') ? 'dibujado' : 'real';
  w.setMapStyle = (st) => {
    (window as unknown as { __mapCalls: string[] }).__mapCalls = [...((window as unknown as { __mapCalls?: string[] }).__mapCalls ?? []), st];
    // ?slowmap: el real tarda 3 s en llegar; ?failmap: nunca llega y a los 3 s deja de estar disponible
    if (st === 'real' && params.has('slowmap')) setTimeout(() => { w.mapStyle = 'real'; }, 3000);
    else if (st === 'real' && params.has('failmap')) setTimeout(() => { w.realAvailable = false; }, 3000);
    else w.mapStyle = st;
  };
  setTimeout(() => { w.realAvailable = true; }, 2000);
}

class FakePlayer implements PlayerApi {
  position = new THREE.Vector3(0, 10, 30);
  heading = 0;
  pitch = 0;
  mode: PlayerMode = 'walk';
  speed = 0;
  vy = 0;
  private tT = 0;
  private next: PlayerMode = 'walk';
  constructor(private input: InputState) {}
  async init() {}
  update(dt: number) {
    const i = this.input;
    this.heading += i.look.dx;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - i.look.dy));
    i.look.dx = i.look.dy = 0;
    if (i.transform) {
      i.transform = false;
      if (this.mode !== 'transforming') { this.next = this.mode === 'walk' ? 'fly' : 'walk'; this.mode = 'transforming'; this.tT = 0.8; }
    }
    if (this.mode === 'transforming' && (this.tT -= dt) <= 0) this.mode = this.next;
    const fly = this.mode === 'fly';
    const g = world.groundHeight(this.position.x, this.position.z);
    if (fly) this.heading += i.move.x * dt * 1.2;
    const v = fly ? (i.sprint ? 45 : 22) : (i.sprint ? 8 : 4);
    const fx = Math.sin(this.heading), fz = -Math.cos(this.heading);
    const fwd = fly ? Math.max(0.6, i.move.y) : i.move.y;
    const side = fly ? 0 : i.move.x;
    this.position.x += (fx * fwd + Math.cos(this.heading) * side) * v * dt;
    this.position.z += (fz * fwd + Math.sin(this.heading) * side) * v * dt;
    if (fly) this.position.y += ((i.jump ? 18 : 0) - (i.sprint ? 14 : 2)) * dt;
    else {
      if (i.jump && this.position.y <= g + 0.01) this.vy = 5;
      this.vy -= 15 * dt; this.position.y += this.vy * dt;
    }
    if (this.position.y < g) { this.position.y = g; this.vy = 0; }
    this.speed = Math.hypot(fwd, side) * v;
  }
}

async function main() {
  const input: InputState = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, jump: false, sprint: false, transform: false };
  const player = new FakePlayer(input);
  const uiRoot = document.getElementById('ui')!;
  const ctx = { input, world, player, uiRoot, quality: 'high' } as unknown as GameContext;
  if (params.has('npcs')) {
    ctx.npcPositions = () => [
      { id: 'tom', x: 40, z: -60 }, { id: 'giuli', x: -120, z: 200 }, { id: 'barbara', x: 300, z: 90 },
    ];
  }
  const ui = createUi();
  if (!params.has('fast')) {
    const steps = ['Cargando el mapa…', 'Plantando árboles…', 'Construyendo casas…', 'Llamando a la familia…'];
    for (let s = 0; s < steps.length; s++) { ui.setLoading(steps[s], (s + 1) / (steps.length + 1)); await new Promise((r) => setTimeout(r, 500)); }
  }
  await ui.init(ctx);

  const bg = document.getElementById('bg') as HTMLCanvasElement;
  const g = bg.getContext('2d')!;
  const dbg = document.getElementById('dbg')!;
  (window as unknown as { __dev: unknown }).__dev = { ctx, player, input };
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    ui.update(dt);
    player.update(dt);
    // fondo: cielo/suelo que se mueve con la mirada y postes en la dirección de cada lugar
    const W = (bg.width = innerWidth), H = (bg.height = innerHeight);
    const hz = H / 2 + player.pitch * H * 0.6;
    const sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, '#4f9fe8'); sky.addColorStop(1, '#cfe8ff');
    g.fillStyle = sky; g.fillRect(0, 0, W, hz);
    g.fillStyle = player.mode === 'walk' ? '#7cb860' : '#5d9a50'; g.fillRect(0, hz, W, H - hz);
    const fov = 1.2;
    for (const l of landmarks) {
      const b = Math.atan2(l.x - player.position.x, -(l.z - player.position.z));
      const rel = Math.atan2(Math.sin(b - player.heading), Math.cos(b - player.heading));
      if (Math.abs(rel) > fov) continue;
      const x = W / 2 + (rel / fov) * W / 2;
      const d = Math.hypot(l.x - player.position.x, l.z - player.position.z);
      const h = Math.max(20, 4000 / (d + 20));
      g.fillStyle = '#b5651d'; g.fillRect(x - h / 6, hz - h, h / 3, h);
      g.fillStyle = '#222'; g.font = '13px sans-serif'; g.textAlign = 'center'; g.fillText(l.name, x, hz - h - 6);
    }
    const p = player.position;
    dbg.textContent = `mode=${player.mode} pos=(${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)}) hdg=${(player.heading * 57.3).toFixed(0)}° move=(${input.move.x.toFixed(2)},${input.move.y.toFixed(2)}) jump=${input.jump} sprint=${input.sprint}`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
main();
