// Humanoide "muñeco" estilo caricatura, 100% procedural (sin assets externos):
// - Esqueleto propio (THREE.Bone) con proporciones por contextura (hombre, mujer, nena de 4 años).
// - Un solo SkinnedMesh por personaje con colores por vértice (remera, pantalón, piel, zapatillas, pelo):
//   1 material compartido por todos => 2 draw calls por personaje (cuerpo + cara).
// - Cara tipo "figurita": la foto recortada va en un disco apenas curvo pegado al frente plano de la cabeza.
// - Animación procedural (idle/walk/run/jump/fall/wave + mirar arriba). setSpeed sincroniza el paso con la
//   velocidad real: zancada = 4·pierna·sin(amplitud) => los pies no patinan.
import * as THREE from 'three';
import type { HumanoidAnim, HumanoidRig } from '../core/types';
import { FACE, loadFace } from './face';
import { buildHead3D, loadHeadAsset } from './head3d';
import type { HairStyle, Look } from './styles';

/** Rig con extras que usan los NPC (no forman parte del contrato). */
export interface HumanoidRigEx extends HumanoidRig {
  /** 0..1: mirar hacia arriba (cuando pasa el águila) */
  lookUp: number;
  /** punto del mundo al que gira la cabeza (suave, con límite); null = mirar al frente */
  lookAt: THREE.Vector3 | null;
  /** 0..1: saludar con la mano derecha encima de cualquier animación (p.ej. mientras camina o corre hacia ella) */
  waveArm: number;
  /** altura de la coronilla en metros (para globitos/etiquetas) */
  readonly topY: number;
  readonly look: Look;
  readonly hasPhoto: boolean;
  setSpeed(metersPerSecond: number): void;
  setShadows(on: boolean): void;
}

// ---------------------------------------------------------------- proporciones
interface Dims {
  H: number; hs: number; rx: number; ry: number; rz: number;
  leg: number; ankle: number; neck: number; torso: number;
  hipW: number; shW: number; upArm: number; foreArm: number; hand: number;
  rThigh: number; rShin: number; rUpArm: number; rForeArm: number; rNeck: number;
  waistR: number; hipR: number; chestR: number; depth: number; footL: number;
}

function dims(look: Look): Dims {
  const H = look.heightM;
  const kid = look.build === 'kid', woman = look.build === 'woman';
  // cabeza (mentón a coronilla, sin volumen de pelo): adultos ≈6.3 cabezas, nena de 4 años ≈4.7
  const hs = (kid ? 0.212 : 0.158) * H * look.headScale;
  const ry = hs / 2, rx = ry * (kid ? 0.9 : look.photo ? 0.88 : 0.84), rz = ry * 0.92;
  const leg = (kid ? 0.42 : woman ? 0.5 : 0.49) * H; // articulación de cadera a piso
  const neck = (kid ? 0.02 : 0.03) * H;
  const torso = H - leg - neck - hs * 0.96;
  return {
    H, hs, rx, ry, rz, leg, ankle: 0.042 * H, neck, torso,
    hipW: (kid ? 0.055 : woman ? 0.052 : 0.05) * H,
    shW: (kid ? 0.098 : woman ? 0.096 : 0.11) * H,
    upArm: (kid ? 0.14 : 0.17) * H, foreArm: (kid ? 0.12 : 0.148) * H, hand: (kid ? 0.034 : 0.04) * H,
    rThigh: (kid ? 0.056 : woman ? 0.046 : 0.045) * H, rShin: (kid ? 0.044 : woman ? 0.031 : 0.033) * H,
    rUpArm: (kid ? 0.036 : woman ? 0.023 : 0.027) * H, rForeArm: (kid ? 0.033 : woman ? 0.019 : 0.022) * H,
    rNeck: (kid ? 0.04 : woman ? 0.028 : 0.034) * H,
    waistR: (kid ? 0.098 : woman ? 0.07 : 0.083) * H, hipR: (kid ? 0.1 : woman ? 0.096 : 0.092) * H,
    chestR: (kid ? 0.1 : woman ? 0.088 : 0.11) * H, depth: kid ? 0.82 : 0.68,
    footL: (kid ? 0.15 : woman ? 0.135 : 0.145) * H,
  };
}

/** Anillo de un "loft": superelipse de semiancho w y semiprofundidad d, corrido oz en z (-z = adelante). */
interface Ring { y: number; w: number; d: number; oz: number; rip?: number }
/** Interpola anillos clave (Catmull-Rom uniforme: w, d y oz quedan alineados) */
function sampleRings(keys: Ring[], n: number): Ring[] {
  const a = new THREE.CatmullRomCurve3(keys.map((r) => new THREE.Vector3(r.w, r.y, r.d)), false, 'catmullrom', 0.5);
  const b = new THREE.CatmullRomCurve3(keys.map((r) => new THREE.Vector3(r.oz, r.rip ?? 0, 0)), false, 'catmullrom', 0.5);
  const out: Ring[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), p = a.getPoint(t), q = b.getPoint(t);
    out.push({ y: p.y, w: Math.max(1e-4, p.x), d: Math.max(1e-4, p.z), oz: q.x, rip: q.y });
  }
  return out;
}
/** Malla tipo torno con sección superelíptica (ex=2 elipse; >2 más "cuadrada"). Anillos de abajo hacia arriba. */
function loft(rings: Ring[], seg = 20, ex = 2.4, ripFreq = 0): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const n = rings.length, e = 2 / ex;
  for (let i = 0; i <= seg; i++) {
    const phi = (i / seg) * Math.PI * 2, s = Math.sin(phi), c = Math.cos(phi);
    const sx = Math.sign(s) * Math.abs(s) ** e, sz = Math.sign(c) * Math.abs(c) ** e;
    for (const r of rings) {
      const k = 1 + (r.rip ?? 0) * (ripFreq ? Math.sin(phi * ripFreq) : 0);
      pos.push(r.w * sx * k, r.y, r.oz + r.d * sz * k);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) {
    const a = j + i * n, b = a + n, c = b + 1, d = a + 1;
    idx.push(a, b, d, c, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return mergeSeam(g);
}
/** Miembro redondeado a lo largo de +Y (0..len) con perfil [t, radio] (t de 0 abajo a 1 arriba) */
function limb(len: number, prof: [number, number][], radial = 12): THREE.BufferGeometry {
  const r0 = prof[0][1], r1 = prof[prof.length - 1][1];
  const keys: Ring[] = [
    { y: -r0 * 0.55, w: 1e-4, d: 1e-4, oz: 0 }, { y: -r0 * 0.42, w: r0 * 0.62, d: r0 * 0.62, oz: 0 },
    ...prof.map(([t, r]) => ({ y: t * len, w: r, d: r, oz: 0 })),
    { y: len + r1 * 0.42, w: r1 * 0.62, d: r1 * 0.62, oz: 0 }, { y: len + r1 * 0.55, w: 1e-4, d: 1e-4, oz: 0 },
  ];
  return loft(sampleRings(keys, 6 + prof.length * 3), radial, 2);
}

// ---------------------------------------------------------------- armado de geometría
type Weights = [number, number, number]; // hueso a, hueso b, peso de b
class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; si: number[] = []; sw: number[] = []; idx: number[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: (p: THREE.Vector3) => THREE.Color, w: (p: THREE.Vector3) => Weights) {
    const P = g.getAttribute('position'), N = g.getAttribute('normal');
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const base = this.pos.length / 3;
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      const c = color(v);
      this.col.push(c.r, c.g, c.b);
      const [a, b, t] = w(v);
      this.si.push(a, b, 0, 0);
      this.sw.push(1 - t, t, 0, 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    return g;
  }
}

/** Lathe duplica la costura; promediar normales en vértices coincidentes evita la línea visible. */
function mergeSeam(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const N = g.getAttribute('normal'), P = g.getAttribute('position');
  const key = (i: number) => `${P.getX(i).toFixed(4)},${P.getY(i).toFixed(4)},${P.getZ(i).toFixed(4)}`;
  const acc = new Map<string, THREE.Vector3>();
  for (let i = 0; i < P.count; i++) {
    const k = key(i);
    const a = acc.get(k) ?? new THREE.Vector3();
    a.x += N.getX(i); a.y += N.getY(i); a.z += N.getZ(i);
    acc.set(k, a);
  }
  for (let i = 0; i < P.count; i++) { const a = acc.get(key(i))!.clone().normalize(); N.setXYZ(i, a.x, a.y, a.z); }
  return g;
}

/** Cápsula afinada a lo largo de +Y desde 0 hasta len, radios r0 (abajo) y r1 (arriba), con anillos densos. */
function capsule(r0: number, r1: number, len: number, radial = 12): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const cap = 5;
  for (let i = 0; i <= cap; i++) { const a = -Math.PI / 2 + (i / cap) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(a) * r0), Math.sin(a) * r0)); }
  const rings = 8;
  for (let i = 1; i < rings; i++) { const t = i / rings; pts.push(new THREE.Vector2(r0 + (r1 - r0) * t, len * t)); }
  for (let i = 0; i <= cap; i++) { const a = (i / cap) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(a) * r1), len + Math.sin(a) * r1)); }
  const g = new THREE.LatheGeometry(pts, radial);
  g.computeVertexNormals();
  return mergeSeam(g);
}

const M = () => new THREE.Matrix4();
/** matriz que lleva el eje +Y de una cápsula desde `a` hacia `b` */
function segMatrix(a: THREE.Vector3, b: THREE.Vector3): THREE.Matrix4 {
  const d = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  return M().compose(a, q, new THREE.Vector3(1, 1, 1));
}
function ellipsoidM(c: THREE.Vector3, sx: number, sy: number, sz: number, rx = 0): THREE.Matrix4 {
  return M().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
}

// ---------------------------------------------------------------- pelo (en coordenadas de cabeza unitaria; frente = -Z)
interface HairPart { g: THREE.BufferGeometry; m: THREE.Matrix4; tie?: boolean }
function hairParts(style: HairStyle, beard: boolean): HairPart[] {
  const out: HairPart[] = [];
  const I = M();
  // casquete: esfera cortada por un plano inclinado (borde limpio): alto en la frente, bajo en la nuca
  const cap = (r: number, tiltDeg = 47, lenDeg = 89) => {
    const g = new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, THREE.MathUtils.degToRad(lenDeg));
    g.rotateX(THREE.MathUtils.degToRad(tiltDeg));
    return g;
  };
  const seg = (r: number, phi0: number, phiL: number, th0: number, thL: number) => new THREE.SphereGeometry(r, 28, 12, phi0, phiL, th0, thL);
  const sph = (r = 1) => new THREE.SphereGeometry(r, 16, 12);
  switch (style) {
    case 'bald':
      out.push({ g: seg(1.035, 0.2, Math.PI - 0.4, Math.PI * 0.45, Math.PI * 0.22), m: I });
      break;
    case 'short':
      out.push({ g: cap(1.07), m: I });
      break;
    case 'curly': {
      out.push({ g: cap(1.06), m: I });
      for (let i = 0; i < 30; i++) {
        const th = 0.15 + (i % 6) * 0.2, ph = (i / 30) * Math.PI * 2 * 5;
        const v = new THREE.Vector3(Math.sin(th * 2) * Math.cos(ph), Math.cos(th * 2), Math.sin(th * 2) * Math.sin(ph));
        if (v.z < -0.35 && v.y < 0.7) continue; // no tapar la frente
        if (v.y < 0.05) continue;
        out.push({ g: sph(0.2), m: M().makeTranslation(v.x * 1.04, v.y * 1.04, v.z * 1.04) });
      }
      break;
    }
    case 'long':
      out.push({ g: cap(1.08, 47, 92), m: I });
      out.push({ g: seg(1.1, 0.12, Math.PI - 0.24, Math.PI * 0.3, Math.PI * 0.5), m: I }); // laterales y nuca
      out.push({ g: sph(), m: ellipsoidM(new THREE.Vector3(0, -0.95, 0.5), 0.98, 1.05, 0.5) }); // melena atrás
      break;
    case 'bob':
      out.push({ g: cap(1.09, 47, 92), m: I });
      out.push({ g: seg(1.12, 0.12, Math.PI - 0.24, Math.PI * 0.28, Math.PI * 0.46), m: I });
      break;
    case 'ponytail':
      out.push({ g: cap(1.07), m: I });
      out.push({ g: sph(), m: ellipsoidM(new THREE.Vector3(0, -0.25, 1.2), 0.3, 0.68, 0.3, 0.45) });
      out.push({ g: sph(0.19), m: M().makeTranslation(0, 0.25, 1.03), tie: true });
      break;
    case 'pigtails':
      out.push({ g: cap(1.08), m: I });
      for (const s of [-1, 1]) {
        out.push({ g: sph(), m: ellipsoidM(new THREE.Vector3(s * 1.14, -0.32, 0.25), 0.3, 0.6, 0.3) });
        out.push({ g: sph(0.17), m: M().makeTranslation(s * 1.0, 0.1, 0.22), tie: true });
      }
      break;
    case 'bun':
      out.push({ g: cap(1.07), m: I });
      out.push({ g: sph(0.42), m: M().makeTranslation(0, 0.86, 0.55) });
      break;
  }
  if (beard) {
    // barba: banda alrededor de la mandíbula (adelante y costados); la foto cubre el centro
    out.push({ g: new THREE.SphereGeometry(1.045, 28, 10, Math.PI - 0.55, Math.PI + 1.1, Math.PI * 0.56, Math.PI * 0.4), m: I });
  }
  return out;
}

// ---------------------------------------------------------------- material compartido
let bodyMat: THREE.MeshStandardMaterial | null = null;
function sharedBodyMat() {
  bodyMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
  return bodyMat;
}

// ---------------------------------------------------------------- poses
// índice 0 = izquierda (-X), 1 = derecha (+X). Personaje mirando a -Z. En reposo todas las rotaciones son 0.
// x>0 en pierna/brazo => hacia adelante; x<0 en rodilla => flexiona. z: brazo izq. afuera = z<0, der. afuera = z>0.
interface Pose {
  hipY: number; hipX: number; hipZ: number; hipYaw: number;
  chestX: number; chestZ: number; chestYaw: number; neckX: number; headX: number; headZ: number;
  headYaw: number; shY: number;
  ulX: number[]; ulZ: number[]; llX: number[]; ftX: number[]; uaX: number[]; uaZ: number[]; faX: number[]; faZ: number[];
}
const NUM_KEYS = ['hipY', 'hipX', 'hipZ', 'hipYaw', 'chestX', 'chestZ', 'chestYaw', 'neckX', 'headX', 'headZ', 'headYaw', 'shY'] as const;
const ARR_KEYS = ['ulX', 'ulZ', 'llX', 'ftX', 'uaX', 'uaZ', 'faX', 'faZ'] as const;
const zeroPose = (): Pose => ({
  hipY: 0, hipX: 0, hipZ: 0, hipYaw: 0, chestX: 0, chestZ: 0, chestYaw: 0, neckX: 0, headX: 0, headZ: 0, headYaw: 0, shY: 0,
  ulX: [0, 0], ulZ: [0, 0], llX: [0, 0], ftX: [0, 0], uaX: [0, 0], uaZ: [0, 0], faX: [0, 0], faZ: [0, 0],
});
function clearPose(p: Pose) {
  for (const k of NUM_KEYS) p[k] = 0;
  for (const k of ARR_KEYS) { p[k][0] = 0; p[k][1] = 0; }
}
function addPose(acc: Pose, p: Pose, w: number) {
  for (const k of NUM_KEYS) acc[k] += p[k] * w;
  for (const k of ARR_KEYS) { acc[k][0] += p[k][0] * w; acc[k][1] += p[k][1] * w; }
}
function scalePose(p: Pose, s: number) {
  for (const k of NUM_KEYS) p[k] *= s;
  for (const k of ARR_KEYS) { p[k][0] *= s; p[k][1] *= s; }
}

// ---------------------------------------------------------------- construcción
const STATES: HumanoidAnim[] = ['idle', 'walk', 'run', 'jump', 'fall', 'wave'];

export async function buildFromLook(look: Look, opts: { shadows?: boolean; seed?: number } = {}): Promise<HumanoidRigEx> {
  const shadows = opts.shadows ?? true;
  const face = await loadFace(look.id, look.skin, look.photo, opts.seed ?? 0);
  // cabeza 3D con la cara real (si está el asset de scripts/faces/cabezas_3d.py)
  const head3 = look.photo ? await loadHeadAsset(look.id) : null;
  const D = dims(look);
  // piel: la muestreada de la foto (si es B/N o de color raro, la de styles.ts)
  const skin = head3
    ? new THREE.Color().setRGB(head3.data.skin[0] / 255, head3.data.skin[1] / 255, head3.data.skin[2] / 255, THREE.SRGBColorSpace)
    : face.skin ?? new THREE.Color(look.skin);
  // vestido: el "torso" y las mangas van del color del vestido; bajo la pollera, piernas de piel
  const shirt = new THREE.Color(look.dress?.color ?? look.shirt);
  const pants = new THREE.Color(look.pants);
  const shoes = new THREE.Color(look.shoes), hair = new THREE.Color(look.hair);
  const tie = new THREE.Color(look.shirt).offsetHSL(0, 0.1, 0.1);

  // --- esqueleto
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const shY = D.leg + D.torso * 0.86, hipJY = D.leg - 0.02 * D.H;
  const J = {
    hips: V(0, D.leg, 0),
    chest: V(0, D.leg + D.torso * 0.5, 0),
    neck: V(0, D.leg + D.torso, 0),
    head: V(0, D.leg + D.torso + D.neck, 0),
    sh: [V(-D.shW, shY, 0), V(D.shW, shY, 0)],
    el: [V(-D.shW, shY - D.upArm, 0), V(D.shW, shY - D.upArm, 0)],
    wr: [V(-D.shW, shY - D.upArm - D.foreArm, 0), V(D.shW, shY - D.upArm - D.foreArm, 0)],
    hp: [V(-D.hipW, hipJY, 0), V(D.hipW, hipJY, 0)],
    kn: [V(-D.hipW, D.ankle + (hipJY - D.ankle) * 0.5, 0), V(D.hipW, D.ankle + (hipJY - D.ankle) * 0.5, 0)],
    an: [V(-D.hipW, D.ankle, 0), V(D.hipW, D.ankle, 0)],
  };
  const bones: THREE.Bone[] = [];
  const mk = (name: string, world: THREE.Vector3, parent: THREE.Bone | null, parentWorld: THREE.Vector3 | null) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(parentWorld ? world.clone().sub(parentWorld) : world);
    parent?.add(b);
    bones.push(b);
    return b;
  };
  const bHips = mk('hips', J.hips, null, null);
  const bChest = mk('chest', J.chest, bHips, J.hips);
  const bNeck = mk('neck', J.neck, bChest, J.chest);
  const bHead = mk('head', J.head, bNeck, J.neck);
  const bUA: THREE.Bone[] = [], bFA: THREE.Bone[] = [], bHand: THREE.Bone[] = [];
  const bUL: THREE.Bone[] = [], bLL: THREE.Bone[] = [], bFt: THREE.Bone[] = [];
  for (const i of [0, 1]) {
    bUA[i] = mk(`upperArm${i}`, J.sh[i], bChest, J.chest);
    bFA[i] = mk(`foreArm${i}`, J.el[i], bUA[i], J.sh[i]);
    bHand[i] = mk(`hand${i}`, J.wr[i], bFA[i], J.el[i]);
    bUL[i] = mk(`upLeg${i}`, J.hp[i], bHips, J.hips);
    bLL[i] = mk(`leg${i}`, J.kn[i], bUL[i], J.hp[i]);
    bFt[i] = mk(`foot${i}`, J.an[i], bLL[i], J.kn[i]);
  }
  let bSkirt: THREE.Bone | null = null;
  const bi = (b: THREE.Bone) => bones.indexOf(b);
  const rigid = (b: THREE.Bone) => (): Weights => [bi(b), bi(b), 0];
  const solid = (c: THREE.Color) => () => c;

  // --- malla (cada prenda es una pieza aparte de color liso: sin degradé remera→pantalón)
  const B = new Builder();
  const kid = look.build === 'kid', woman = look.build === 'woman';
  const H = D.H, L = D.leg, T = D.torso;
  const darker = (c: THREE.Color, k: number) => c.clone().multiplyScalar(k);
  // torso: anillos clave (y, semiancho, semiprofundidad, corrimiento z; -z = pecho adelante)
  const keys: Ring[] = [
    { y: L - 0.045 * H, w: 1e-4, d: 1e-4, oz: 0 },
    { y: L - 0.042 * H, w: D.hipR * 0.6, d: D.hipR * 0.4, oz: 0 },
    { y: L - 0.02 * H, w: D.hipR * 0.92, d: D.hipR * 0.6, oz: 0.003 * H },
    { y: L + 0.025 * H, w: D.hipR, d: D.hipR * (kid ? 0.8 : 0.66), oz: 0.004 * H },
    { y: L + 0.3 * T, w: D.waistR, d: D.waistR * (kid ? 0.88 : 0.74), oz: kid ? -0.008 * H : 0 },
    { y: L + 0.6 * T, w: D.chestR * 0.97, d: D.chestR * (woman ? 0.78 : kid ? 0.78 : 0.7), oz: (woman ? -0.012 : -0.008) * H },
    { y: L + 0.8 * T, w: D.chestR * (woman ? 0.98 : 1.04), d: D.chestR * 0.6, oz: -0.004 * H },
    { y: L + 0.93 * T, w: D.chestR * (woman ? 0.86 : 0.92), d: D.chestR * 0.46, oz: 0.002 * H },
    { y: L + 0.995 * T, w: D.rNeck * 1.8, d: D.rNeck * 1.35, oz: 0.002 * H },
    { y: L + T + D.neck * 0.25, w: 1e-4, d: 1e-4, oz: 0.002 * H },
  ];
  const torsoR = sampleRings(keys, 34);
  const waistY = L + (kid ? 0.3 : 0.2) * T; // pretina del pantalón / cintura del vestido
  const hemY = waistY + 0.012 * H; // ruedo de la remera, apenas arriba de la pretina
  const chestW = (p: THREE.Vector3): Weights => [bi(bHips), bi(bChest), THREE.MathUtils.smoothstep(p.y, L + 0.22 * T, L + 0.5 * T)];
  const ringAt = (y: number) => { let best = torsoR[0]; for (const r of torsoR) if (Math.abs(r.y - y) < Math.abs(best.y - y)) best = r; return best; };
  // pantalón (o bombacha bajo el vestido) hasta la pretina
  const under = look.dress ? new THREE.Color('#f8f9fa') : pants;
  B.add(loft(torsoR.filter((r) => r.y <= waistY + 0.02 * H), 20), M(), solid(under), rigid(bHips));
  // remera/torso del vestido: un poco inflada, del ruedo al cuello
  {
    const up = torsoR.filter((r) => r.y >= hemY).map((r) => ({ ...r, w: r.w > 1e-3 ? r.w + 0.006 * H : r.w, d: r.d > 1e-3 ? r.d + 0.006 * H : r.d }));
    const r0 = ringAt(hemY);
    up.unshift({ ...r0, y: hemY - 0.004 * H, w: r0.w + 0.004 * H, d: r0.d + 0.004 * H });
    B.add(loft(up, 22), M(), solid(shirt), chestW);
    // dobladillo de la remera y pretina del pantalón (anillos achatados = costuras que se leen de lejos)
    const ring = (y: number, w: number, d: number, oz: number, th: number, c: THREE.Color, wf: (p: THREE.Vector3) => Weights) => {
      const g = new THREE.TorusGeometry(1, th, 5, 24);
      g.rotateX(Math.PI / 2);
      const pp = g.getAttribute('position');
      for (let i = 0; i < pp.count; i++) {
        const x = pp.getX(i), z = pp.getZ(i), ang = Math.atan2(x, z), rr = Math.hypot(x, z);
        const s = Math.sin(ang), c2 = Math.cos(ang), e = 2 / 2.4;
        const ux = Math.sign(s) * Math.abs(s) ** e, uz = Math.sign(c2) * Math.abs(c2) ** e;
        const k = rr; // 1 ± th
        pp.setXYZ(i, ux * (w + (k - 1)), pp.getY(i), oz + uz * (d + (k - 1)));
      }
      g.computeVertexNormals();
      B.add(g, M().makeTranslation(0, y, 0), solid(c), wf);
    };
    const rh = ringAt(hemY);
    if (!look.dress) {
      ring(hemY - 0.002 * H, rh.w + 0.006 * H, rh.d + 0.006 * H, rh.oz, 0.006 * H, darker(shirt, 0.86), chestW);
      const rw = ringAt(waistY);
      ring(waistY, rw.w + 0.002 * H, rw.d + 0.002 * H, rw.oz, 0.008 * H, darker(pants, 0.78), rigid(bHips));
    }
    // cuello de la remera (redondo, un tono más oscuro) / cuellito blanco del vestido
    const rn = ringAt(L + 0.985 * T);
    ring(L + 0.975 * T, rn.w + 0.005 * H, rn.d + 0.005 * H, rn.oz, (look.dress ? 0.007 : 0.006) * H, look.dress ? new THREE.Color('#ffffff') : darker(shirt, 0.75), rigid(bChest));
  }
  if (look.dress) {
    // pollera acampanada con pliegues hasta la rodilla + moño/cinta en la cintura
    const yW = waistY, yHem = J.kn[0].y + 0.01 * H;
    const rw = ringAt(yW);
    const sk = sampleRings([
      { y: yHem - 0.004 * H, w: D.hipR * 1.85, d: D.hipR * 1.6, oz: 0, rip: 0.05 },
      { y: yHem, w: D.hipR * 1.95, d: D.hipR * 1.72, oz: 0, rip: 0.06 },
      { y: yHem + (yW - yHem) * 0.4, w: D.hipR * 1.6, d: D.hipR * 1.35, oz: 0, rip: 0.05 },
      { y: yHem + (yW - yHem) * 0.8, w: D.hipR * 1.18, d: D.hipR * 0.98, oz: 0, rip: 0.02 },
      { y: yW, w: rw.w + 0.008 * H, d: rw.d + 0.008 * H, oz: rw.oz, rip: 0 },
    ], 12);
    // el frente de la pollera cuelga de un hueso propio que se levanta con el muslo más adelantado
    // (al saltar o correr la rodilla no la atraviesa)
    bSkirt = mk('skirt', V(0, yW, 0), bHips, J.hips);
    const skirtW = (p: THREE.Vector3): Weights => {
      const low = THREE.MathUtils.clamp(1 - (p.y - yHem) / (yW - yHem), 0, 1);
      const front = THREE.MathUtils.smoothstep(-p.z / (D.hipR * 1.6), -0.2, 0.7);
      return [bi(bHips), bi(bSkirt!), low * front];
    };
    B.add(loft(sk, 40, 2, 9), M(), (p) => (p.y < yHem + 0.012 * H ? darker(shirt, 1.08) : shirt), skirtW);
    const sash = new THREE.TorusGeometry(1, 0.012 * H, 6, 24);
    sash.rotateX(Math.PI / 2);
    sash.scale(rw.w + 0.01 * H, 1, rw.d + 0.01 * H);
    B.add(sash, M().makeTranslation(0, yW + 0.006 * H, rw.oz), solid(new THREE.Color(look.dress.sash)), rigid(bHips));
    // moño atrás
    for (const s of [-1, 1]) B.add(new THREE.SphereGeometry(1, 8, 6), M().compose(V(s * 0.03 * H, yW + 0.006 * H, rw.d + 0.016 * H), new THREE.Quaternion(), V(0.03 * H, 0.018 * H, 0.012 * H)), solid(new THREE.Color(look.dress.sash)), rigid(bHips));
  }
  // cuello
  B.add(capsule(D.rNeck, D.rNeck * 0.95, D.neck + D.ry * 0.5, 10), M().makeTranslation(0, J.neck.y - D.neck * 0.6, 0), solid(skin), (p) => {
    const t = THREE.MathUtils.smoothstep(p.y, J.neck.y, J.head.y);
    return [bi(bNeck), bi(bHead), t];
  });
  for (const i of [0, 1]) {
    const sx = i === 0 ? -1 : 1;
    // ---- piernas: muslo + pierna con rodilla y pantorrilla; el jean es más recto y termina en botamanga
    const shorts = look.legs === 'shorts';
    // una sola malla tobillo→cadera (sin costura en la rodilla); la rodilla mezcla los dos huesos
    const legL = J.hp[i].y - J.an[i].y, tk = (J.kn[i].y - J.an[i].y) / legL;
    const R = D.rThigh, r = D.rShin;
    const legProf: [number, number][] = shorts
      ? [[0, r * 0.62], [0.12, r * 0.68], [tk * 0.62, r * 1.0], [tk * 0.92, r * 0.86], [tk + 0.04, r * 0.95], [tk + (1 - tk) * 0.3, R * 0.84], [tk + (1 - tk) * 0.75, R * 0.97], [1, R * 0.9]]
      : [[0, r * 1.12], [0.25, r * 1.13], [tk * 0.8, r * 1.18], [tk, r * 1.22], [tk + (1 - tk) * 0.35, R * 0.94], [tk + (1 - tk) * 0.8, R * 1.0], [1, R * 0.9]];
    const midT = J.kn[i].y + (J.hp[i].y - J.kn[i].y) * 0.45;
    const kneeT = (p: THREE.Vector3) => 1 - THREE.MathUtils.smoothstep(p.y, J.kn[i].y - r * 0.9, J.kn[i].y + r * 0.9);
    B.add(limb(legL, legProf, 14), segMatrix(J.an[i], J.hp[i]), (p) => (!shorts || p.y > midT ? (look.dress ? under : pants) : skin), (p) => [bi(bUL[i]), bi(bLL[i]), kneeT(p)]);
    if (!shorts) {
      // botamanga: anillo apenas más ancho y oscuro sobre la zapatilla
      const cuff = limb(0.03 * H, [[0, r * 1.22], [1, r * 1.2]], 12);
      B.add(cuff, segMatrix(V(J.an[i].x, J.an[i].y + 0.004 * H, 0), V(J.an[i].x, J.an[i].y + 0.034 * H, 0)), solid(darker(pants, 0.82)), rigid(bLL[i]));
    } else {
      // medias blancas cortitas
      B.add(limb(0.035 * H, [[0, r * 0.7], [1, r * 0.72]], 10), segMatrix(V(J.an[i].x, J.an[i].y - 0.004 * H, 0), V(J.an[i].x, J.an[i].y + 0.03 * H, 0)), solid(new THREE.Color('#ffffff')), rigid(bLL[i]));
    }
    // ---- zapatilla: capellada + puntera + suela blanca (gris claro si la zapatilla ya es blanca)
    const fl = D.footL, fh = D.ankle * 1.3, fw = D.rShin * (kid ? 1.3 : 1.25);
    B.add(new THREE.SphereGeometry(1, 16, 10), M().compose(V(J.an[i].x, fh * 0.62, -fl * 0.22), new THREE.Quaternion(), V(fw, fh * 0.6, fl * 0.52)), solid(shoes), rigid(bFt[i]));
    B.add(new THREE.SphereGeometry(1, 12, 8), M().compose(V(J.an[i].x, fh * 0.45, -fl * 0.5), new THREE.Quaternion(), V(fw * 0.95, fh * 0.42, fl * 0.3)), solid(shoes), rigid(bFt[i]));
    const sole = shoes.getHSL({ h: 0, s: 0, l: 0 }).l > 0.85 ? new THREE.Color('#ced4da') : new THREE.Color('#f1f3f5');
    const soleG = new THREE.CylinderGeometry(1, 0.97, 1, 20, 1);
    B.add(soleG, M().compose(V(J.an[i].x, fh * 0.16, -fl * 0.27), new THREE.Quaternion(), V(fw * 1.08, fh * 0.32, fl * 0.6)), solid(sole), rigid(bFt[i]));
    // ---- brazos: hombro redondeado, bíceps, codo, antebrazo afinado hacia la muñeca
    const sleeve = look.sleeves === 'long';
    const ua = D.rUpArm, fa = D.rForeArm;
    const elbowT = (p: THREE.Vector3) => 1 - THREE.MathUtils.smoothstep(p.y, J.el[i].y - ua * 0.8, J.el[i].y + ua * 0.8);
    const armL = J.sh[i].y - J.wr[i].y, te = D.foreArm / armL;
    const armProf: [number, number][] = [[0, fa * 0.62], [0.1, fa * 0.68], [te * 0.68, fa * 1.0], [te, fa * 0.92], [te + (1 - te) * 0.45, ua * 1.0], [1, ua * 0.98]];
    B.add(limb(armL, armProf, 12), segMatrix(J.wr[i], J.sh[i]),
      (p) => (sleeve && p.y > J.wr[i].y + 0.02 * H ? shirt : skin), (p) => [bi(bUA[i]), bi(bFA[i]), elbowT(p)]);
    if (sleeve) {
      B.add(limb(0.022 * H, [[0, fa * 1.05], [1, fa * 1.1]], 10), segMatrix(V(J.wr[i].x, J.wr[i].y + 0.012 * H, 0), V(J.wr[i].x, J.wr[i].y + 0.034 * H, 0)), solid(darker(shirt, 0.85)), rigid(bFA[i]));
    }
    // hombro (deltoides con la tela) y manga corta acampanada con dobladillo
    B.add(new THREE.SphereGeometry(1, 12, 10), M().compose(V(J.sh[i].x - sx * 0.008 * H, J.sh[i].y - 0.006 * H, 0), new THREE.Quaternion(), V(ua * 1.16, ua * 1.12, ua * 1.14)), solid(shirt), (p) => [bi(bChest), bi(bUA[i]), 0.6]);
    if (!sleeve) {
      const cutY = J.sh[i].y - D.upArm * (kid ? 0.42 : 0.5);
      B.add(limb(J.sh[i].y - cutY, [[0, ua * 1.3], [0.5, ua * 1.22], [1, ua * 1.12]]), segMatrix(V(J.sh[i].x, cutY, 0), J.sh[i]), solid(shirt), rigid(bUA[i]));
      const hem = new THREE.TorusGeometry(ua * 1.3, 0.005 * H, 5, 16);
      hem.rotateX(Math.PI / 2);
      B.add(hem, segMatrix(V(J.sh[i].x, cutY + 0.003 * H, 0), J.sh[i]), solid(darker(shirt, 0.84)), rigid(bUA[i]));
    }
    // ---- mano: palma achatada + dedos juntos + pulgar adelante
    const hd = D.hand;
    B.add(new THREE.SphereGeometry(1, 12, 10), M().compose(V(J.wr[i].x, J.wr[i].y - hd * 0.75, 0), new THREE.Quaternion(), V(hd * 0.42, hd * 0.8, hd * 0.72)), solid(skin), rigid(bHand[i]));
    B.add(new THREE.SphereGeometry(1, 10, 8), M().compose(V(J.wr[i].x + sx * hd * 0.04, J.wr[i].y - hd * 1.5, -hd * 0.06), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, 0, 0)), V(hd * 0.34, hd * 0.62, hd * 0.6)), solid(skin), rigid(bHand[i]));
    B.add(new THREE.SphereGeometry(1, 8, 6), M().compose(V(J.wr[i].x - sx * hd * 0.06, J.wr[i].y - hd * 0.85, -hd * 0.62),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, sx * 0.25)), V(hd * 0.2, hd * 0.42, hd * 0.2)), solid(skin), rigid(bHand[i]));
  }
  // cabeza: elipsoide con el frente aplanado para apoyar la "figurita"
  const C = V(0, J.head.y + D.ry * 0.86, 0);
  const FRONT = 0.62;
  const headG = new THREE.SphereGeometry(1, 30, 22);
  {
    const p = headG.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), z = p.getZ(i);
      const y = p.getY(i);
      if (y < 0) { const t = -y; x *= 1 - 0.18 * t * t; z *= 1 - 0.1 * t * t; }
      if (z < 0) z *= FRONT + (1 - FRONT) * Math.min(1, Math.abs(x) * 1.2) ** 3;
      p.setXYZ(i, x, y, z);
    }
    headG.computeVertexNormals();
  }
  const headM = M().compose(C, new THREE.Quaternion(), V(D.rx, D.ry, D.rz));
  if (!head3) B.add(headG, headM, solid(skin), rigid(bHead));
  if (!head3) for (const s of [-1, 1]) {
    B.add(new THREE.SphereGeometry(1, 10, 8), headM.clone().multiply(ellipsoidM(V(s * 0.98, -0.06, 0.08), 0.13, 0.22, 0.16)), solid(skin), rigid(bHead));
  }
  if (!head3) for (const part of hairParts(look.hairStyle, look.beard)) {
    // aplicar el mismo aplanado del frente que la cabeza (el pelo/barba no tapan la figurita)
    const g = part.g.clone().applyMatrix4(part.m);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      if (z < 0) p.setZ(i, z * (FRONT + (1 - FRONT) * Math.min(1, Math.abs(x) * 1.2) ** 3));
    }
    g.computeVertexNormals();
    B.add(g, headM, solid(part.tie ? tie : hair), rigid(bHead));
  }

  const body = new THREE.SkinnedMesh(B.build(), sharedBodyMat());
  body.name = 'body';
  body.castShadow = shadows;
  const root = new THREE.Group();
  root.name = `humanoid-${look.id}`;
  root.add(body);
  root.add(bHips);
  root.updateMatrixWorld(true);
  body.bind(new THREE.Skeleton(bones));
  body.boundingSphere = new THREE.Sphere(V(0, D.H * 0.5, 0), D.H * 0.85);

  // --- cabeza 3D (hija del hueso head): el mentón apoyado arriba del cuello, el cráneo sobre la nuca
  let topY = look.heightM;
  if (head3) {
    const h = buildHead3D(look.id, head3, 1, shadows);
    // cabezón simpático: la cara (mentón a frente) ocupa lo mismo que la figurita grande de antes, un poco más
    // escala: el cráneo (mentón a coronilla) mide lo que dice dims() => proporciones de ~6.3 cabezas
    const k = D.hs / h.height;
    const target = h.height * k;
    h.group.scale.setScalar(k);
    h.group.position.set(0, C.y - 0.93 * D.ry - J.head.y, -0.06 * D.ry);
    bHead.add(h.group);
    topY = C.y - 0.93 * D.ry + target;
    // cuello con el mismo material que el cráneo (mismo tono que la cara): tapa el del cuerpo
    const chinRel = C.y - 0.93 * D.ry - J.head.y;
    const yTop = chinRel + D.ry * 0.55, yBot = J.neck.y - J.head.y - D.neck * 0.35;
    const ng = new THREE.CylinderGeometry(D.rNeck * 1.08, D.rNeck * 1.14, yTop - yBot, 14, 1, true);
    ng.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ng.getAttribute('position').count * 3).fill(1), 3));
    const neck = new THREE.Mesh(ng, h.skinMat);
    neck.position.set(0, (yTop + yBot) / 2, 0);
    neck.castShadow = shadows;
    neck.name = 'neck3d';
    bHead.add(neck);
  }
  // --- cara "figurita": disco apenas curvo pegado al frente de la cabeza (hijo del hueso head)
  if (!head3) {
    const k = ((look.build === 'kid' ? 1.68 : 1.58) * D.ry) / (FACE.chinY - FACE.browY); // metros por píxel de textura
    const size = FACE.size * k;
    const chinY = C.y - 0.93 * D.ry;
    const centerY = chinY + (FACE.chinY - FACE.size / 2) * k;
    const g = new THREE.PlaneGeometry(size, size, 28, 28);
    const p = g.getAttribute('position');
    // pegada a la superficie del frente de la cabeza (misma deformación que headG) + un pelito hacia afuera
    const lift = 0.009 * D.H;
    for (let i = 0; i < p.count; i++) {
      const u = -p.getX(i) / D.rx; // (se gira 180° después)
      const v = (centerY + p.getY(i) - C.y) / D.ry;
      const jaw = v < 0 ? 1 - 0.18 * v * v : 1;
      const x0 = u / jaw;
      let z0 = Math.sqrt(Math.max(0, 1 - x0 * x0 - v * v));
      if (v < 0) z0 *= 1 - 0.1 * v * v;
      z0 *= FRONT + (1 - FRONT) * Math.min(1, Math.abs(u) * 1.2) ** 3;
      p.setZ(i, z0 * D.rz + lift);
    }
    g.rotateY(Math.PI); // mirar hacia -Z
    // normales planas hacia adelante: la figurita no se sombrea por mitades (se ve pareja, como una foto)
    const nrm = g.getAttribute('normal');
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 0.15, -1);
    const mat = new THREE.MeshStandardMaterial({
      map: face.texture, alphaTest: 0.5, roughness: 1,
      emissive: 0xffffff, emissiveMap: face.texture, emissiveIntensity: 0.4,
    });
    mat.alphaToCoverage = true;
    const disc = new THREE.Mesh(g, mat);
    disc.name = 'face';
    disc.position.set(0, centerY - J.head.y, 0);
    bHead.add(disc);
  }

  // --- animación procedural
  let anim: HumanoidAnim = 'idle';
  const w: Record<HumanoidAnim, number> = { idle: 1, walk: 0, run: 0, jump: 0, fall: 0, wave: 0 };
  let speed = -1; // m/s real; -1 = velocidad típica
  let phase = Math.random() * Math.PI * 2;
  let t = Math.random() * 10;
  let lookUpW = 0, waveArmW = 0;
  let lookW = 0, lookYaw = 0, lookPitch = 0;
  const tmpV = new THREE.Vector3();
  bHead.rotation.order = 'YXZ'; bNeck.rotation.order = 'YXZ'; bChest.rotation.order = 'YXZ';
  const LEG = D.leg - D.ankle;
  const defaultSpeed = (run: boolean) => (run ? 4.2 * LEG : 1.7 * LEG);
  const gait = (v: number, run: boolean) => {
    const f = run ? 1.25 + 0.12 * (v / LEG) : 0.55 + 0.3 * (v / LEG); // ciclos por segundo
    const stride = v / Math.max(f, 0.1);
    const A = Math.asin(THREE.MathUtils.clamp(stride / (4 * LEG), 0.02, run ? 0.62 : 0.5));
    return { f, A };
  };

  const pIdle = (): Pose => {
    const p = zeroPose();
    // respiración (pecho y hombros), peso que pasa de un pie al otro y miradas cortas a los costados
    const b = Math.sin(t * 1.6);
    p.chestX = 0.025 * b; p.headX = -0.015 * b + 0.03 * Math.sin(t * 0.43 + 1);
    p.shY = 0.004 * D.H * (0.5 + 0.5 * b);
    p.headYaw = 0.2 * Math.sin(t * 0.37) * Math.sin(t * 0.13 + 0.7) + 0.06 * Math.sin(t * 1.1 + 2);
    p.headZ = 0.03 * Math.sin(t * 0.6);
    p.hipZ = 0.02 * Math.sin(t * 0.5); p.chestZ = -0.015 * Math.sin(t * 0.5);
    p.uaZ = [-0.1 - 0.02 * b, 0.1 + 0.02 * b]; p.faX = [0.18 + 0.03 * b, 0.18 + 0.03 * b];
    return p;
  };
  const pWalk = (run: boolean): Pose => {
    const p = zeroPose();
    const v = speed >= 0 ? speed : defaultSpeed(run);
    const { A } = gait(v, run);
    const s = Math.sin(phase), c = Math.cos(phase);
    const aL = A * s, aR = -A * s;
    p.ulX = [aL, aR];
    const knee = run ? 1.7 : 0.9;
    p.llX = [-knee * Math.max(0, c) ** 1.5 - (run ? 0.25 : 0.06), -knee * Math.max(0, -c) ** 1.5 - (run ? 0.25 : 0.06)];
    p.ftX = [-(p.ulX[0] + p.llX[0]) * 0.6, -(p.ulX[1] + p.llX[1]) * 0.6];
    const drop = LEG * (1 - Math.max(Math.cos(aL), Math.cos(aR)));
    p.hipY = -drop + (run ? 0.05 * LEG * Math.abs(c) - 0.06 * LEG : 0.012 * LEG * Math.abs(c));
    p.hipYaw = 0.12 * s * (run ? 1.3 : 1);
    p.chestYaw = -0.18 * s * (run ? 1.2 : 1);
    p.chestX = run ? -0.18 : -0.03;
    p.headX = run ? 0.12 : 0.02;
    const arm = ((run ? 1.1 : 0.7) * A) / 0.4;
    p.uaX = [-arm * s * 0.6, arm * s * 0.6];
    p.uaZ = [-0.1, 0.1];
    p.faX = run ? [1.5, 1.5] : [0.3 + 0.2 * Math.max(0, -s), 0.3 + 0.2 * Math.max(0, s)];
    return p;
  };
  const pJump = (): Pose => {
    const p = zeroPose();
    // salto feliz: rodillas arriba y brazos en alto (forma de "V"), no en T
    // (con vestido, rodillas un poco menos arriba: la pollera las tapa)
    p.ulX = look.dress ? [0.8, 0.45] : [1.05, 0.6]; p.llX = [-1.6, -1.1]; p.ftX = [0.45, 0.35];
    p.uaZ = [-2.55, 2.55]; p.uaX = [0.2, 0.2]; p.faZ = [-0.25, 0.25];
    p.chestX = 0.05; p.headX = 0.12;
    return p;
  };
  const pFall = (): Pose => {
    const p = zeroPose();
    const fl = Math.sin(t * 13) * 0.22;
    p.uaZ = [-2.15 - fl, 2.15 - fl]; p.faZ = [-0.35, 0.35];
    // piernas abiertas hacia afuera (nunca cruzadas), rodillas apenas flexionadas
    p.ulX = [0.35, 0.12]; p.ulZ = [-0.16, 0.16]; p.llX = [-0.75, -0.45]; p.ftX = [0.3, 0.25];
    p.headX = 0.15;
    return p;
  };
  const pWave = (): Pose => {
    const p = pIdle();
    const sw = Math.sin(t * 9), bob = Math.sin(t * 4.5);
    // brazo derecho levantado AL COSTADO (plano lateral): la mano nunca pasa delante de la cara
    p.uaZ[1] = 2.35 + 0.08 * bob; p.uaX[1] = 0.25;
    p.faZ[1] = 0.32 + 0.3 * sw; p.faX[1] = 0;
    // el cuerpo acompaña: rebote suave de rodillas, cadera y pecho que se balancean, cabeza ladeada
    p.hipY = -0.012 * LEG * (1 + bob); p.llX = [-0.08 * (1 + bob), -0.08 * (1 + bob)]; p.ulX = [0.04 * (1 + bob), 0.04 * (1 + bob)];
    p.ftX = [0.04 * (1 + bob), 0.04 * (1 + bob)];
    p.hipZ = 0.04 * bob; p.chestZ = -0.07 - 0.04 * bob; p.chestYaw = 0.08;
    p.headZ = -0.1 + 0.04 * bob; p.headX = 0.06; p.headYaw = 0;
    p.uaZ[0] = -0.22 - 0.05 * bob; p.faX[0] = 0.35;
    return p;
  };
  const poseOf = (s: HumanoidAnim) => (s === 'idle' ? pIdle() : s === 'walk' ? pWalk(false) : s === 'run' ? pWalk(true) : s === 'jump' ? pJump() : s === 'fall' ? pFall() : pWave());

  const acc = zeroPose();
  const apply = () => {
    clearPose(acc);
    let total = 0;
    for (const s of STATES) {
      if (w[s] < 0.002) continue;
      total += w[s];
      addPose(acc, poseOf(s), w[s]);
    }
    if (total > 0) scalePose(acc, 1 / total);
    // saludo con la mano encima de la animación (brazo derecho al costado, la mano se mueve)
    const wa = waveArmW * (1 - w.wave);
    if (wa > 0.002) {
      const sw = Math.sin(t * 9);
      acc.uaZ[1] += (2.35 - acc.uaZ[1]) * wa; acc.uaX[1] += (0.25 - acc.uaX[1]) * wa;
      acc.faZ[1] += (0.32 + 0.3 * sw - acc.faZ[1]) * wa; acc.faX[1] += (0 - acc.faX[1]) * wa;
    }
    const lu = lookUpW;
    // mirar a un punto: la cabeza gira más que el cuello y el pecho (tapa los giros del idle)
    const la = lookW, ly = lookYaw * la, lp = lookPitch * la;
    bHips.position.y = J.hips.y + acc.hipY;
    bHips.rotation.set(acc.hipX, acc.hipYaw, acc.hipZ);
    bChest.rotation.set(acc.chestX + 0.12 * lu, acc.chestYaw + 0.18 * ly, acc.chestZ);
    bNeck.rotation.set(acc.neckX + 0.3 * lu + 0.4 * lp, 0.32 * ly, 0);
    bHead.rotation.set(acc.headX + 0.45 * lu + 0.6 * lp, acc.headYaw * (1 - la) + 0.5 * ly, acc.headZ);
    for (const i of [0, 1]) bUA[i].position.y = J.sh[i].y - J.chest.y + acc.shY;
    if (bSkirt) bSkirt.rotation.x = 0.42 * Math.max(0, acc.ulX[0], acc.ulX[1]);
    for (const i of [0, 1]) {
      bUL[i].rotation.set(acc.ulX[i], 0, acc.ulZ[i]);
      bLL[i].rotation.set(acc.llX[i], 0, 0);
      bFt[i].rotation.set(acc.ftX[i], 0, 0);
      bUA[i].rotation.set(acc.uaX[i], 0, acc.uaZ[i]);
      bFA[i].rotation.set(acc.faX[i], 0, acc.faZ[i]);
    }
  };

  const rig: HumanoidRigEx = {
    root,
    look,
    hasPhoto: face.photo || !!head3,
    get topY() { return topY; },
    lookUp: 0,
    lookAt: null,
    waveArm: 0,
    setAnim(a: HumanoidAnim) { anim = a; },
    setSpeed(v: number) { speed = Math.max(0, v); },
    update(dt: number) {
      t += dt;
      const k = Math.min(1, dt * 8);
      for (const s of STATES) w[s] += ((s === anim ? 1 : 0) - w[s]) * k;
      if (anim === 'walk' || anim === 'run' || w.walk > 0.05 || w.run > 0.05) {
        const run = anim === 'run' || (anim !== 'walk' && w.run > w.walk);
        const v = speed >= 0 ? speed : defaultSpeed(run);
        phase += Math.PI * 2 * gait(v, run).f * dt;
      }
      lookUpW += (THREE.MathUtils.clamp(rig.lookUp, 0, 1) - lookUpW) * Math.min(1, dt * 4);
      waveArmW += (THREE.MathUtils.clamp(rig.waveArm, 0, 1) - waveArmW) * Math.min(1, dt * 5);
      // seguir con la cabeza el punto lookAt (si está muy atrás, no se tuerce: vuelve al frente)
      let wantW = 0;
      if (rig.lookAt) {
        tmpV.copy(rig.lookAt);
        root.worldToLocal(tmpV);
        const headY = topY - D.hs * 0.45;
        const yaw = Math.atan2(-tmpV.x, -tmpV.z), hz = Math.hypot(tmpV.x, tmpV.z);
        if (Math.abs(yaw) < 1.9 && hz > 0.2) {
          wantW = 1 - lookUpW;
          lookYaw += (THREE.MathUtils.clamp(yaw, -1.15, 1.15) - lookYaw) * Math.min(1, dt * 5);
          lookPitch += (THREE.MathUtils.clamp(Math.atan2(tmpV.y - headY, hz), -0.45, 0.35) - lookPitch) * Math.min(1, dt * 5);
        }
      }
      lookW += (wantW - lookW) * Math.min(1, dt * 3);
      apply();
    },
    setShadows(on: boolean) { body.castShadow = on; },
  };
  apply();
  return rig;
}
