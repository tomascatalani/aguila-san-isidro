// Efecto de transformación: destello, anillo de luz, plumas y chispas.
import * as THREE from 'three';

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const glowTex = () => canvasTex(128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,240,200,0.8)');
  gr.addColorStop(0.6, 'rgba(255,200,120,0.2)');
  gr.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});

const featherTex = () => canvasTex(64, (g, s) => {
  g.translate(s / 2, s / 2); g.rotate(0.7);
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(0, 0, s * 0.13, s * 0.42, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -s * 0.42); g.lineTo(0, s * 0.46); g.stroke();
});

const ringTex = () => canvasTex(128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.7, 'rgba(255,245,210,0.9)');
  gr.addColorStop(1, 'rgba(255,245,210,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});

interface Burst { age: number; pos: THREE.Vector3; }

export class TransformFx {
  private flash: THREE.Sprite;
  private ring: THREE.Mesh;
  private feathers: THREE.Points;
  private sparks: THREE.Points;
  private fVel: Float32Array;
  private sVel: Float32Array;
  private burst: Burst | null = null;
  private readonly NF = 70;
  private readonly NS = 90;

  constructor(scene: THREE.Scene) {
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false;
    this.flash.renderOrder = 10;
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;

    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.NF * 3), 3));
    const fc = new Float32Array(this.NF * 3);
    const palette = [new THREE.Color('#3b2414'), new THREE.Color('#6b4426'), new THREE.Color('#f4f1ea'), new THREE.Color('#ff8fc0')];
    for (let i = 0; i < this.NF; i++) { const c = palette[i % palette.length]; fc.set([c.r, c.g, c.b], i * 3); }
    fg.setAttribute('color', new THREE.BufferAttribute(fc, 3));
    this.feathers = new THREE.Points(fg, new THREE.PointsMaterial({ size: 0.25, map: featherTex(), vertexColors: true, transparent: true, alphaTest: 0.2, depthWrite: false }));
    this.feathers.frustumCulled = false;
    this.feathers.visible = false;

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.NS * 3), 3));
    this.sparks = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.25, map: glowTex(), color: '#ffe9a8', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;

    this.fVel = new Float32Array(this.NF * 3);
    this.sVel = new Float32Array(this.NS * 3);
    scene.add(this.flash, this.ring, this.feathers, this.sparks);
  }

  trigger(pos: THREE.Vector3) {
    this.burst = { age: 0, pos: pos.clone() };
    const init = (pts: THREE.Points, vel: Float32Array, n: number, spd: number, up: number) => {
      const p = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        const r = 0.2 + Math.random() * 0.4;
        const dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph), dz = Math.sin(ph) * Math.sin(th);
        p.setXYZ(i, pos.x + dx * r, pos.y + dy * r, pos.z + dz * r);
        const v = spd * (0.4 + Math.random() * 0.8);
        vel.set([dx * v, dy * v * 0.6 + up, dz * v], i * 3);
      }
      p.needsUpdate = true;
      pts.visible = true;
    };
    init(this.feathers, this.fVel, this.NF, 4.5, 2);
    init(this.sparks, this.sVel, this.NS, 7, 1);
    this.flash.visible = true;
    this.ring.visible = true;
    this.flash.position.copy(pos);
    this.ring.position.copy(pos);
  }

  /** follow: posición actual del jugador (el destello lo sigue) */
  update(dt: number, follow: THREE.Vector3) {
    const b = this.burst;
    if (!b) return;
    b.age += dt;
    const a = b.age;
    // destello: crece rápido, se apaga en ~0.9 s
    const fl = a < 0.35 ? a / 0.35 : Math.max(0, 1 - (a - 0.35) / 0.6);
    this.flash.position.lerp(follow, Math.min(1, dt * 10));
    this.flash.scale.setScalar(1 + 5 * Math.min(1, a / 0.4));
    (this.flash.material as THREE.SpriteMaterial).opacity = fl;
    this.ring.scale.setScalar(0.5 + a * 9);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - a / 0.7);
    const step = (pts: THREE.Points, vel: Float32Array, n: number, drag: number, grav: number, flutter: number) => {
      const p = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      const f = Math.exp(-drag * dt);
      for (let i = 0; i < n; i++) {
        vel[i * 3] *= f; vel[i * 3 + 1] = vel[i * 3 + 1] * f - grav * dt; vel[i * 3 + 2] *= f;
        const w = Math.sin(a * 6 + i) * flutter;
        p.setXYZ(i, p.getX(i) + (vel[i * 3] + w) * dt, p.getY(i) + vel[i * 3 + 1] * dt, p.getZ(i) + (vel[i * 3 + 2] + w * 0.5) * dt);
      }
      p.needsUpdate = true;
    };
    step(this.feathers, this.fVel, this.NF, 2.2, 1.2, 0.8);
    step(this.sparks, this.sVel, this.NS, 3, 0.5, 0);
    (this.feathers.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - Math.max(0, a - 1.4) / 0.8);
    (this.sparks.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - a / 1.1);
    if (a > 2.3) {
      this.burst = null;
      this.flash.visible = this.ring.visible = this.feathers.visible = this.sparks.visible = false;
    }
  }
}

/** Estela de chispas mágicas (descenso en "paracaídas mágico"). Aditiva: el color se apaga a negro = invisible. */
export class SparkTrail {
  private pts: THREE.Points;
  private life: Float32Array;
  private vel: Float32Array;
  private next = 0;
  private readonly N = 160;
  private acc = 0;
  private alive = 0;
  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.N * 3), 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.45, map: glowTex(), vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.pts.frustumCulled = false;
    this.pts.visible = false;
    this.life = new Float32Array(this.N);
    this.vel = new Float32Array(this.N * 3);
    scene.add(this.pts);
  }
  /** rate = chispas por segundo (0 = no emitir) */
  update(dt: number, at: THREE.Vector3, rate: number) {
    const p = this.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
    const c = this.pts.geometry.getAttribute('color') as THREE.BufferAttribute;
    this.acc += rate * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.next; this.next = (this.next + 1) % this.N;
      const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 1.2;
      p.setXYZ(i, at.x + Math.cos(a) * r, at.y + (Math.random() - 0.5) * 0.6, at.z + Math.sin(a) * r);
      this.vel.set([Math.cos(a) * 0.6, 0.4 + Math.random() * 0.6, Math.sin(a) * 0.6], i * 3);
      this.life[i] = 1;
    }
    this.alive = 0;
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { c.setXYZ(i, 0, 0, 0); continue; }
      this.alive++;
      this.life[i] -= dt / 1.2;
      const l = Math.max(0, this.life[i]);
      p.setXYZ(i, p.getX(i) + this.vel[i * 3] * dt, p.getY(i) + this.vel[i * 3 + 1] * dt, p.getZ(i) + this.vel[i * 3 + 2] * dt);
      // dorado -> rosado, apagándose
      c.setXYZ(i, l * 1.0, l * (0.75 + 0.15 * l), l * (0.45 + 0.4 * (1 - l)));
    }
    p.needsUpdate = true; c.needsUpdate = true;
    this.pts.visible = this.alive > 0;
  }
}

/** Cortina mágica brillante en el borde del mapa: aviso visual amable. */
export class EdgeCurtain {
  private mesh: THREE.Mesh;
  private t = 0;
  constructor(scene: THREE.Scene) {
    const tex = canvasTex(64, (g, s) => {
      const gr = g.createLinearGradient(0, 0, 0, s);
      gr.addColorStop(0, 'rgba(255,180,230,0)');
      gr.addColorStop(0.5, 'rgba(255,230,160,0.55)');
      gr.addColorStop(1, 'rgba(180,220,255,0.9)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(Math.random() * s, Math.random() * s, 1.5, 1.5); }
    });
    tex.wrapS = THREE.RepeatWrapping;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  /** edge: punto del borde más cercano y normal hacia adentro; dist = distancia al borde */
  update(dt: number, px: number, py: number, pz: number, ex: number, ez: number, nx: number, nz: number, dist: number, groundY: number) {
    this.t += dt;
    const o = Math.max(0, 1 - dist / 25);
    this.mesh.visible = o > 0.01;
    if (!this.mesh.visible) return;
    const h = Math.max(12, py - groundY + 15);
    this.mesh.scale.set(60, h, 1);
    this.mesh.position.set(ex, groundY + h / 2 - 1, ez);
    // tangente al borde, la cara mirando hacia adentro
    this.mesh.rotation.set(0, Math.atan2(nx, nz), 0);
    void px; void pz;
    const m = this.mesh.material as THREE.MeshBasicMaterial;
    m.opacity = o * (0.75 + 0.25 * Math.sin(this.t * 3));
    (m.map as THREE.Texture).offset.x = this.t * 0.05;
    (m.map as THREE.Texture).repeat.x = 4;
  }
}

/** Halo mágico suave (se pega al águila mientras baja en "paracaídas") */
export function glowSprite(color = '#ffe6a0'): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  s.scale.setScalar(4);
  s.visible = false;
  return s;
}
