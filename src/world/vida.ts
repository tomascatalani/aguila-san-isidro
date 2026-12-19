// Vida en el paisaje (barato, también en 'low'): trenes que van y vienen por las vías del Mitre y del Tren de la Costa,
// globos aerostáticos sobre plazas y el río, y bandadas de pájaros. Todo instanciado, pocas decenas de triángulos.
import * as THREE from 'three';

export interface RailChain { kind: string; len: number; p: number[] }

interface Train {
  pts: Float32Array; cum: Float32Array; len: number; s: number; dir: number; speed: number; v: number;
  cars: number; carLen: number; first: number; color: THREE.Color; wait: number;
}

/** Caja orientada de un vagón (para isBlocked / surfaceHeight). */
export interface CarBox { x: number; z: number; c: number; s: number; hx: number; hz: number; top: number }

function carGeometry(): THREE.BufferGeometry {
  // vagón de 20 m: caja con franja de ventanas oscura, techo gris y frente con parabrisas; color por instancia en el cuerpo
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: [number, number, number]) => {
    const b = pos.length / 3;
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    for (const p of v) { pos.push(p[0], p[1], p[2]); col.push(...c); }
    const f = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]];
    for (const q of f) idx.push(b + q[0], b + q[1], b + q[2], b + q[0], b + q[2], b + q[3]);
  };
  const W = 1.5, L = 10;
  box(-W, W, 0.5, 3.6, -L, L, [1, 1, 1]);                  // cuerpo (color de la instancia)
  box(-W - 0.02, W + 0.02, 1.9, 2.9, -L + 0.6, L - 0.6, [0.13, 0.15, 0.18]); // ventanas
  box(-W + 0.1, W - 0.1, 3.6, 3.95, -L + 0.3, L - 0.3, [0.55, 0.56, 0.58]); // techo
  box(-W + 0.3, W - 0.3, 0.0, 0.5, -L + 2, L - 2, [0.12, 0.12, 0.12]);      // bogies
  box(-W + 0.15, W - 0.15, 1.9, 3.0, L - 0.05, L + 0.03, [0.1, 0.12, 0.15]); // parabrisas / frente
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function balloonGeometry(): THREE.BufferGeometry {
  // globo: torno con gajos alternados (blanco / color de la instancia), canasta abajo
  const prof = [[1.1, 0], [3, 2], [6, 5], [7.9, 9], [8.3, 12], [7.5, 15], [5.4, 17.4], [2.7, 18.7], [0, 19.1]].map(([r, y]) => new THREE.Vector2(r, y + 1.9));
  const lathe = new THREE.LatheGeometry(prof, 12).toNonIndexed();
  const n = lathe.attributes.position.count, col = new Float32Array(n * 3);
  const p = lathe.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < n; i += 3) {
    const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const k = Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * 12) % 2 ? 1 : 0.55;
    for (let j = 0; j < 3; j++) col.set([k, k, k], (i + j) * 3);
  }
  lathe.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const basket = new THREE.BoxGeometry(1.6, 1.1, 1.6).toNonIndexed(); basket.translate(0, 0.55, 0);
  const bc = new Float32Array(basket.attributes.position.count * 3).fill(0.45); for (let i = 0; i < bc.length; i += 3) { bc[i] = 0.55; bc[i + 2] = 0.3; }
  basket.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  basket.deleteAttribute('uv'); lathe.deleteAttribute('uv');
  const g = new THREE.BufferGeometry();
  const merge = (a: THREE.BufferGeometry, b: THREE.BufferGeometry, name: string) => {
    const A = a.attributes[name].array as Float32Array, B = b.attributes[name].array as Float32Array;
    const o = new Float32Array(A.length + B.length); o.set(A); o.set(B, A.length); return new THREE.BufferAttribute(o, 3);
  };
  g.setAttribute('position', merge(lathe, basket, 'position'));
  g.setAttribute('normal', merge(lathe, basket, 'normal'));
  g.setAttribute('color', merge(lathe, basket, 'color'));
  return g;
}

function birdGeometry(): THREE.BufferGeometry {
  // pájaro: dos alas (triángulos) en V; el aleteo es una escala en Y por instancia
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, -0.9, 0.25, -0.1, 0, 0, -0.25, 0, 0, 0.25, 0, 0, -0.25, 0.9, 0.25, -0.1], 3));
  g.computeVertexNormals();
  return g;
}

export class Vida {
  readonly group = new THREE.Group();
  private trains: Train[] = [];
  private trainMesh: THREE.InstancedMesh;
  private balloons: { mesh: THREE.InstancedMesh; spots: { x: number; z: number; y: number; r: number; ph: number; sp: number }[] };
  private birds: THREE.InstancedMesh;
  private flocks: { x: number; z: number; y: number; r: number; ph: number; n: number }[] = [];
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private sc = new THREE.Vector3();
  /** vagones de este cuadro (obstáculos móviles) */
  readonly carBoxes: CarBox[] = [];

  constructor(rails: RailChain[], private ground: (x: number, z: number) => number, spots: { x: number; z: number }[], waterSpots: { x: number; z: number }[], low: boolean) {
    this.group.name = 'vida';
    // trenes: en cada cadena larga uno, alternando sentido (Mitre: gris con franja; Costa: blanco y azul)
    let total = 0;
    rails.forEach((r, i) => {
      const n = r.p.length / 2; if (n < 2) return;
      const pts = new Float32Array(r.p), cum = new Float32Array(n);
      for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + Math.hypot(pts[k * 2] - pts[k * 2 - 2], pts[k * 2 + 1] - pts[k * 2 - 1]);
      const costa = r.kind === 'light_rail', cars = costa ? 2 : 6;
      const speed = costa ? 9 : 14;
      this.trains.push({ pts, cum, len: cum[n - 1], s: cum[n - 1] * (0.25 + 0.5 * ((i * 0.37) % 1)), dir: i % 2 ? -1 : 1, speed, v: speed, cars, carLen: 20.6, first: total, color: new THREE.Color(costa ? '#e9eef3' : '#b9bfc6'), wait: 0 });
      total += cars;
    });
    this.trainMesh = new THREE.InstancedMesh(carGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }), Math.max(1, total));
    this.trainMesh.name = 'trenes'; this.trainMesh.frustumCulled = false; this.trainMesh.count = 0;
    this.trainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (const t of this.trains) for (let k = 0; k < t.cars; k++) this.trainMesh.setColorAt(t.first + k, t.color);
    this.group.add(this.trainMesh);

    // globos aerostáticos
    const bm = new THREE.InstancedMesh(balloonGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), spots.length + waterSpots.length);
    const cols = ['#e8432f', '#f2b630', '#2f8de8', '#3fbf6a', '#c04fd8', '#ff7a2e'];
    const all = [...spots, ...waterSpots];
    all.forEach((p, i) => bm.setColorAt(i, new THREE.Color(cols[i % cols.length])));
    bm.name = 'globos'; bm.frustumCulled = false;
    this.balloons = { mesh: bm, spots: all.map((p, i) => ({ x: p.x, z: p.z, y: ground(p.x, p.z) + 70 + ((i * 17) % 40), r: 40 + ((i * 29) % 50), ph: i * 1.7, sp: 0.01 + ((i * 7) % 5) * 0.002 })) };
    this.group.add(bm);

    // bandadas
    const per = low ? 9 : 14;
    for (const [i, p] of [...spots, ...waterSpots].entries()) this.flocks.push({ x: p.x + 120 * Math.cos(i), z: p.z + 120 * Math.sin(i), y: ground(p.x, p.z) + 28 + (i % 3) * 12, r: 35 + (i % 4) * 15, ph: i * 2.1, n: per });
    this.birds = new THREE.InstancedMesh(birdGeometry(), new THREE.MeshStandardMaterial({ color: '#2b2b2e', roughness: 1, side: THREE.DoubleSide }), this.flocks.length * per);
    this.birds.name = 'pajaros'; this.birds.frustumCulled = false; this.birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.birds);
  }

  private at(t: Train, s: number, out: { x: number; z: number; dx: number; dz: number }) {
    s = Math.max(0, Math.min(t.len, s));
    let lo = 0, hi = t.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.cum[m] <= s) lo = m; else hi = m; }
    const seg = t.cum[hi] - t.cum[lo] || 1, f = (s - t.cum[lo]) / seg;
    const ax = t.pts[lo * 2], az = t.pts[lo * 2 + 1], bx = t.pts[hi * 2], bz = t.pts[hi * 2 + 1];
    out.x = ax + (bx - ax) * f; out.z = az + (bz - az) * f;
    const L = Math.hypot(bx - ax, bz - az) || 1; out.dx = (bx - ax) / L; out.dz = (bz - az) / L;
  }

  /** player: la nena (si está sobre la vía, el tren espera); camH: altura de la cámara. */
  update(dt: number, time: number, cam: THREE.Vector3, player: THREE.Vector3, camH: number) {
    const o = { x: 0, z: 0, dx: 0, dz: 0 };
    let k = 0;
    this.carBoxes.length = 0;
    for (const t of this.trains) {
      // ¿la nena está en la vía, adelante y cerca? frena y espera
      this.at(t, t.s, o);
      const ahead = (player.x - o.x) * o.dx * t.dir + (player.z - o.z) * o.dz * t.dir;
      const lat = Math.abs(-(player.x - o.x) * o.dz + (player.z - o.z) * o.dx);
      const block = ahead > -2 && ahead < 45 && lat < 3.5 && Math.abs(player.y - this.ground(player.x, player.z)) < 3;
      t.v += ((block ? 0 : t.speed) - t.v) * Math.min(1, dt * (block ? 2.5 : 0.4));
      if (t.wait > 0) { t.wait -= dt; t.v = 0; }
      t.s += t.v * dt * t.dir;
      const tail = (t.cars - 1) * t.carLen;
      if (t.dir > 0 && t.s > t.len) { t.s = t.len; t.dir = -1; t.s -= tail; t.wait = 8; }
      if (t.dir < 0 && t.s < 0) { t.s = 0; t.dir = 1; t.s += tail; t.wait = 8; }
      for (let c = 0; c < t.cars; c++) {
        const sc = t.s - t.dir * (c * t.carLen + t.carLen / 2);
        this.at(t, sc, o);
        const y = this.ground(o.x, o.z) + 0.15;
        const near = Math.hypot(o.x - cam.x, o.z - cam.z) < 2500;
        if (!near) continue;
        const yaw = Math.atan2(o.dx * t.dir, o.dz * t.dir);
        this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        this.m4.compose(this.v.set(o.x, y, o.z), this.q, this.sc.set(1, 1, 1));
        this.trainMesh.setMatrixAt(k, this.m4); this.trainMesh.setColorAt(k, t.color); k++;
        this.carBoxes.push({ x: o.x, z: o.z, c: Math.cos(yaw), s: Math.sin(yaw), hx: 1.55, hz: 10.1, top: y + 3.95 });
      }
    }
    this.trainMesh.count = k; this.trainMesh.instanceMatrix.needsUpdate = true; if (this.trainMesh.instanceColor) this.trainMesh.instanceColor.needsUpdate = true;

    // globos: deriva lenta en círculo con un leve sube y baja
    const bm = this.balloons.mesh;
    this.balloons.spots.forEach((b, i) => {
      const a = b.ph + time * b.sp;
      this.m4.makeRotationY(a * 0.3); this.m4.setPosition(b.x + Math.cos(a) * b.r, b.y + Math.sin(time * 0.15 + b.ph) * 4, b.z + Math.sin(a) * b.r);
      bm.setMatrixAt(i, this.m4);
    });
    bm.instanceMatrix.needsUpdate = true;
    bm.visible = camH < 600;

    // bandadas: giran en círculo, cada pájaro con su desfase y aleteo
    let n = 0;
    for (const f of this.flocks) {
      if (Math.hypot(f.x - cam.x, f.z - cam.z) > 1500) continue;
      for (let i = 0; i < f.n; i++) {
        const a = f.ph + time * 0.35 + i * 0.09, rr = f.r + (i % 3) * 3;
        const x = f.x + Math.cos(a) * rr + Math.sin(i * 2.3) * 4, z = f.z + Math.sin(a) * rr + Math.cos(i * 1.7) * 4, y = f.y + Math.sin(time * 0.7 + i) * 2 + (i % 4);
        this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -a);
        const flap = 0.35 + 0.65 * Math.abs(Math.sin(time * 9 + i * 1.3));
        this.m4.compose(this.v.set(x, y, z), this.q, this.sc.set(1.1, flap * 1.1, 1.1));
        this.birds.setMatrixAt(n++, this.m4);
      }
    }
    this.birds.count = n; this.birds.instanceMatrix.needsUpdate = true;
  }

  private trainsOn = true;
  setTrainsVisible(on: boolean) { this.trainsOn = on; this.trainMesh.visible = on; if (!on) this.carBoxes.length = 0; }

  /** Tope de un vagón en (x, z), o -Infinity (sin trenes visibles, nada). */
  carTop(x: number, z: number): number {
    if (!this.trainsOn) return -Infinity;
    let top = -Infinity;
    for (const b of this.carBoxes) {
      const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz > 120) continue;
      const u = dx * b.c - dz * b.s, v = dx * b.s + dz * b.c;
      if (Math.abs(u) <= b.hx && Math.abs(v) <= b.hz && b.top > top) top = b.top;
    }
    return top;
  }
}
