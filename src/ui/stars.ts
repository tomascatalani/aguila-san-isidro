// Estrellas para juntar: un camino de estrellas doradas entre la jugadora y el objetivo de la misión.
// Colocación guiada por la cámara: las próximas estrellas caen siempre en la zona central de la pantalla
// (en vuelo, más bajas que el águila: la cámara mira hacia abajo), con tamaño en pantalla acotado.
// La próxima tiene un rayo de luz; si quedó fuera de cuadro, una flechita dorada en el borde la señala.
// Barato: estrellas y halos instanciados + rayo + gigante (mesh + destello) + chispas = 6 draw calls.
import * as THREE from 'three';
import type { GameContext } from '../core/types';

export interface StarGoal {
  /** cambia cuando cambia el objetivo: se regenera el camino */
  key: string;
  /** 'fly': camino en el aire; 'walk': camino a pie; 'up': volá alto */
  kind: 'fly' | 'walk' | 'up';
  x?: number;
  z?: number;
  /** estrella gigante arcoíris en el objetivo (vale 10) */
  giant?: boolean;
  /** estrella gigante extra en el camino (tramos largos): dónde y con qué id */
  giantAt?: { x: number; z: number; id: string };
}

interface Star { x: number; y: number; z: number; minY: number; ph: number; air: boolean; yInit: boolean }
const MAX = 40;
const MAXP = 90;
/** tamaño en pantalla (fracción del alto) de la próxima, la siguiente, ... */
const FRAC = [0.09, 0.065, 0.05, 0.04, 0.033];
/** dónde cae en pantalla en vuelo (fracción del alto, desde arriba): la próxima justo arriba del águila, las siguientes más arriba, sin llegar a la brújula */
const ROW = [0.37, 0.3, 0.25, 0.22, 0.2];

function starGeometry() {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 1.5 : 0.68;
    if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.35, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.18, bevelThickness: 0.2, curveSegments: 1 });
  g.center();
  return g;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowTexture = () => canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,236,140,.85)');
  gr.addColorStop(0.6, 'rgba(255,200,40,.25)');
  gr.addColorStop(1, 'rgba(255,200,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
/** rayo de luz vertical (suave a los lados y en las puntas) */
const beamTexture = () => canvasTex(32, 128, (g) => {
  for (let y = 0; y < 128; y++) {
    const v = Math.sin((y / 127) * Math.PI);
    const gr = g.createLinearGradient(0, 0, 32, 0);
    gr.addColorStop(0, 'rgba(255,220,90,0)');
    gr.addColorStop(0.5, `rgba(255,245,190,${(0.9 * v).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(255,220,90,0)');
    g.fillStyle = gr; g.fillRect(0, y, 32, 1);
  }
});
/** destello con rayos (estrella gigante de lejos) */
const flareTexture = () => canvasTex(128, 128, (g) => {
  g.translate(64, 64);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 40);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 40, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 12; i++) {
    g.rotate(Math.PI / 6);
    const L = i % 2 ? 44 : 62;
    const rg = g.createLinearGradient(0, 0, 0, -L);
    rg.addColorStop(0, 'rgba(255,255,255,.95)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.beginPath(); g.moveTo(-4, 0); g.lineTo(0, -L); g.lineTo(4, 0); g.closePath(); g.fill();
  }
});

export class Stars {
  /** estrellas juntadas en total */
  count = 0;
  onCollect: (count: number, streak: number) => void = () => {};
  /** id: 'goal' (la gigante del modo libre) o el id de la gigante del camino */
  onGiant: (id: string) => void = () => {};
  /** la gigante quedó a la vista (una vez por gigante) */
  onGiantSeen: (id: string) => void = () => {};
  private giantId = '';
  private giantSeen = new Set<string>();
  /** flechita dorada en el borde de la pantalla (la agrega index al HUD) */
  arrowEl = document.createElement('div');

  private ctx: GameContext | null = null;
  private stars: Star[] = [];
  private geo!: THREE.ExtrudeGeometry;
  private mesh!: THREE.InstancedMesh;
  private halo!: THREE.InstancedMesh;
  private beam!: THREE.Mesh;
  private giant!: THREE.Mesh;
  private flare!: THREE.Sprite;
  private giantOn = false;
  private giantInit = false;
  private giantMinY = 0;
  private gx = 0; private gz = 0;
  private sparks!: THREE.Points;
  private sp = new Float32Array(MAXP * 3);
  private sv = new Float32Array(MAXP * 3);
  private sl = new Float32Array(MAXP);
  private spNext = 0;
  private disposables: { dispose(): void }[] = [];
  private key = '';
  private modeKey = '';
  private t = 0;
  private dt = 0;
  private acc = 0;
  private regenCool = 0;
  private offT = 0;
  private streak = 0;
  private lastGrab = -99;
  private arrowOn = false;
  private walkHiddenT = 0;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private pr = new THREE.Vector3();
  private s3 = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor() {
    this.arrowEl.className = 'ag-star-arrow';
    this.arrowEl.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M37 20 L9 5 L15 20 L9 35 Z" fill="#ffd21f" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>';
  }

  init(ctx: GameContext) {
    this.ctx = ctx;
    this.geo = starGeometry();
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd21f', emissive: '#ffb000', emissiveIntensity: 0.85, metalness: 0.35, roughness: 0.3, fog: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(this.geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'ui-stars';
    const tex = glowTexture();
    const hmat = new THREE.MeshBasicMaterial({ map: tex, color: '#ffc93a', opacity: 0.8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    const plane = new THREE.PlaneGeometry(1, 1);
    this.halo = new THREE.InstancedMesh(plane, hmat, MAX);
    this.halo.count = 0;
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 2;
    // rayo de luz de la próxima
    const btex = beamTexture();
    const bmat = new THREE.MeshBasicMaterial({ map: btex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(plane, bmat);
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.beam.renderOrder = 2;
    // estrella gigante arcoíris + destello con rayos (se ve por encima de los edificios)
    const gmat = new THREE.MeshBasicMaterial({ color: '#ff4fa0', fog: false, toneMapped: false });
    this.giant = new THREE.Mesh(this.geo, gmat);
    this.giant.visible = false;
    this.giant.frustumCulled = false;
    const ftex = flareTexture();
    const smat = new THREE.SpriteMaterial({ map: ftex, color: '#ffffff', transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.flare = new THREE.Sprite(smat);
    this.flare.visible = false;
    this.flare.renderOrder = 3;
    // chispas
    this.sp.fill(-1e5);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3));
    const pmat = new THREE.PointsMaterial({ map: tex, size: 1.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffe066', fog: false, toneMapped: false });
    this.sparks = new THREE.Points(pg, pmat);
    this.sparks.frustumCulled = false;
    ctx.scene.add(this.mesh, this.halo, this.beam, this.giant, this.flare, this.sparks);
    this.disposables.push(this.geo, mat, tex, hmat, plane, btex, bmat, gmat, ftex, smat, pg, pmat);
  }

  dispose() {
    this.ctx?.scene.remove(this.mesh, this.halo, this.beam, this.giant, this.flare, this.sparks);
    for (const d of this.disposables) d.dispose();
    this.mesh?.dispose(); this.halo?.dispose();
    this.disposables = [];
  }

  /** cuántas hay vivas (pruebas) */
  get alive() { return this.stars.length; }
  /** posiciones vivas, en orden (pruebas) */
  positions() { return this.stars.map((s) => ({ x: s.x, y: s.y, z: s.z })); }

  private gnd(x: number, z: number) { try { return this.ctx!.world.groundHeight(x, z); } catch { return 0; } }
  private surf(x: number, z: number) { try { return this.ctx!.world.surfaceHeight(x, z); } catch { return this.gnd(x, z); } }
  /** a pie: ni dentro de una casa ni sobre un obstáculo bajo (bancos, autos, monumento) */
  private blockedWalk(x: number, z: number) {
    const w = this.ctx!.world;
    try {
      const g = this.gnd(x, z);
      if (w.isBlocked(x, z) || this.surf(x, z) - g > 1.5) return true;
      return !!w.lowObstacleHeight && w.lowObstacleHeight(x, z) - g > 0.3;
    } catch { return false; }
  }
  /** a pie: el tramo no atraviesa casas ni cercos (muestreo cada 1,5 m) */
  private freeLine(ax: number, az: number, bx: number, bz: number) {
    const w = this.ctx!.world;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
    for (let i = 1; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
      try { if (w.isBlocked(x, z) || this.surf(x, z) - this.gnd(x, z) > 1.5) return false; } catch { return true; }
    }
    return true;
  }
  /** ¿Alguna estrella a pie se ve en pantalla (en cuadro y sin una casa en el medio)? */
  private visibleWalk(p: THREE.Vector3) {
    const cam = this.ctx!.camera;
    return this.stars.some((s) => {
      this.pr.set(s.x, s.y, s.z).project(cam);
      return this.pr.z < 1 && Math.abs(this.pr.x) < 0.9 && Math.abs(this.pr.y) < 0.8 && Math.hypot(s.x - p.x, s.z - p.z) < 40 && this.freeLine(p.x, p.z, s.x, s.z);
    });
  }
  /** Pone una estrella a 4–5 m dentro del cuadro, lo más hacia el objetivo que se pueda. */
  private addVisibleWalk(p: THREE.Vector3, goal: StarGoal) {
    const cam = this.ctx!.camera;
    cam.getWorldDirection(this.fwd);
    const yaw = Math.atan2(this.fwd.x, this.fwd.z);
    let tx = this.fwd.x, tz = this.fwd.z;
    if (goal.x !== undefined) { const l = Math.hypot(goal.x - p.x, goal.z! - p.z) || 1; tx = (goal.x - p.x) / l; tz = (goal.z! - p.z) / l; }
    let best: { x: number; z: number; sc: number } | null = null;
    for (const r of [4.5, 4, 5.5, 3.5]) {
      for (const deg of [-12, 12, -25, 25, -38, 38, 0]) {
        const a = yaw + (deg * Math.PI) / 180;
        const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        if (this.blockedWalk(x, z) || !this.freeLine(p.x, p.z, x, z)) continue;
        const sc = Math.sin(a) * tx + Math.cos(a) * tz - Math.abs(deg) * 0.002;
        if (!best || sc > best.sc) best = { x, z, sc };
      }
      if (best) break;
    }
    if (!best) return;
    this.stars.unshift({ x: best.x, z: best.z, y: this.gnd(best.x, best.z) + 1.3, minY: 0, ph: Math.random() * 6, air: false, yInit: true });
    if (this.stars.length > MAX) this.stars.length = MAX;
  }
  /** techo más alto en el tramo (a..b), muestreado cada 10 m */
  private segSurf(ax: number, az: number, bx: number, bz: number) {
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(L / 10));
    let m = -Infinity;
    for (let i = 0; i <= n; i++) m = Math.max(m, this.surf(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n));
    return m;
  }

  update(dt: number, goal: StarGoal | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.t += dt;
    this.dt = dt;
    this.regenCool -= dt;
    const p = ctx.player.position;
    const flying = ctx.player.mode !== 'walk';
    const mk = `${goal?.key ?? '-'}|${goal?.kind}|${goal?.giantAt?.id ?? ''}`;
    if (mk !== this.key) { this.key = mk; this.generate(goal); }
    else if ((this.acc += dt) > 0.5) {
      this.acc = 0;
      let regen = false;
      if (ctx.player.mode !== 'transforming' && (flying ? 'f' : 'w') !== this.modeKey) regen = true; // se transformó
      else if (this.regenCool <= 0 && goal) {
        let near = Infinity;
        for (const s of this.stars) near = Math.min(near, Math.hypot(s.x - p.x, s.z - p.z));
        const remain = goal.x !== undefined ? Math.hypot(goal.x - p.x, goal.z! - p.z) : Infinity;
        if (this.stars.length === 0 && remain > (flying ? 120 : 20)) regen = true; // se acabaron
        else if (this.stars.length && near > (flying ? 220 : 35)) regen = true; // se alejó del camino
        else if (flying && this.offT > 1.8) regen = true; // en vuelo la próxima quedó fuera de cuadro: camino nuevo por delante
      }
      if (regen && goal) this.generate(goal);
      // a pie: SIEMPRE al menos una estrella visible en cuadro (p.ej. dentro de un jardín cercado)
      else if (!flying && goal && ctx.player.mode === 'walk') {
        this.walkHiddenT = this.visibleWalk(p) ? 0 : this.walkHiddenT + 0.5;
        if (this.walkHiddenT >= 1.5) { this.walkHiddenT = 0; this.addVisibleWalk(p, goal); }
      }
    }
    this.collect(p, flying);
    this.place(dt);
    this.updateGiant(dt, p, flying);
    this.draw();
    this.updateSparks(dt);
  }

  private collect(p: THREE.Vector3, flying: boolean) {
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      const dh = Math.hypot(s.x - p.x, s.z - p.z);
      // en vuelo: cilindro generoso (pasar por encima también vale); a pie: al lado
      const ok = flying ? dh < 10 && s.y - p.y < 15 && p.y - s.y < 28 : dh < 2.2 && Math.abs(s.y - (p.y + 1)) < 2.5;
      if (!ok) continue;
      this.stars.splice(i, 1);
      this.burst(s.x, s.y, s.z, 16);
      this.streak = this.t - this.lastGrab < 6 ? this.streak + 1 : 0;
      this.lastGrab = this.t;
      this.count++;
      this.onCollect(this.count, this.streak);
    }
  }

  /** Datos de cámara: inclinación hacia abajo, fov vertical y tan(fov/2). */
  private camInfo() {
    const cam = this.ctx!.camera;
    cam.getWorldDirection(this.fwd);
    const pitch = Math.asin(Math.max(-1, Math.min(1, -this.fwd.y)));
    const vfov = THREE.MathUtils.degToRad(cam.fov);
    return { cam, pitch, vfov, th: Math.tan(vfov / 2) };
  }

  /** Altura para que un punto a distancia horizontal dh de la cámara caiga a una fracción `row` del alto de pantalla. */
  private yForRow(cy: number, dh: number, row: number, pitch: number, vfov: number) {
    const a = pitch + Math.atan((row - 0.5) * 2 * Math.tan(vfov / 2)); // ángulo de depresión (perspectiva)
    return cy - dh * Math.tan(Math.max(-0.5, Math.min(1.3, a)));
  }

  /** Altura exacta (con la proyección real de la cámara) para que (x,z) caiga a la fracción `row` del alto de pantalla. */
  private yOnScreen(x: number, z: number, row: number, lo: number, hi: number) {
    const cam = this.ctx!.camera;
    const want = 1 - 2 * row; // y NDC
    // en NDC la y sube cuando sube la altura: búsqueda binaria
    for (let it = 0; it < 16; it++) {
      const mid = (lo + hi) / 2;
      this.pr.set(x, mid, z).project(cam);
      if (this.pr.z > 1) return NaN;
      if (this.pr.y < want) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /** En vuelo, las alturas siguen a la cámara: las próximas siempre en la zona central (y nunca dentro de un techo). */
  private place(dt: number) {
    const { cam, pitch, vfov } = this.camInfo();
    const c = cam.position;
    const k = Math.min(1, dt * 2.5);
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      if (!s.air) continue;
      const dh = Math.hypot(s.x - c.x, s.z - c.z);
      const row = ROW[Math.min(i, ROW.length - 1)];
      const ahead = (s.x - c.x) * this.fwd.x + (s.z - c.z) * this.fwd.z > 5;
      let y = i < 4 && ahead ? this.yOnScreen(s.x, s.z, row, c.y - 400, c.y + 60) : NaN;
      if (!Number.isFinite(y)) y = this.yForRow(c.y, dh, row, pitch, vfov);
      const want = Math.min(Math.max(s.minY, c.y + 25), Math.max(s.minY, y));
      if (!s.yInit) { s.y = want; s.yInit = true; } else s.y += (want - s.y) * k;
    }
  }

  private updateGiant(dt: number, p: THREE.Vector3, flying: boolean) {
    if (!this.giantOn) return;
    const { cam, pitch, vfov, th } = this.camInfo();
    const c = cam.position;
    const dh = Math.hypot(this.gx - c.x, this.gz - c.z);
    const far = dh > 320;
    // de lejos: destello alto por encima de los edificios; de cerca: baja a la zona central (bajo la brújula)
    // de lejos sólo el destello (se dibuja encima de los edificios) justo debajo de la brújula; de cerca la estrella, en la zona central
    const ahead = (this.gx - c.x) * this.fwd.x + (this.gz - c.z) * this.fwd.z > 5;
    const rowY = (row: number) => { const y = ahead ? this.yOnScreen(this.gx, this.gz, row, c.y - 2000, c.y + 300) : NaN; return Number.isFinite(y) ? y : this.yForRow(c.y, dh, row, pitch, vfov); };
    const want = far ? rowY(0.27) : Math.min(Math.max(this.giantMinY, c.y + 20), Math.max(this.giantMinY, rowY(0.36)));
    this.giant.visible = !far;
    const g = this.giant.position;
    if (!this.giantInit) { g.set(this.gx, want, this.gz); this.giantInit = true; }
    g.set(this.gx, g.y + (want - g.y) * Math.min(1, dt * 1.5), this.gz);
    if (Math.hypot(g.x - p.x, g.z - p.z) < (flying ? 16 : 8) && p.y - g.y < 35 && g.y - p.y < 20) {
      this.giantOn = false;
      this.giant.visible = this.flare.visible = false;
      this.burst(g.x, g.y, g.z, MAXP);
      this.count += 10;
      this.onGiant(this.giantId);
      return;
    }
    // "¡Mirá la estrella gigante!" la primera vez que entra en cuadro
    if (!this.giantSeen.has(this.giantId) && dh < 900) {
      this.pr.copy(g).project(cam);
      if (this.pr.z < 1 && Math.abs(this.pr.x) < 0.8 && Math.abs(this.pr.y) < 0.85) { this.giantSeen.add(this.giantId); this.onGiantSeen(this.giantId); }
    }
    const d = c.distanceTo(g);
    const worldH = 2 * d * th; // alto visible a esa distancia
    const pulse = 1 + 0.1 * Math.sin(this.t * 5);
    this.giant.scale.setScalar(((0.11 * worldH) / 3) * pulse);
    this.giant.rotation.y = this.t * 1.6;
    this.flare.position.copy(g);
    this.flare.scale.setScalar((far ? 0.3 : 0.22) * worldH * pulse);
    this.flare.material.rotation = this.t * 0.4;
    (this.giant.material as THREE.MeshBasicMaterial).color.setHSL((this.t * 0.25) % 1, 1, 0.6);
    this.flare.material.color.setHSL((this.t * 0.25 + 0.5) % 1, 1, 0.8);
  }

  private draw() {
    const { cam, th } = this.camInfo();
    const n = Math.min(this.stars.length, MAX);
    const W = window.innerWidth, H = window.innerHeight;
    for (let i = 0; i < n; i++) {
      const s = this.stars[i];
      const ph = this.t * 2 + s.ph;
      this.v.set(s.x, s.y + Math.sin(ph) * (s.air ? 0.6 : 0.12), s.z);
      const d = Math.max(1, cam.position.distanceTo(this.v));
      // tamaño en pantalla acotado: la próxima ~8% del alto, las siguientes decrecen hasta ~3% (nunca más de 12%)
      const frac = Math.min(0.12, FRAC[Math.min(i, FRAC.length - 1)] * (i === 0 ? 1 + 0.15 * Math.sin(this.t * 6) : 1));
      const k = (frac * 2 * d * th) / 3;
      // de frente a la cámara con un vaivén (girando entera se ve de canto y "desaparece")
      this.e.set(0, Math.atan2(cam.position.x - s.x, cam.position.z - s.z) + 0.6 * Math.sin(this.t * 2.2 + s.ph), 0);
      this.q.setFromEuler(this.e);
      this.s3.setScalar(k);
      this.m4.compose(this.v, this.q, this.s3);
      this.mesh.setMatrixAt(i, this.m4);
      this.s3.setScalar(k * (i === 0 ? 3.4 + 0.6 * Math.sin(this.t * 6) : 2.4));
      this.m4.compose(this.v, cam.quaternion, this.s3);
      this.halo.setMatrixAt(i, this.m4);
      if (i === 0) {
        // rayo de luz vertical en la próxima (gira sólo en vertical para mirar a la cámara)
        this.beam.visible = true;
        this.beam.position.copy(this.v);
        this.beam.rotation.set(0, Math.atan2(cam.position.x - s.x, cam.position.z - s.z), 0);
        this.beam.scale.set(k * 2.2, k * (s.air ? 6 : 10), 1);
        // ¿quedó fuera de cuadro?
        this.pr.copy(this.v).project(cam);
        const behind = this.pr.z > 1;
        const sx = ((this.pr.x + 1) / 2) * W, sy = ((1 - this.pr.y) / 2) * H;
        const inSafe = !behind && sx > W * 0.15 && sx < W * 0.85 && sy > H * 0.15 && sy < H * 0.8;
        const off = behind || sx < W * 0.04 || sx > W * 0.96 || sy < H * 0.04 || sy > H * 0.96;
        this.offT = inSafe ? 0 : this.offT + this.dt;
        this.arrow(off, this.pr.x * (behind ? -1 : 1), this.pr.y * (behind ? -1 : 1), behind);
      }
    }
    if (!n) { this.beam.visible = false; this.offT = 0; this.arrow(false, 0, 0, false); }
    this.mesh.count = this.halo.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.halo.instanceMatrix.needsUpdate = true;
  }

  /** Flechita dorada en el borde, apuntando a la próxima estrella cuando no se ve. */
  private arrow(on: boolean, nx: number, ny: number, behind: boolean) {
    if (on !== this.arrowOn) { this.arrowOn = on; this.arrowEl.classList.toggle('ag-show', on); }
    if (!on) return;
    let ax = nx;
    const ay = -ny; // pantalla: y hacia abajo
    if (behind && Math.abs(ax) < 0.25) ax = ax < 0 ? -1 : 1; // atrás: hacia el costado más corto
    const a = Math.atan2(ay, ax);
    // sobre una elipse dentro de la zona segura (lejos del HUD de arriba y de los botones)
    const W = window.innerWidth, H = window.innerHeight;
    const x = W * 0.46 + Math.cos(a) * W * 0.27, y = H * 0.5 + Math.sin(a) * H * 0.27;
    this.arrowEl.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px) rotate(${a.toFixed(3)}rad)`;
  }

  private burst(x: number, y: number, z: number, n: number) {
    for (let k = 0; k < n; k++) {
      const i = this.spNext; this.spNext = (this.spNext + 1) % MAXP;
      this.sp[i * 3] = x; this.sp[i * 3 + 1] = y; this.sp[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2, sp = 6 + Math.random() * 10;
      this.sv[i * 3] = Math.cos(a) * Math.cos(b) * sp; this.sv[i * 3 + 1] = Math.sin(b) * sp + 4; this.sv[i * 3 + 2] = Math.sin(a) * Math.cos(b) * sp;
      this.sl[i] = 0.7 + Math.random() * 0.4;
    }
  }

  private updateSparks(dt: number) {
    let any = false;
    for (let i = 0; i < MAXP; i++) {
      if (this.sl[i] <= 0) continue;
      any = true;
      this.sl[i] -= dt;
      if (this.sl[i] <= 0) { this.sp[i * 3 + 1] = -1e5; continue; }
      this.sv[i * 3 + 1] -= 9 * dt;
      this.sp[i * 3] += this.sv[i * 3] * dt; this.sp[i * 3 + 1] += this.sv[i * 3 + 1] * dt; this.sp[i * 3 + 2] += this.sv[i * 3 + 2] * dt;
    }
    if (any || this.sparks.visible) (this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.sparks.visible = any;
  }

  private generate(goal: StarGoal | null) {
    const ctx = this.ctx!;
    const p = ctx.player.position;
    this.stars = [];
    this.regenCool = 3;
    this.offT = 0;
    const flying = ctx.player.mode !== 'walk';
    this.modeKey = flying ? 'f' : 'w';
    // gigante
    const gs = goal?.giantAt ?? (goal?.giant && goal.x !== undefined ? { x: goal.x, z: goal.z!, id: 'goal' } : null);
    this.giantOn = !!gs;
    this.giant.visible = this.flare.visible = this.giantOn;
    if (gs) {
      this.giantId = gs.id;
      // al costado del lugar, en aire libre (lejos de torres: así puede quedar baja y en cuadro), del lado de donde viene
      const gx0 = gs.x, gz0 = gs.z;
      const dx = p.x - gx0, dz = p.z - gz0, dl = Math.hypot(dx, dz) || 1;
      const around = (x: number, z: number) => Math.max(this.segSurf(x - 14, z, x + 14, z), this.segSurf(x, z - 14, x, z + 14));
      let best = { x: gx0 + (dx / dl) * 60, z: gz0 + (dz / dl) * 60, sc: Infinity, h: 0 };
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        for (const r of [50, 80]) {
          const x = gx0 + Math.cos(a) * r, z = gz0 + Math.sin(a) * r;
          const h = around(x, z) - this.gnd(x, z);
          const facing = 1 - (Math.cos(a) * dx + Math.sin(a) * dz) / dl; // 0 = del lado de donde viene
          const sc = h + facing * 6;
          if (sc < best.sc) best = { x, z, sc, h };
        }
      }
      this.gx = best.x; this.gz = best.z;
      this.giantMinY = around(this.gx, this.gz) + 15;
      this.giantInit = false;
    }
    if (!goal) return;
    const h = ctx.player.heading;
    const fx = Math.sin(h), fz = -Math.cos(h);
    const hasT = goal.x !== undefined && goal.kind !== 'up';

    if (!flying && goal.kind !== 'up') {
      // A PIE: la próxima a 6–9 m adelante hacia el objetivo, a 1,3 m, 1,5 m al costado (que el cuerpo no la tape).
      // El camino avanza de a 9 m apuntando al objetivo; si una casa o un cerco lo corta, dobla (rodea).
      let gx = p.x + fx * 80, gz = p.z + fz * 80;
      if (hasT) { gx = goal.x!; gz = goal.z!; if (Math.hypot(gx - p.x, gz - p.z) < 5) return; }
      let cx = p.x, cz = p.z, walked = 0;
      for (let i = 0; i < 12; i++) {
        const left = Math.hypot(gx - cx, gz - cz);
        if (left < 4) break;
        const step = Math.min(i === 0 ? 7.5 : 9, left);
        const ux = (gx - cx) / left, uz = (gz - cz) / left;
        let moved = false;
        for (const deg of [0, 25, -25, 50, -50, 75, -75, 100, -100]) {
          const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
          const dx = ux * ca - uz * sa, dz = ux * sa + uz * ca;
          const nx = cx + dx * step, nz = cz + dz * step;
          if (!this.freeLine(cx, cz, nx, nz)) continue;
          // estrella al costado de la línea (zigzag; más abierta cuanto más lejos, así la nena no la tapa)
          const side = i % 2 ? -1 : 1;
          const base = Math.min(5, 1.5 + 0.25 * walked);
          let sx = nx, sz = nz;
          for (const [off, sg] of [[base, side], [base, -side], [1, side], [1, -side], [0, 1]] as const) {
            const x = nx - dz * off * sg, z = nz + dx * off * sg;
            if (!this.blockedWalk(x, z) && this.freeLine(nx, nz, x, z)) { sx = x; sz = z; break; }
          }
          this.stars.push({ x: sx, z: sz, y: this.gnd(sx, sz) + 1.3, minY: 0, ph: Math.random() * 6, air: false, yInit: true });
          cx = nx; cz = nz; walked += step; moved = true;
          break;
        }
        if (!moved) break;
      }
      return;
    }

    // EN VUELO: curva suave que sale hacia donde mira y dobla hacia el objetivo (así las próximas quedan en cuadro)
    let tx: number, tz: number;
    if (hasT) { tx = goal.x!; tz = goal.z!; } else { tx = p.x + fx * 420; tz = p.z + fz * 420; }
    const L = Math.hypot(tx - p.x, tz - p.z);
    if (L < 50) return;
    const c1x = p.x + fx * Math.min(260, L * 0.45), c1z = p.z + fz * Math.min(260, L * 0.45);
    const bez = (t: number) => { const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t; return [a * p.x + b * c1x + c * tx, a * p.z + b * c1z + c * tz]; };
    // muestreo por longitud de arco: la primera cerca (~28 m: así cae en el centro de la pantalla aunque vuele bajo), después cada 50 m
    const pts: number[][] = [];
    let acc = 0, last = bez(0), next = 28;
    const spacing = L > 1800 ? L / 36 : 50;
    for (let i = 1; i <= 400 && pts.length < MAX; i++) {
      const q = bez(i / 400);
      acc += Math.hypot(q[0] - last[0], q[1] - last[1]);
      last = q;
      if (acc >= next) {
        if (hasT && Math.hypot(tx - q[0], tz - q[1]) < 25) break;
        pts.push(q); next += spacing;
      }
    }
    // vaivén suave a los costados (un camino que se ve, no una columna detrás del águila)
    const ph0 = (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2);
    let px = p.x, pz = p.z;
    for (let i = 0; i < pts.length; i++) {
      const [bx, bz] = pts[i];
      const nx = i + 1 < pts.length ? pts[i + 1][0] - bx : bx - px, nz = i + 1 < pts.length ? pts[i + 1][1] - bz : bz - pz;
      const nl = Math.hypot(nx, nz) || 1;
      const lat = Math.sin(ph0 + i * 0.9) * Math.min(16, 6 + i * 4) * (hasT ? Math.min(1, Math.hypot(tx - bx, tz - bz) / 150) : 1);
      const x = bx - (nz / nl) * lat, z = bz + (nx / nl) * lat;
      // nunca dentro de un obstáculo del tramo (la Catedral): sobre el techo más alto del tramo y bien arriba del techo de abajo
      const local = Math.max(this.surf(x, z), this.surf(x + 8, z), this.surf(x - 8, z), this.surf(x, z + 8), this.surf(x, z - 8));
      const minY = Math.max(this.segSurf(px, pz, x, z) + 6, local + 8, this.gnd(x, z) + 12);
      this.stars.push({ x, z, y: minY, minY, ph: Math.random() * 6, air: true, yInit: false });
      px = x; pz = z;
    }
  }
}
