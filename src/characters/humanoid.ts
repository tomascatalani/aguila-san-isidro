// Humanoide rigueado: modelo Xbot (three.js examples, MIT) recoloreado por zonas (remera/pantalón/piel/zapatillas)
// + cabeza propia (elipsoide con la foto proyectada al frente) + pelo simple, pegada al hueso Head.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HumanoidAnim, HumanoidRig } from '../core/types';
import { FACE, loadFace, nameBadge } from './face';
import type { HairStyle, Look } from './styles';

const MODEL_URL = `${import.meta.env.BASE_URL}models/characters/xbot.glb`;
const MODEL_HEIGHT = 1.806; // altura del Xbot en T-pose (m)

/** Rig con extras que usan los NPC (no forman parte del contrato). */
export interface HumanoidRigEx extends HumanoidRig {
  /** 0..1: mirar hacia arriba (cuando pasa el águila) */
  lookUp: number;
  /** altura de la coronilla en metros (para globitos/etiquetas) */
  readonly topY: number;
  readonly look: Look;
  readonly hasPhoto: boolean;
  /** factor de actualización de la animación: los NPC lejanos se actualizan menos seguido */
  setShadows(on: boolean): void;
}

// ---------------------------------------------------------------- base compartida
// Zonas por vértice (según el hueso dominante y la altura en pose de bind)
const R_SKIN = 0, R_TORSO = 1, R_UPPERARM_IN = 2, R_UPPERARM_OUT = 3, R_FOREARM = 4, R_PANTS = 5, R_LOWERLEG = 6, R_SHOES = 7, R_HIDDEN = 8;
const N_REGIONS = 9;

interface Base { gltf: GLTF; clips: Map<string, THREE.AnimationClip>; shell: THREE.BufferGeometry | null }
let basePromise: Promise<Base> | null = null;

function boneKey(name: string): string {
  return name.replace(/^mixamorig:?/, '');
}

function regionFor(bone: string, x: number, y: number): number {
  if (/Hand|Thumb|Index|Middle|Ring|Pinky/.test(bone)) return R_SKIN;
  if (/Head|Eye/.test(bone)) return R_HIDDEN; // la cabeza original se reemplaza por la nuestra
  if (/Neck/.test(bone)) return R_SKIN;
  if (/ForeArm/.test(bone)) return R_FOREARM;
  if (/Arm$/.test(bone)) return Math.abs(x) > 0.3 ? R_UPPERARM_OUT : R_UPPERARM_IN;
  if (/Shoulder|Spine/.test(bone)) return R_TORSO;
  if (/Hips/.test(bone)) return y > 0.98 ? R_TORSO : R_PANTS;
  if (/UpLeg/.test(bone)) return R_PANTS;
  if (/Leg$/.test(bone)) return y > 0.12 ? R_LOWERLEG : R_SHOES;
  if (/Foot|Toe/.test(bone)) return R_SHOES;
  return R_TORSO;
}

function prepareBase(gltf: GLTF): Base {
  gltf.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const g = m.geometry;
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), pos = g.getAttribute('position');
    const region = new Float32Array(pos.count);
    const bones = m.skeleton.bones.map((b) => boneKey(b.name));
    for (let i = 0; i < pos.count; i++) {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) { bw = w; best = si.getComponent(i, k); }
      }
      region[i] = regionFor(bones[best] ?? '', pos.getX(i), pos.getY(i));
    }
    g.setAttribute('region', new THREE.BufferAttribute(region, 1));
  });
  const clips = new Map<string, THREE.AnimationClip>();
  for (const c of gltf.animations) clips.set(c.name, c);
  return { gltf, clips, shell: buildShell(gltf) };
}

/**
 * "Remera": envolvente suave del torso (el Xbot tiene pecho y panza con bochas). Se arma en espacio de bind
 * tomando, por rebanadas de altura, el contorno de los vértices del torso; se suaviza y se riguea
 * interpolando entre Hips/Spine/Spine1/Spine2 según la altura.
 */
function buildShell(gltf: GLTF): THREE.BufferGeometry | null {
  let skel: THREE.Skeleton | null = null;
  const STEP = 0.025;
  const slices = new Map<number, { x: number; z0: number; z1: number }>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    skel ??= m.skeleton;
    const g = m.geometry;
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), pos = g.getAttribute('position');
    const names = m.skeleton.bones.map((b) => boneKey(b.name));
    for (let i = 0; i < pos.count; i++) {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
      const bn = names[best] ?? '';
      if (!/^(Hips|Spine|Spine1|Spine2)$/.test(bn) && !(/Shoulder/.test(bn) && Math.abs(pos.getX(i)) < 0.16)) continue;
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(x) > 0.24) continue;
      const k = Math.round(y / STEP);
      const sl = slices.get(k) ?? { x: 0, z0: 1, z1: -1 };
      sl.x = Math.max(sl.x, Math.abs(x)); sl.z0 = Math.min(sl.z0, z); sl.z1 = Math.max(sl.z1, z);
      slices.set(k, sl);
    }
  });
  if (!skel || slices.size < 6) return null;
  const sk: THREE.Skeleton = skel;
  const ks = [...slices.keys()].sort((a, b) => a - b);
  const k0 = ks[0] + 1, k1 = ks[ks.length - 1] - 2;
  const raw: { y: number; rx: number; rz: number; cz: number }[] = [];
  for (let k = k0; k <= k1; k++) {
    const sl = slices.get(k);
    if (!sl) continue;
    raw.push({ y: k * STEP, rx: sl.x, rz: (sl.z1 - sl.z0) / 2, cz: (sl.z1 + sl.z0) / 2 });
  }
  // suavizado (envolvente: promedio con sesgo al máximo)
  const prof = raw.map((r, i) => {
    const win = raw.slice(Math.max(0, i - 2), i + 3);
    const avg = (f: (q: typeof r) => number) => win.reduce((a, q) => a + f(q), 0) / win.length;
    const mx = (f: (q: typeof r) => number) => Math.max(...win.map(f));
    return { y: r.y, rx: (avg((q) => q.rx) + mx((q) => q.rx)) / 2 * 1.04 + 0.004, rz: (avg((q) => q.rz) + mx((q) => q.rz)) / 2 * 1.06 + 0.004, cz: avg((q) => q.cz) };
  });
  // menos "reloj de arena": mezclar con el promedio (torso más tubular, sirve para hombres, mujeres y chicos)
  const mrx = prof.reduce((a, q) => a + q.rx, 0) / prof.length, mrz = prof.reduce((a, q) => a + q.rz, 0) / prof.length;
  for (const q of prof) { q.rx = q.rx * 0.45 + mrx * 0.55; q.rz = Math.max(q.rz * 0.5 + mrz * 0.5, q.rz * 0.9); }
  // cerrar arriba (hacia el cuello) con un domo
  const last = prof[prof.length - 1];
  for (const [dy, f] of [[0.025, 0.85], [0.045, 0.6]] as const) prof.push({ y: last.y + dy, rx: last.rx * f, rz: last.rz * f, cz: last.cz });
  // huesos para el rigueo
  sk.bones[0].parent?.updateWorldMatrix(true, true);
  const rig = ['Hips', 'Spine', 'Spine1', 'Spine2'].map((n) => {
    const idx = sk.bones.findIndex((b) => boneKey(b.name) === n);
    const y = idx >= 0 ? sk.bones[idx].getWorldPosition(new THREE.Vector3()).y : 0;
    return { idx, y };
  }).filter((b) => b.idx >= 0).sort((a, b) => a.y - b.y);
  const SEG = 28;
  const P: number[] = [], SI: number[] = [], SW: number[] = [], RG: number[] = [], IDX: number[] = [];
  prof.forEach((r) => {
    // pesos: interpolar entre los dos huesos que encierran la altura
    let a = rig[0], b = rig[0], t = 0;
    for (let i = 0; i < rig.length - 1; i++) if (r.y >= rig[i].y) { a = rig[i]; b = rig[i + 1]; t = THREE.MathUtils.clamp((r.y - a.y) / (b.y - a.y), 0, 1); }
    if (r.y >= rig[rig.length - 1].y) { a = b = rig[rig.length - 1]; t = 0; }
    for (let j = 0; j <= SEG; j++) {
      const th = (j / SEG) * Math.PI * 2 + Math.PI; // costura atrás
      // sección: elipse un poco "cuadrada" al frente (pecho)
      const c = Math.cos(th), s = Math.sin(th);
      P.push(s * r.rx, r.y, r.cz + c * r.rz);
      SI.push(a.idx, b.idx, 0, 0);
      SW.push(1 - t, t, 0, 0);
      RG.push(r.y > 0.94 ? R_TORSO : R_PANTS);
    }
  });
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < SEG; j++) {
    const a = i * (SEG + 1) + j, b = a + SEG + 1;
    IDX.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.setAttribute('region', new THREE.Float32BufferAttribute(RG, 1));
  g.setIndex(IDX);
  g.computeVertexNormals();
  return g;
}

export function loadBase(): Promise<Base> {
  if (!basePromise) basePromise = new GLTFLoader().loadAsync(MODEL_URL).then(prepareBase);
  return basePromise;
}

// ---------------------------------------------------------------- materiales
function bodyMaterial(colors: THREE.Color[], joints: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: joints ? 0.6 : 0.85, metalness: 0 });
  const uColors = { value: colors.map((c) => (joints ? c.clone().multiplyScalar(0.82) : c)) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRegionColors = uColors;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float region;\nvarying float vRegion;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = region;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uRegionColors[${N_REGIONS}];\nvarying float vRegion;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vRegion > 7.5) discard;\ndiffuseColor.rgb *= uRegionColors[int(vRegion + 0.5)];');
  };
  mat.customProgramCacheKey = () => 'humanoid-region';
  mat.userData.regionColors = uColors;
  return mat;
}

// ---------------------------------------------------------------- cabeza
const HEAD_SEG = { w: 40, h: 28 };

/** Esfera unitaria deformada a cabeza (mandíbula más angosta, cara un poco plana) con UV planar frontal. */
function headGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, HEAD_SEG.w, HEAD_SEG.h);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const faceW = new Float32Array(pos.count);
  // mapa de la foto: el óvalo (ancho 344 px) cubre ~±0.86 del ancho de la cabeza; ojos ≈ ecuador
  const kx = (FACE.a / FACE.size) / 0.8; // u por unidad de x
  const ovalTop = 0.9, ovalBottom = -0.92; // ny que cubre el óvalo (frente .. mentón)
  const ky = (2 * FACE.b / FACE.size) / (ovalTop - ovalBottom);
  const ny0 = (ovalTop + ovalBottom) / 2;
  const vCenter = 1 - FACE.cy / FACE.size;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    uv.setXY(i, 0.5 + x * kx, vCenter + (y - ny0) * ky);
    faceW[i] = THREE.MathUtils.smoothstep(z, 0.05, 0.4);
    // deformar: mandíbula angosta, mentón un poco adelante, cara apenas plana, nuca redonda
    let nx = x, ny = y, nz = z;
    if (y < 0) {
      const t = -y;
      nx *= 1 - 0.22 * t * t;
      nz *= 1 - 0.12 * t * t;
      if (z > 0) nz += 0.06 * t;
    }
    if (z > 0) nz *= 0.93;
    pos.setXYZ(i, nx, ny, nz);
  }
  g.setAttribute('faceW', new THREE.BufferAttribute(faceW, 1));
  g.computeVertexNormals();
  return g;
}
let headGeoShared: THREE.BufferGeometry | null = null;

function headMaterial(skin: THREE.Color, tex: THREE.Texture): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: skin, map: tex, roughness: 0.92 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float faceW;\nvarying float vFaceW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceW = faceW;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFaceW;')
      .replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec4 faceTexel = texture2D( map, vMapUv );
  diffuseColor.rgb = mix( diffuseColor.rgb, faceTexel.rgb, faceTexel.a * vFaceW );
#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_MAP
  totalEmissiveRadiance += faceTexel.rgb * faceTexel.a * vFaceW * 0.22;
#endif`);
  };
  mat.customProgramCacheKey = () => 'humanoid-head';
  return mat;
}

/** Recorta una esfera dejando solo los triángulos que cumplen keep(centro). */
function sphereCut(r: number, keep: (c: THREE.Vector3) => boolean, wSeg = 56, hSeg = 36): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, wSeg, hSeg).toNonIndexed();
  const p = g.getAttribute('position');
  const out: number[] = [];
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.x += p.getX(i + k) / 3, c.y += p.getY(i + k) / 3, c.z += p.getZ(i + k) / 3;
    if (!keep(c.clone().divideScalar(r))) continue;
    for (let k = 0; k < 3; k++) out.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  }
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  ng.computeVertexNormals();
  return ng;
}

type HairPart = { geo: THREE.BufferGeometry; tie?: boolean };
const hairCache = new Map<HairStyle, HairPart[]>();

function ellipsoid(sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 18, 12);
  g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

/** Geometrías de pelo en coordenadas de cabeza unitaria (cara hacia +Z). */
function hairGeometries(style: HairStyle): HairPart[] {
  const hit = hairCache.get(style);
  if (hit) return hit;
  // línea del pelo: alta en la frente, baja en la nuca
  const line = (front: number, back: number) => (c: THREE.Vector3) => {
    const t = THREE.MathUtils.smoothstep(c.z, -0.45, 0.35); // 0 = nuca, 1 = frente
    // patillas: a los costados baja un poco
    const side = Math.abs(c.x) > 0.75 && c.z < 0.35 ? -0.18 : 0;
    return c.y > THREE.MathUtils.lerp(back, front, t) + side;
  };
  const gs: HairPart[] = [];
  const push = (geo: THREE.BufferGeometry, tie = false) => gs.push({ geo, tie });
  switch (style) {
    case 'bald':
      push(sphereCut(1.04, (c) => c.y < 0.15 && c.y > -0.45 && c.z < -0.1));
      break;
    case 'short':
      push(sphereCut(1.07, line(0.6, -0.5)));
      break;
    case 'curly': {
      push(sphereCut(1.06, line(0.6, -0.45)));
      for (let i = 0; i < 26; i++) {
        const th = (i / 26) * Math.PI * 2 * 3.1, ph = 0.25 + (i % 7) * 0.17;
        const v = new THREE.Vector3(Math.sin(ph * 2.2) * Math.cos(th), Math.cos(ph * 2.2), Math.sin(ph * 2.2) * Math.sin(th));
        if (v.z > 0.45 && v.y < 0.75) continue;
        push(ellipsoid(0.26, 0.26, 0.26, v.x * 1.03, v.y * 1.03, v.z * 1.03));
      }
      break;
    }
    case 'long':
      push(sphereCut(1.07, line(0.6, -0.2)));
      push(ellipsoid(0.98, 1.25, 0.5, 0, -0.75, -0.55)); // melena atrás
      push(ellipsoid(0.3, 0.95, 0.42, -0.86, -0.45, -0.1)); // mechones a los costados
      push(ellipsoid(0.3, 0.95, 0.42, 0.86, -0.45, -0.1));
      break;
    case 'ponytail':
      push(sphereCut(1.07, line(0.6, -0.45)));
      push(ellipsoid(0.3, 0.75, 0.3, 0, -0.15, -1.25, -0.5)); // colita
      push(ellipsoid(0.2, 0.16, 0.2, 0, 0.32, -1.02), true); // gomita
      break;
    case 'pigtails':
      push(sphereCut(1.07, line(0.6, -0.45)));
      for (const s of [-1, 1]) {
        push(ellipsoid(0.3, 0.62, 0.3, s * 1.15, -0.35, -0.2));
        push(ellipsoid(0.17, 0.14, 0.17, s * 1.02, 0.12, -0.2), true);
      }
      break;
    case 'bun':
      push(sphereCut(1.07, line(0.6, -0.4)));
      push(ellipsoid(0.42, 0.38, 0.42, 0, 0.85, -0.55));
      break;
  }
  hairCache.set(style, gs);
  return gs;
}

function buildHead(look: Look, skin: THREE.Color, faceTex: THREE.Texture, shadows: boolean): THREE.Group {
  const head = new THREE.Group();
  head.name = 'head';
  if (!headGeoShared) headGeoShared = headGeometry();
  const face = new THREE.Mesh(headGeoShared, headMaterial(skin, faceTex));
  face.castShadow = shadows;
  head.add(face);
  // orejas
  const earMat = new THREE.MeshStandardMaterial({ color: skin.clone().multiplyScalar(0.92), roughness: 0.8 });
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), earMat);
    ear.scale.set(0.12, 0.24, 0.18);
    ear.position.set(s * 0.97, 0.02, -0.08);
    head.add(ear);
  }
  const hairMat = new THREE.MeshStandardMaterial({ color: look.hair, roughness: 0.9 });
  const tieMat = new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.5 });
  for (const part of hairGeometries(look.hairStyle)) {
    const m = new THREE.Mesh(part.geo, part.tie ? tieMat : hairMat);
    m.castShadow = shadows;
    head.add(m);
  }
  return head;
}

// ---------------------------------------------------------------- poses procedurales
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();

/** Rota `bone` (en espacio mundo) para que el segmento bone->child apunte a `dir` (mundo). Mezcla con peso w. */
function aim(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3, w: number) {
  if (w <= 0.001) return;
  bone.updateWorldMatrix(true, true);
  bone.getWorldPosition(_v1);
  child.getWorldPosition(_v2);
  _v2.sub(_v1).normalize();
  _q1.setFromUnitVectors(_v2, dir);
  bone.getWorldQuaternion(_q2);
  _q1.multiply(_q2); // rotación mundo deseada
  bone.parent!.getWorldQuaternion(_q3);
  _q3.invert().multiply(_q1);
  bone.quaternion.slerp(_q3, w);
  bone.updateWorldMatrix(false, true);
}

/** Aplica una rotación extra (eje en mundo) a un hueso. */
function rotateWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  if (Math.abs(angle) < 1e-4) return;
  bone.updateWorldMatrix(true, false);
  _q1.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2);
  _q1.multiply(_q2);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q1));
  bone.updateWorldMatrix(false, true);
}

// ---------------------------------------------------------------- construcción
export async function buildFromLook(look: Look, opts: { shadows?: boolean; seed?: number } = {}): Promise<HumanoidRigEx> {
  const shadows = opts.shadows ?? true;
  const [base, face] = await Promise.all([loadBase(), loadFace(look.id, look.skin, look.photo, opts.seed ?? 0)]);
  const model = cloneSkinned(base.gltf.scene) as THREE.Object3D;
  const skin = face.skin ?? new THREE.Color(look.skin);
  // colores por zona
  const C = (h: string) => new THREE.Color(h);
  const shirt = C(look.shirt), pants = C(look.pants);
  const colors: THREE.Color[] = [];
  colors[R_SKIN] = skin;
  colors[R_TORSO] = shirt;
  colors[R_UPPERARM_IN] = shirt;
  colors[R_UPPERARM_OUT] = look.sleeves === 'long' ? shirt : skin;
  colors[R_FOREARM] = look.sleeves === 'long' ? shirt : skin;
  colors[R_PANTS] = pants;
  colors[R_LOWERLEG] = look.legs === 'long' ? pants : skin;
  colors[R_SHOES] = C(look.shoes);
  colors[R_HIDDEN] = skin;
  const surfMat = bodyMaterial(colors, false), jointMat = bodyMaterial(colors, true);

  const bones = new Map<string, THREE.Bone>();
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(boneKey(o.name), o as THREE.Bone);
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) {
      m.material = /Joints/i.test(m.name) ? jointMat : surfMat;
      m.castShadow = shadows;
      m.receiveShadow = false;
      m.frustumCulled = false; // el bounding de skinned meshes no sigue la animación; el culling lo hacen los NPC por distancia
    }
  });
  // remera suave encima del torso
  if (base.shell) {
    let surf: THREE.SkinnedMesh | null = null;
    model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !/Joints/i.test(o.name)) surf = o as THREE.SkinnedMesh; });
    const sm = surf as THREE.SkinnedMesh | null;
    if (sm) {
      const shell = new THREE.SkinnedMesh(base.shell, surfMat);
      shell.frustumCulled = false;
      shell.castShadow = shadows;
      sm.parent!.add(shell);
      shell.position.copy(sm.position); shell.quaternion.copy(sm.quaternion); shell.scale.copy(sm.scale);
      shell.bind(sm.skeleton, sm.bindMatrix);
    }
  }
  const B = (n: string) => {
    const b = bones.get(n);
    if (!b) throw new Error(`humanoide: falta hueso ${n}`);
    return b;
  };

  // --- cabeza propia pegada al hueso Head (calculada en pose de reposo, modelo sin escalar mirando a +Z)
  model.updateMatrixWorld(true);
  const headBone = B('Head'), topBone = B('HeadTop_End');
  const pHead = headBone.getWorldPosition(new THREE.Vector3());
  const pTop = topBone.getWorldPosition(new THREE.Vector3());
  const baseH = pTop.y - pHead.y; // ~0.2 m
  const ry = baseH * 0.62 * look.headScale;
  const rx = ry * 0.8, rz = ry * 0.88;
  // centro: el mentón queda donde estaba el original (la cabeza crece hacia arriba)
  const center = new THREE.Vector3(pHead.x, pHead.y + baseH * 0.32 + (ry - baseH * 0.62) * 0.75, pHead.z + baseH * 0.08);
  const head = buildHead(look, skin, face.texture, shadows);
  const desired = new THREE.Matrix4().compose(center, new THREE.Quaternion(), new THREE.Vector3(rx, ry, rz));
  const local = headBone.matrixWorld.clone().invert().multiply(desired);
  local.decompose(head.position, head.quaternion, head.scale);
  headBone.add(head);
  const topModel = center.y + ry * 1.07;

  // --- cartelito con el nombre si todavía no hay foto real
  if (look.photo && !face.photo && look.label) {
    const chest = B('Spine2');
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.1), new THREE.MeshStandardMaterial({ map: nameBadge(look.name), roughness: 0.7 }));
    const pChest = chest.getWorldPosition(new THREE.Vector3());
    const m = new THREE.Matrix4().compose(new THREE.Vector3(pChest.x + 0.06, pChest.y + 0.02, pChest.z + 0.165), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    chest.matrixWorld.clone().invert().multiply(m).decompose(badge.position, badge.quaternion, badge.scale);
    chest.add(badge);
  }

  // --- escala y orientación: pies en y=0, mirando a -Z
  const s = look.heightM / topModel;
  model.scale.setScalar(s);
  model.rotation.y = Math.PI;
  const root = new THREE.Group();
  root.name = `humanoid-${look.id}`;
  root.add(model);

  // lado del brazo derecho en espacio del modelo
  const sideR = Math.sign(B('RightArm').getWorldPosition(new THREE.Vector3()).x) || -1;

  // --- animación
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const name of ['idle', 'walk', 'run']) {
    const clip = base.clips.get(name);
    if (clip) actions.set(name, mixer.clipAction(clip));
  }
  let baseName = 'idle';
  actions.get('idle')?.play();
  let anim: HumanoidAnim = 'idle';
  const w = { wave: 0, jump: 0, fall: 0, lookUp: 0 };
  let t = Math.random() * 10;

  const bArmR = B('RightArm'), bForeR = B('RightForeArm'), bHandR = B('RightHand');
  const bArmL = B('LeftArm'), bForeL = B('LeftForeArm'), bHandL = B('LeftHand');
  const bUpLegR = B('RightUpLeg'), bLegR = B('RightLeg'), bFootR = B('RightFoot');
  const bUpLegL = B('LeftUpLeg'), bLegL = B('LeftLeg'), bFootL = B('LeftFoot');
  const bNeck = B('Neck'), bSpine = B('Spine2');
  const mq = new THREE.Quaternion();
  const dir = new THREE.Vector3();
  const axisX = new THREE.Vector3();
  const D = (x: number, y: number, z: number) => dir.set(x, y, z).normalize().applyQuaternion(mq);

  const rig: HumanoidRigEx = {
    root,
    look,
    hasPhoto: face.photo,
    get topY() { return look.heightM; },
    lookUp: 0,
    setAnim(a: HumanoidAnim) {
      anim = a;
      const want = a === 'walk' || a === 'run' ? a : a === 'jump' ? 'run' : 'idle';
      if (want === baseName) return;
      const prev = actions.get(baseName), next = actions.get(want);
      if (next) {
        next.reset().setEffectiveWeight(1).fadeIn(0.25).play();
        if (prev) {
          // sincronizar fase de walk<->run para que no salte el paso
          if ((baseName === 'walk' || baseName === 'run') && (want === 'walk' || want === 'run')) {
            next.time = (prev.time / prev.getClip().duration) * next.getClip().duration;
          }
          prev.fadeOut(0.25);
        }
      }
      baseName = want;
    },
    update(dt: number) {
      t += dt;
      mixer.update(dt);
      const k = Math.min(1, dt * 7);
      w.wave += ((anim === 'wave' ? 1 : 0) - w.wave) * k;
      w.jump += ((anim === 'jump' ? 1 : 0) - w.jump) * k;
      w.fall += ((anim === 'fall' ? 1 : 0) - w.fall) * k;
      w.lookUp += (THREE.MathUtils.clamp(rig.lookUp, 0, 1) - w.lookUp) * Math.min(1, dt * 4);
      if (w.wave < 0.01 && w.jump < 0.01 && w.fall < 0.01 && w.lookUp < 0.01) return;
      model.updateWorldMatrix(true, false);
      model.getWorldQuaternion(mq);
      const sR = sideR, sL = -sideR;
      if (w.jump > 0.01) {
        const j = w.jump;
        aim(bArmR, bForeR, D(sR * 0.75, 0.5, 0.25), j);
        aim(bArmL, bForeL, D(sL * 0.75, 0.5, 0.25), j);
        aim(bForeR, bHandR, D(sR * 0.55, 0.75, 0.3), j);
        aim(bForeL, bHandL, D(sL * 0.55, 0.75, 0.3), j);
        aim(bUpLegR, bLegR, D(sR * 0.08, -0.45, 0.9), j);
        aim(bLegR, bFootR, D(sR * 0.05, -0.95, -0.25), j);
        aim(bUpLegL, bLegL, D(sL * 0.08, -0.85, 0.35), j);
        aim(bLegL, bFootL, D(sL * 0.05, -0.8, -0.6), j);
      }
      if (w.fall > 0.01) {
        const f = w.fall, fl = Math.sin(t * 14) * 0.15;
        aim(bArmR, bForeR, D(sR * 0.85, 0.5 + fl, 0.1), f);
        aim(bArmL, bForeL, D(sL * 0.85, 0.5 - fl, 0.1), f);
        aim(bForeR, bHandR, D(sR * 0.6, 0.8 - fl, 0.1), f);
        aim(bForeL, bHandL, D(sL * 0.6, 0.8 + fl, 0.1), f);
        aim(bUpLegR, bLegR, D(sR * 0.2, -0.9, 0.3), f);
        aim(bLegR, bFootR, D(sR * 0.12, -0.9, -0.35), f);
        aim(bUpLegL, bLegL, D(sL * 0.2, -0.9, 0.15), f);
        aim(bLegL, bFootL, D(sL * 0.12, -0.9, -0.45), f);
      }
      if (w.wave > 0.01) {
        const sw = Math.sin(t * 9);
        aim(bArmR, bForeR, D(sR * 0.85, 0.45, 0.2), w.wave);
        aim(bForeR, bHandR, D(sR * (0.05 + 0.4 * sw), 1, 0.2), w.wave);
        aim(bHandR, B('RightHandMiddle1'), D(sR * (0.1 + 0.3 * sw), 1, 0.1), w.wave);
        // leve inclinación del torso, simpática
        axisX.set(0, 0, 1).applyQuaternion(mq);
        rotateWorld(bSpine, axisX, -sR * 0.06 * w.wave);
      }
      if (w.lookUp > 0.01) {
        axisX.set(1, 0, 0).applyQuaternion(mq);
        rotateWorld(bSpine, axisX, -0.15 * w.lookUp);
        rotateWorld(bNeck, axisX, -0.35 * w.lookUp);
        rotateWorld(headBone, axisX, -0.35 * w.lookUp);
      }
    },
    setShadows(on: boolean) {
      root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = on; });
    },
  };
  return rig;
}
