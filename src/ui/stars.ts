// Estrellas para juntar: un camino de estrellas doradas entre la jugadora y el objetivo de la misión.
// Barato: 1 InstancedMesh (estrellas) + 1 InstancedMesh (halos) + estrella gigante (mesh + sprite) + chispas (Points).
// = 5 draw calls, ~6k triángulos con 40 estrellas vivas.
import * as THREE from 'three';
import type { GameContext } from '../core/types';

export interface StarGoal {
  /** cambia cuando cambia el objetivo: se regenera el camino */
  key: string;
  /** 'fly': camino en el aire; 'walk': camino a 1,2 m del suelo; 'up': escalera hacia arriba (volá alto) */
  kind: 'fly' | 'walk' | 'up';
  x?: number;
  z?: number;
  /** estrella gigante arcoíris en el objetivo (vale 10) */
  giant?: boolean;
}

interface Star { x: number; y: number; z: number; ph: number }
const MAX = 40;
const MAXP = 90;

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

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,236,140,.85)');
  gr.addColorStop(0.6, 'rgba(255,200,40,.25)');
  gr.addColorStop(1, 'rgba(255,200,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Stars {
  /** estrellas juntadas en total */
  count = 0;
  onCollect: (count: number, streak: number) => void = () => {};
  onGiant: () => void = () => {};

  private ctx: GameContext | null = null;
  private stars: Star[] = [];
  private geo!: THREE.ExtrudeGeometry;
  private mesh!: THREE.InstancedMesh;
  private halo!: THREE.InstancedMesh;
  private giant!: THREE.Mesh;
  private giantGlow!: THREE.Sprite;
  private giantOn = false;
  private sparks!: THREE.Points;
  private sp = new Float32Array(MAXP * 3);
  private sv = new Float32Array(MAXP * 3);
  private sl = new Float32Array(MAXP);
  private spNext = 0;
  private disposables: { dispose(): void }[] = [];
  private key = '';
  private modeKey = '';
  private t = 0;
  private acc = 0;
  private regenCool = 0;
  private streak = 0;
  private lastGrab = -99;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s3 = new THREE.Vector3();

  init(ctx: GameContext) {
    this.ctx = ctx;
    this.geo = starGeometry();
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd21f', emissive: '#ffb000', emissiveIntensity: 0.8, metalness: 0.35, roughness: 0.3, fog: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(this.geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'ui-stars';
    const tex = glowTexture();
    const hmat = new THREE.MeshBasicMaterial({ map: tex, color: '#ffc93a', opacity: 0.75, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    const plane = new THREE.PlaneGeometry(1, 1);
    this.halo = new THREE.InstancedMesh(plane, hmat, MAX);
    this.halo.count = 0;
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 2;
    // estrella gigante arcoíris
    const gmat = new THREE.MeshBasicMaterial({ color: '#ff4fa0', fog: false, toneMapped: false });
    this.giant = new THREE.Mesh(this.geo, gmat);
    this.giant.scale.setScalar(6);
    this.giant.visible = false;
    const smat = new THREE.SpriteMaterial({ map: tex, color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.giantGlow = new THREE.Sprite(smat);
    this.giantGlow.scale.setScalar(40);
    this.giantGlow.visible = false;
    // chispas
    this.sp.fill(-1e5);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3));
    const pmat = new THREE.PointsMaterial({ map: tex, size: 1.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffe066', fog: false, toneMapped: false });
    this.sparks = new THREE.Points(pg, pmat);
    this.sparks.frustumCulled = false;
    ctx.scene.add(this.mesh, this.halo, this.giant, this.giantGlow, this.sparks);
    this.disposables.push(this.geo, mat, tex, hmat, plane, gmat, smat, pg, pmat);
  }

  dispose() {
    this.ctx?.scene.remove(this.mesh, this.halo, this.giant, this.giantGlow, this.sparks);
    for (const d of this.disposables) d.dispose();
    this.mesh?.dispose(); this.halo?.dispose();
    this.disposables = [];
  }

  /** cuántas hay vivas (pruebas) */
  get alive() { return this.stars.length; }
  /** posiciones vivas (pruebas) */
  positions() { return this.stars.map((s) => ({ x: s.x, y: s.y, z: s.z })); }

  update(dt: number, goal: StarGoal | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.t += dt;
    this.regenCool -= dt;
    const p = ctx.player.position;
    const flying = ctx.player.mode !== 'walk';
    const mk = `${goal?.key ?? '-'}|${goal?.kind}`;
    if (mk !== this.key) { this.key = mk; this.generate(goal); }
    else if ((this.acc += dt) > 1) {
      this.acc = 0;
      const fm = flying ? 'f' : 'w';
      if (fm !== this.modeKey && goal && goal.x === undefined && goal.kind !== 'up') { this.modeKey = fm; this.generate(goal); }
      else if (this.regenCool <= 0 && goal && goal.x === undefined && this.stars.length && !this.anyAhead(p)) this.generate(goal);
      else if (this.regenCool <= 0 && goal) {
        // se le acabaron o se alejó del camino: camino nuevo desde donde está
        let near = Infinity;
        for (const s of this.stars) near = Math.min(near, Math.hypot(s.x - p.x, s.z - p.z));
        const far = goal.kind === 'walk' ? 45 : 220;
        const remain = goal.x !== undefined ? Math.hypot(goal.x - p.x, goal.z! - p.z) : Infinity;
        if ((this.stars.length === 0 && remain > (goal.kind === 'walk' ? 25 : 120)) || (this.stars.length && near > far)) this.generate(goal);
      }
    }
    // juntar
    const r = flying ? 8 : 2.2;
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      const dx = s.x - p.x, dz = s.z - p.z;
      const ok = flying ? Math.hypot(dx, s.y - p.y, dz) < r : Math.hypot(dx, dz) < r && Math.abs(s.y - (p.y + 1)) < 3;
      if (ok) {
        this.stars.splice(i, 1);
        this.burst(s.x, s.y, s.z, 16);
        this.streak = this.t - this.lastGrab < 6 ? this.streak + 1 : 0;
        this.lastGrab = this.t;
        this.count++;
        this.onCollect(this.count, this.streak);
      }
    }
    // estrella gigante
    if (this.giantOn) {
      const g = this.giant.position;
      if (Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z) < (flying ? 18 : 10)) {
        this.giantOn = false;
        this.giant.visible = this.giantGlow.visible = false;
        this.burst(g.x, g.y, g.z, MAXP);
        this.count += 10;
        this.onGiant();
      } else {
        this.giant.rotation.y = this.t * 1.6;
        const d = Math.hypot(g.x - p.x, g.z - p.z);
        const k = 6 * Math.max(1, Math.min(4, d / 150)) * (1 + 0.1 * Math.sin(this.t * 5));
        this.giant.scale.setScalar(k);
        this.giantGlow.scale.setScalar(k * 9);
        (this.giant.material as THREE.MeshBasicMaterial).color.setHSL((this.t * 0.25) % 1, 1, 0.6);
        this.giantGlow.material.color.setHSL((this.t * 0.25 + 0.5) % 1, 1, 0.75);
      }
    }
    this.draw(p);
    this.updateSparks(dt);
  }

  private draw(p: THREE.Vector3) {
    const cam = this.ctx!.camera;
    const n = Math.min(this.stars.length, MAX);
    for (let i = 0; i < n; i++) {
      const s = this.stars[i];
      const d = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
      // más grandes de lejos (se ven), pulsan y giran
      const k = Math.max(1, Math.min(5, d / 80)) * (1 + 0.13 * Math.sin(this.t * 4 + s.ph));
      const bob = Math.sin(this.t * 2 + s.ph) * 0.25;
      this.e.set(0, this.t * 2.2 + s.ph, 0);
      this.q.setFromEuler(this.e);
      this.v.set(s.x, s.y + bob, s.z);
      this.s3.setScalar(k);
      this.m4.compose(this.v, this.q, this.s3);
      this.mesh.setMatrixAt(i, this.m4);
      this.s3.setScalar(k * (2.2 + 3.3 * Math.min(1, d / 150)));
      this.m4.compose(this.v, cam.quaternion, this.s3);
      this.halo.setMatrixAt(i, this.m4);
    }
    this.mesh.count = this.halo.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.halo.instanceMatrix.needsUpdate = true;
  }

  private anyAhead(p: THREE.Vector3) {
    const h = this.ctx!.player.heading, fx = Math.sin(h), fz = -Math.cos(h);
    return this.stars.some((s) => (s.x - p.x) * fx + (s.z - p.z) * fz > 0);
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
    const w = ctx.world;
    const p = ctx.player.position;
    this.stars = [];
    this.regenCool = 4;
    this.modeKey = ctx.player.mode !== 'walk' ? 'f' : 'w';
    const gnd = (x: number, z: number) => { try { return w.groundHeight(x, z); } catch { return 0; } };
    const surf = (x: number, z: number) => { try { return w.surfaceHeight(x, z); } catch { return gnd(x, z); } };
    // a pie: nunca dentro de una casa (bloqueado o con techo encima)
    const blocked = (x: number, z: number) => { try { return w.isBlocked(x, z) || surf(x, z) - gnd(x, z) > 1.5; } catch { return false; } };
    const ph0 = Math.random() * Math.PI * 2;
    // gigante
    this.giantOn = !!(goal?.giant && goal.x !== undefined);
    this.giant.visible = this.giantGlow.visible = this.giantOn;
    if (this.giantOn) {
      const gy = Math.max(surf(goal!.x!, goal!.z!) + 15, gnd(goal!.x!, goal!.z!) + 26);
      this.giant.position.set(goal!.x!, gy, goal!.z!);
      this.giantGlow.position.copy(this.giant.position);
    }
    if (!goal) return;
    const h = ctx.player.heading;
    if (goal.x === undefined || goal.kind === 'up') {
      // sin lugar: camino corto hacia adelante (a pie) o escalera que sube (volando)
      const fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
      const up = goal.kind === 'up' || ctx.player.mode !== 'walk';
      const n = up ? 12 : 9;
      for (let i = 1; i <= n; i++) {
        const s = up ? 30 + i * 32 : 6 + i * 10;
        // a pie, en zigzag a los costados: justo adelante las taparía la nena
        const lat = up ? Math.sin(ph0 + i * 0.6) * 14 : (i % 2 ? 1 : -1) * (2.2 + Math.random());
        const x = p.x + fx * s + rx * lat, z = p.z + fz * s + rz * lat;
        if (!up && blocked(x, z)) continue;
        const y = up ? Math.max(p.y + 6 + i * 9, surf(x, z) + 30) : gnd(x, z) + 1.2;
        this.stars.push({ x, y, z, ph: Math.random() * 6 });
      }
      return;
    }
    const alt = p.y;
    const dx = goal.x - p.x, dz = goal.z! - p.z;
    const L = Math.hypot(dx, dz);
    const ux = dx / (L || 1), uz = dz / (L || 1), rx = -uz, rz = ux;
    if (goal.kind === 'walk') {
      const A = Math.min(3, L * 0.08);
      for (let s = 8; s < L - 3 && this.stars.length < MAX; s += 12) {
        const lat = A * Math.sin(ph0 + s / 18);
        const x = p.x + ux * s + rx * lat, z = p.z + uz * s + rz * lat;
        if (blocked(x, z)) continue;
        this.stars.push({ x, y: gnd(x, z) + 1.2, z, ph: Math.random() * 6 });
      }
    } else {
      if (L < 60) return;
      const sp = L > 2400 ? L / 38 : 70;
      const A = Math.min(30, L * 0.08);
      for (let s = 45; s < L - 25 && this.stars.length < MAX; s += sp) {
        // curvas suaves que vuelven al eje cerca del objetivo
        const lat = A * Math.sin(ph0 + s / 230) * Math.min(1, (L - s) / 200);
        const x = p.x + ux * s + rx * lat, z = p.z + uz * s + rz * lat;
        // altura cómoda: cerca de donde vuela ella (un poco más abajo, así se ven delante), nunca dentro de un edificio
        const g0 = gnd(x, z);
        const y = Math.max(surf(x, z) + 12, Math.min(g0 + 55, Math.max(g0 + 30, alt - 6)) + 5 * Math.sin(ph0 * 2 + s / 300));
        this.stars.push({ x, y, z, ph: Math.random() * 6 });
      }
    }
  }
}
