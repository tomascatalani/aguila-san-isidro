// Águila: Stork.glb de three.js (MIT, animado por morph targets) recoloreado y reproporcionado
// como un águila calva (cuerpo marrón oscuro, cabeza y cola blancas, pico y garras amarillos).
// Si el modelo no carga, se usa un águila procedural low-poly.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface EagleModel {
  /** Raíz: mira hacia -Z, centro del cuerpo en el origen */
  root: THREE.Object3D;
  /** flap 0..1 = cuánto aletea (0 = planeo con alas extendidas). rate = velocidad del aleteo */
  update(dt: number, flap: number, rate: number, tuck: number): void;
}

const WINGSPAN_M = 2.8;

const C_BROWN = new THREE.Color('#3b2414');
const C_BROWN_DARK = new THREE.Color('#24160c');
const C_WHITE = new THREE.Color('#f4f1ea');
const C_TAIL = new THREE.Color('#d9d4c8');
const C_YELLOW = new THREE.Color('#f2b41b');
const C_EYE = new THREE.Color('#2a1a08');

export async function loadEagle(castShadow: boolean): Promise<EagleModel> {
  try {
    return await loadStorkEagle(castShadow);
  } catch (e) {
    console.warn('[player] no se pudo cargar Stork.glb, uso águila procedural', e);
    return proceduralEagle(castShadow);
  }
}

async function loadStorkEagle(castShadow: boolean): Promise<EagleModel> {
  const url = `${import.meta.env.BASE_URL}models/Stork.glb`;
  const gltf = await new GLTFLoader().loadAsync(url);
  let mesh: THREE.Mesh | null = null;
  gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !mesh) mesh = o as THREE.Mesh; });
  if (!mesh) throw new Error('Stork.glb sin malla');
  const m = mesh as THREE.Mesh;
  const geo = m.geometry as THREE.BufferGeometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const n = pos.count;
  const morphs = (geo.morphAttributes.position ?? []) as THREE.BufferAttribute[];

  // Vértices ancla (sus deltas de animación los heredan las piezas nuevas para moverse con el cuerpo)
  const nearest = (tx: number, ty: number, tz: number, ok: (i: number) => boolean) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      if (!ok(i)) continue;
      const d = (pos.getX(i) - tx) ** 2 + (pos.getY(i) - ty) ** 2 + (pos.getZ(i) - tz) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  const isRedAt = (i: number) => col.getX(i) > 0.5 && col.getY(i) < 0.3;
  const headAnchor = nearest(0, 10, 14, (i) => !isRedAt(i));
  const tailAnchor = nearest(0, 2, -20, (i) => !isRedAt(i));
  const copyDeltas = (i: number, from: number) => { for (const mt of morphs) mt.setXYZ(i, mt.getX(from), mt.getY(from), mt.getZ(from)); };

  // Cigüeña -> águila: el cuello/cabeza/pico originales se colapsan dentro de una cabeza nueva,
  // la cola de palito y las patas largas se colapsan bajo una cola en abanico nueva.
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const isRed = isRedAt(i);
    const isBlack = col.getX(i) < 0.05;
    let c: THREE.Color = C_BROWN;
    let nx = x, ny = y, nz = z;
    if (z > 14 && Math.abs(x) < 12) {
      c = C_WHITE;
      nx = x * 0.5; ny = 10 + (y - 10) * 0.35; nz = 14 + (z - 14) * 0.15;
      copyDeltas(i, headAnchor);
    } else if (isRed) {
      c = C_YELLOW;
      nx = x * 0.6; ny = Math.max(y, -3); nz = -19 + Math.max(-4, (z + 19) * 0.08);
      copyDeltas(i, tailAnchor);
    } else if (!isBlack && z < -20 && Math.abs(x) < 14) {
      c = C_TAIL;
      nx = x * 0.35; ny = Math.min(y, 4); nz = Math.max(z, -24);
      copyDeltas(i, tailAnchor);
    } else if (isBlack) {
      c = Math.abs(x) > 40 ? C_BROWN_DARK : C_BROWN;
    } else {
      c = Math.abs(x) > 55 ? C_BROWN_DARK : C_BROWN;
    }
    pos.setXYZ(i, nx, ny, nz);
    const v = 0.9 + 0.2 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
    col.setXYZ(i, c.r * v, c.g * v, c.b * v);
  }

  // Piezas nuevas (unidades del modelo: envergadura ~197, cuerpo z -24..16)
  const parts: { g: THREE.BufferGeometry; c: THREE.Color; a: number }[] = [];
  const head = new THREE.SphereGeometry(7.2, 10, 8);
  head.scale(1, 0.95, 1.35); head.translate(0, 11, 23);
  parts.push({ g: head, c: C_WHITE, a: headAnchor });
  const brow = new THREE.SphereGeometry(4, 8, 6); brow.scale(1.6, 0.6, 1.2); brow.translate(0, 15, 27);
  parts.push({ g: brow, c: C_WHITE, a: headAnchor });
  const beak = new THREE.ConeGeometry(3.2, 11, 7); beak.rotateX(Math.PI / 2); beak.translate(0, 10, 36);
  parts.push({ g: beak, c: C_YELLOW, a: headAnchor });
  const hook = new THREE.ConeGeometry(1.6, 4.5, 6); hook.rotateX(Math.PI * 0.85); hook.translate(0, 8.6, 40.6);
  parts.push({ g: hook, c: C_YELLOW, a: headAnchor });
  for (const sx of [-1, 1]) {
    const eye = new THREE.SphereGeometry(1.3, 6, 5); eye.translate(sx * 5.4, 13, 29);
    parts.push({ g: eye, c: C_EYE, a: headAnchor });
  }
  // cola en cuña, fina y con puntas de plumas (antes era una placa redondeada que se leía como una nube blanca)
  const fan = new THREE.Shape();
  fan.moveTo(-4.5, -17); fan.lineTo(4.5, -17); fan.lineTo(10.5, -36);
  const tips = 5;
  for (let k = 0; k <= tips * 2; k++) {
    const u = k / (tips * 2), x = 10.5 - 21 * u;
    fan.lineTo(x, k % 2 === 0 ? -36 - 2.5 * Math.sin(Math.PI * u) : -33.5 - 2 * Math.sin(Math.PI * u));
  }
  fan.lineTo(-4.5, -17);
  const tail = new THREE.ExtrudeGeometry(fan, { depth: 0.9, bevelEnabled: false });
  tail.rotateX(Math.PI / 2); tail.translate(0, 3.2, 0);
  parts.push({ g: tail, c: C_TAIL, a: tailAnchor });
  for (const sx of [-1, 1]) {
    const foot = new THREE.BoxGeometry(2.6, 2.2, 6); foot.translate(sx * 3.2, -2, -20);
    parts.push({ g: foot, c: C_YELLOW, a: tailAnchor });
  }
  appendParts(geo, parts);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  m.castShadow = castShadow;
  m.frustumCulled = false;

  const box = new THREE.Box3().setFromBufferAttribute(geo.getAttribute('position') as THREE.BufferAttribute);
  const span = box.max.x - box.min.x;
  const s = WINGSPAN_M / span;
  const inner = new THREE.Group();
  gltf.scene.position.set(0, 0, 0);
  inner.add(gltf.scene);
  inner.scale.setScalar(s);
  inner.rotation.y = Math.PI; // la cigüeña mira a +Z; nosotros a -Z
  inner.position.y = -((box.max.y + box.min.y) / 2) * s;
  const root = new THREE.Group();
  root.name = 'eagle';
  const tuckGroup = new THREE.Group();
  tuckGroup.add(inner);
  root.add(tuckGroup);

  const mixer = new THREE.AnimationMixer(gltf.scene);
  const clip = gltf.animations[0];
  const action = mixer.clipAction(clip);
  action.play();
  let weight = 1;

  return {
    root,
    update(dt, flap, rate, tuck) {
      weight += (flap - weight) * Math.min(1, dt * 4);
      action.setEffectiveWeight(weight);
      action.setEffectiveTimeScale(rate);
      mixer.update(dt);
      // alas plegadas en picada
      tuckGroup.scale.x = 1 - 0.25 * tuck;
      tuckGroup.scale.z = 1 + 0.08 * tuck;
    },
  };
}

function proceduralEagle(castShadow: boolean): EagleModel {
  const root = new THREE.Group();
  const brown = new THREE.MeshStandardMaterial({ color: C_BROWN, roughness: 0.9, flatShading: true });
  const white = new THREE.MeshStandardMaterial({ color: C_WHITE, roughness: 0.9, flatShading: true });
  const yellow = new THREE.MeshStandardMaterial({ color: C_YELLOW, roughness: 0.6, flatShading: true });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.8, 7), brown);
  body.rotation.x = -Math.PI / 2;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), white);
  head.position.set(0, 0.04, -0.45);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 5), yellow);
  beak.rotation.x = -Math.PI / 2 - 0.4;
  beak.position.set(0, 0.0, -0.57);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 5), white);
  tail.rotation.x = -Math.PI / 2;
  tail.scale.set(1, 1, 0.25);
  tail.position.set(0, 0, 0.5);
  root.add(body, head, beak, tail);
  const wings: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.1, 0.04, -0.05);
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.2); shape.lineTo(1.05, -0.05); shape.lineTo(1.1, 0.12); shape.lineTo(0, 0.25);
    const w = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: C_BROWN_DARK, side: THREE.DoubleSide, flatShading: true }));
    w.rotation.x = Math.PI / 2;
    w.scale.x = side;
    pivot.add(w);
    root.add(pivot);
    wings.push(pivot);
  }
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = castShadow; });
  let phase = 0;
  return {
    root,
    update(dt, flap, rate, tuck) {
      phase += dt * rate * 5;
      const a = Math.sin(phase) * 0.7 * flap;
      wings[0].rotation.z = -a; wings[1].rotation.z = a;
      root.scale.x = 1 - 0.35 * tuck;
    },
  };
}

/** Agrega geometrías (posición + índice) a una malla indexada con colores y morph targets relativos.
 *  Cada pieza copia los deltas de animación de su vértice ancla, así se mueve pegada al cuerpo. */
function appendParts(geo: THREE.BufferGeometry, parts: { g: THREE.BufferGeometry; c: THREE.Color; a: number }[]) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const morphs = (geo.morphAttributes.position ?? []) as THREE.BufferAttribute[];
  const base = pos.count;
  const idx = geo.index;
  let total = base, totalIdx = idx ? idx.count : base;
  const prepared = parts.map((p) => {
    const g = p.g;
    const pp = g.getAttribute('position');
    const ii = g.index ? Array.from(g.index.array) : Array.from({ length: pp.count }, (_, k) => k);
    total += pp.count; totalIdx += ii.length;
    return { pp, ii, c: p.c, a: p.a };
  });
  const P = new Float32Array(total * 3); P.set(pos.array as Float32Array);
  const C = new Float32Array(total * 3); C.set(col.array as Float32Array);
  const U = new Float32Array(total * 2); if (uv) U.set(uv.array as Float32Array);
  const M = morphs.map((m) => { const a = new Float32Array(total * 3); a.set(m.array as Float32Array); return a; });
  const I = new Uint32Array(totalIdx);
  if (idx) I.set(idx.array as ArrayLike<number>); else for (let k = 0; k < base; k++) I[k] = k;
  let v = base, w = idx ? idx.count : base;
  for (const p of prepared) {
    for (let k = 0; k < p.pp.count; k++) {
      P[(v + k) * 3] = p.pp.getX(k); P[(v + k) * 3 + 1] = p.pp.getY(k); P[(v + k) * 3 + 2] = p.pp.getZ(k);
      C[(v + k) * 3] = p.c.r; C[(v + k) * 3 + 1] = p.c.g; C[(v + k) * 3 + 2] = p.c.b;
      morphs.forEach((m, t) => { M[t][(v + k) * 3] = m.getX(p.a); M[t][(v + k) * 3 + 1] = m.getY(p.a); M[t][(v + k) * 3 + 2] = m.getZ(p.a); });
    }
    for (const q of p.ii) I[w++] = q + v;
    v += p.pp.count;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geo.deleteAttribute('normal');
  geo.morphAttributes.position = M.map((a) => new THREE.BufferAttribute(a, 3));
  geo.setIndex(new THREE.BufferAttribute(I, 1));
}
