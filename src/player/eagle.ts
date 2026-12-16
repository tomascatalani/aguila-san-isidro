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

const WINGSPAN_M = 2.5;

const C_BROWN = new THREE.Color('#3b2414');
const C_BROWN_DARK = new THREE.Color('#24160c');
const C_WHITE = new THREE.Color('#f4f1ea');
const C_YELLOW = new THREE.Color('#f2b41b');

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

  // Clasificación por color original (cigüeña: blanco, puntas negras, pico/patas rojos) y posición.
  // La cabeza está en +Z (pico hasta z=92), cola en -Z, patas colgando hacia atrás en y≈-4.
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = col.getX(i), g = col.getY(i);
    const isRed = r > 0.5 && g < 0.3;
    const isBlack = r < 0.05;
    let c: THREE.Color;
    let nz = z, ny = y;
    if (isRed && z > 40) {
      // pico: más corto y curvado hacia abajo (gancho)
      c = C_YELLOW;
      const t = Math.max(0, z - 66);
      nz = 66 + t * 0.38;
      ny = y - t * 0.22;
    } else if (isRed) {
      // patas: recogidas bajo la cola, cortas
      c = C_YELLOW;
      if (z < -10) nz = -10 + (z + 10) * 0.18;
      ny = Math.max(y, -5);
    } else if (isBlack) {
      c = Math.abs(x) > 40 ? C_BROWN_DARK : C_BROWN;
    } else {
      // plumaje blanco de la cigüeña -> cabeza/cuello blancos, cola blanca, resto marrón
      if (z > 30) c = C_WHITE;
      else if (z < -22 && Math.abs(x) < 14) c = C_WHITE;
      else c = Math.abs(x) > 55 ? C_BROWN_DARK : C_BROWN;
    }
    // cuello más corto (águila), cabeza más compacta
    if (nz > 22) nz = 22 + (nz - 22) * 0.62;
    pos.setXYZ(i, x, ny, nz);
    // variación leve para que no sea plano
    const v = 0.9 + 0.2 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
    col.setXYZ(i, c.r * v, c.g * v, c.b * v);
    // los morphs son deltas: comprimir también el delta del cuello/pico en Z
    if (z > 22) for (const mt of morphs) mt.setZ(i, mt.getZ(i) * 0.62);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  m.castShadow = castShadow;
  m.frustumCulled = false;

  const box = new THREE.Box3().setFromBufferAttribute(pos);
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
