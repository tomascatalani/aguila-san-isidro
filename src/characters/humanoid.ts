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
  // cabeza (alto sin pelo): caricatura, más grande en la nena (≈3.3 cabezas) que en adultos (≈5)
  const hs = (kid ? 0.29 : 0.195) * H * look.headScale;
  const ry = hs / 2, rx = ry * (kid ? 0.9 : look.photo ? 0.88 : 0.84), rz = ry * 0.92;
  const leg = (kid ? 0.33 : woman ? 0.46 : 0.45) * H; // cadera a piso
  const neck = (kid ? 0.015 : 0.03) * H;
  const torso = H - leg - neck - hs * 0.96;
  const chub = kid ? 1.18 : 1;
  return {
    H, hs, rx, ry, rz, leg, ankle: 0.045 * H, neck, torso,
    hipW: (kid ? 0.062 : woman ? 0.055 : 0.052) * H,
    shW: (kid ? 0.118 : woman ? 0.1 : 0.118) * H,
    upArm: (kid ? 0.15 : 0.17) * H, foreArm: (kid ? 0.13 : 0.155) * H, hand: (kid ? 0.03 : 0.026) * H,
    rThigh: (kid ? 0.05 : woman ? 0.042 : 0.043) * H, rShin: (kid ? 0.04 : 0.032) * H,
    rUpArm: (kid ? 0.033 : woman ? 0.026 : 0.03) * H * chub, rForeArm: (kid ? 0.029 : woman ? 0.022 : 0.025) * H * chub,
    rNeck: (kid ? 0.045 : 0.034) * H,
    waistR: (kid ? 0.115 : woman ? 0.085 : 0.095) * H, hipR: (kid ? 0.118 : woman ? 0.105 : 0.098) * H,
    chestR: (kid ? 0.12 : woman ? 0.1 : 0.118) * H, depth: kid ? 0.82 : 0.68,
    footL: (kid ? 0.13 : 0.14) * H,
  };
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
  ulX: number[]; ulZ: number[]; llX: number[]; ftX: number[]; uaX: number[]; uaZ: number[]; faX: number[]; faZ: number[];
}
const NUM_KEYS = ['hipY', 'hipX', 'hipZ', 'hipYaw', 'chestX', 'chestZ', 'chestYaw', 'neckX', 'headX', 'headZ'] as const;
const ARR_KEYS = ['ulX', 'ulZ', 'llX', 'ftX', 'uaX', 'uaZ', 'faX', 'faZ'] as const;
const zeroPose = (): Pose => ({
  hipY: 0, hipX: 0, hipZ: 0, hipYaw: 0, chestX: 0, chestZ: 0, chestYaw: 0, neckX: 0, headX: 0, headZ: 0,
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
  const pants = look.dress ? skin.clone() : new THREE.Color(look.pants);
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
  const bi = (b: THREE.Bone) => bones.indexOf(b);
  const rigid = (b: THREE.Bone) => (): Weights => [bi(b), bi(b), 0];
  const solid = (c: THREE.Color) => () => c;

  // --- malla
  const B = new Builder();
  // torso torneado (cadera -> cintura -> pecho -> hombros -> cuello), achatado adelante/atrás
  const yb = D.leg - 0.07 * D.H, yTop = D.leg + D.torso + D.neck * 0.3;
  const prof = new THREE.SplineCurve([
    new THREE.Vector2(0.0001, yb),
    new THREE.Vector2(D.hipR * 0.75, yb + 0.012 * D.H),
    new THREE.Vector2(D.hipR, D.leg),
    new THREE.Vector2(D.waistR, D.leg + 0.3 * D.torso),
    new THREE.Vector2(D.chestR, D.leg + 0.66 * D.torso),
    new THREE.Vector2(D.chestR * 0.93, D.leg + 0.86 * D.torso),
    new THREE.Vector2(D.rNeck * 1.6, D.leg + 0.98 * D.torso),
    new THREE.Vector2(0.0001, yTop),
  ]).getPoints(26);
  const torsoG = new THREE.LatheGeometry(prof, 20);
  torsoG.scale(1, 1, D.depth);
  torsoG.computeVertexNormals();
  mergeSeam(torsoG);
  const beltY = D.leg + 0.16 * D.torso;
  B.add(torsoG, M(), (p) => (p.y < beltY ? pants : shirt), (p) => {
    const t = THREE.MathUtils.smoothstep(p.y, D.leg + 0.22 * D.torso, D.leg + 0.5 * D.torso);
    return [bi(bHips), bi(bChest), t];
  });
  // cuello de la remera / vestido
  {
    const col = new THREE.TorusGeometry(D.rNeck * 1.35, D.rNeck * 0.26, 6, 18);
    col.rotateX(Math.PI / 2);
    col.scale(1, 1, 0.95);
    B.add(col, M().makeTranslation(0, D.leg + 0.965 * D.torso, 0), solid(look.dress ? new THREE.Color('#ffffff') : shirt.clone().multiplyScalar(0.78)), rigid(bChest));
  }
  if (look.dress) {
    // pollera acampanada hasta la rodilla + cinta en la cintura
    const yW = D.leg + 0.26 * D.torso, yHem = J.kn[0].y + 0.03 * D.H;
    // perfil de abajo hacia arriba (así las caras miran hacia afuera)
    const skirt = new THREE.LatheGeometry([
      new THREE.Vector2(D.hipR * 1.45, yHem + 0.01 * D.H),
      new THREE.Vector2(D.hipR * 1.62, yHem),
      new THREE.Vector2(D.hipR * 1.5, yHem + (D.leg - yHem) * 0.35),
      new THREE.Vector2(D.hipR * 1.18, D.leg),
      new THREE.Vector2(D.waistR * 1.03, yW),
    ], 22);
    skirt.scale(1, 1, D.depth * 1.15);
    skirt.computeVertexNormals();
    mergeSeam(skirt);
    B.add(skirt, M(), solid(shirt), rigid(bHips));
    const sash = new THREE.TorusGeometry(D.waistR * 1.04, 0.012 * D.H, 6, 22);
    sash.rotateX(Math.PI / 2);
    sash.scale(1, 1, D.depth);
    B.add(sash, M().makeTranslation(0, yW + 0.008 * D.H, 0), solid(new THREE.Color(look.dress.sash)), rigid(bHips));
  }
  // cuello
  B.add(capsule(D.rNeck, D.rNeck * 0.95, D.neck + D.ry * 0.5, 10), M().makeTranslation(0, J.neck.y - D.neck * 0.6, 0), solid(skin), (p) => {
    const t = THREE.MathUtils.smoothstep(p.y, J.neck.y, J.head.y);
    return [bi(bNeck), bi(bHead), t];
  });
  for (const i of [0, 1]) {
    // piernas
    const legCol = look.legs === 'shorts' ? skin : pants;
    const kneeT = (p: THREE.Vector3) => 1 - THREE.MathUtils.smoothstep(p.y, J.kn[i].y - D.rShin * 0.6, J.kn[i].y + D.rShin * 0.6);
    B.add(capsule(D.rThigh * 0.92, D.rThigh * 1.05, J.hp[i].y - J.kn[i].y), segMatrix(J.kn[i], J.hp[i]), solid(pants), rigid(bUL[i]));
    B.add(capsule(D.rShin * 0.85, D.rShin, J.kn[i].y - J.an[i].y), segMatrix(J.an[i], J.kn[i]),
      (p) => (p.y > J.kn[i].y - 0.02 * D.H ? pants : legCol), (p) => [bi(bUL[i]), bi(bLL[i]), kneeT(p)]);
    // zapatilla: elipsoide alargado hacia adelante (-Z), apoyado en y=0
    const fl = D.footL, fh = D.ankle * 1.25, fw = D.rShin * 1.25;
    B.add(new THREE.SphereGeometry(1, 14, 10), M().compose(V(J.an[i].x, fh * 0.62, -fl * 0.28), new THREE.Quaternion(), V(fw, fh * 0.6, fl * 0.55)), solid(shoes), rigid(bFt[i]));
    // suela de zapatilla (blanca; gris claro si la zapatilla ya es blanca)
    const sole = shoes.getHSL({ h: 0, s: 0, l: 0 }).l > 0.85 ? new THREE.Color('#ced4da') : new THREE.Color('#f1f3f5');
    B.add(new THREE.SphereGeometry(1, 14, 8), M().compose(V(J.an[i].x, fh * 0.2, -fl * 0.29), new THREE.Quaternion(), V(fw * 1.07, fh * 0.24, fl * 0.6)), solid(sole), rigid(bFt[i]));
    // brazos
    const sleeve = look.sleeves === 'long';
    const elbowT = (p: THREE.Vector3) => 1 - THREE.MathUtils.smoothstep(p.y, J.el[i].y - D.rUpArm * 0.6, J.el[i].y + D.rUpArm * 0.6);
    const cutY = J.sh[i].y - D.upArm * 0.5;
    B.add(capsule(D.rUpArm * 0.92, D.rUpArm * 1.05, D.upArm), segMatrix(J.el[i], J.sh[i]), (p) => (sleeve || p.y > cutY ? shirt : skin), rigid(bUA[i]));
    B.add(capsule(D.rForeArm * 0.85, D.rForeArm, D.foreArm), segMatrix(J.wr[i], J.el[i]),
      (p) => (sleeve && p.y > J.wr[i].y + 0.012 * D.H ? shirt : skin), (p) => [bi(bUA[i]), bi(bFA[i]), elbowT(p)]);
    if (!sleeve) {
      // manga corta: anillo un poco más ancho
      B.add(capsule(D.rUpArm * 1.16, D.rUpArm * 1.2, D.upArm * 0.42), segMatrix(V(J.sh[i].x, cutY, 0), J.sh[i]), solid(shirt), rigid(bUA[i]));
    }
    // mano tipo manopla (palma achatada) + pulgar hacia adelante
    const sx = i === 0 ? -1 : 1;
    B.add(new THREE.SphereGeometry(1, 12, 10), M().compose(V(J.wr[i].x, J.wr[i].y - D.hand * 0.85, 0), new THREE.Quaternion(), V(D.hand * 0.6, D.hand * 1.12, D.hand * 0.88)), solid(skin), rigid(bHand[i]));
    B.add(new THREE.SphereGeometry(1, 8, 6), M().compose(V(J.wr[i].x - sx * D.hand * 0.12, J.wr[i].y - D.hand * 0.55, -D.hand * 0.72),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.6, 0, sx * 0.2)), V(D.hand * 0.3, D.hand * 0.52, D.hand * 0.3)), solid(skin), rigid(bHand[i]));
    if (!sleeve) {
      // dobladillo de la manga
      const hem = new THREE.TorusGeometry(D.rUpArm * 1.18, D.rUpArm * 0.16, 5, 14);
      hem.rotateX(Math.PI / 2);
      B.add(hem, segMatrix(V(J.sh[i].x, cutY, 0), J.sh[i]), solid(shirt.clone().multiplyScalar(0.82)), rigid(bUA[i]));
    }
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
    const k = ((look.build === 'kid' ? 1.62 : 1.72) * D.ry) / h.faceHeight;
    const target = h.height * k;
    h.group.scale.setScalar(k);
    h.group.position.set(0, C.y - 0.93 * D.ry - J.head.y, -0.06 * D.ry);
    bHead.add(h.group);
    topY = C.y - 0.93 * D.ry + target;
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
  let lookUpW = 0;
  const L = D.leg - D.ankle;
  const defaultSpeed = (run: boolean) => (run ? 4.2 * L : 1.7 * L);
  const gait = (v: number, run: boolean) => {
    const f = run ? 1.25 + 0.12 * (v / L) : 0.55 + 0.3 * (v / L); // ciclos por segundo
    const stride = v / Math.max(f, 0.1);
    const A = Math.asin(THREE.MathUtils.clamp(stride / (4 * L), 0.02, run ? 0.62 : 0.5));
    return { f, A };
  };

  const pIdle = (): Pose => {
    const p = zeroPose();
    const b = Math.sin(t * 1.7);
    p.chestX = 0.02 * b; p.headX = -0.02 * b; p.headZ = 0.03 * Math.sin(t * 0.6);
    p.uaZ = [-0.1 - 0.02 * b, 0.1 + 0.02 * b]; p.faX = [0.18, 0.18];
    p.hipZ = 0.015 * Math.sin(t * 0.6);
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
    const drop = L * (1 - Math.max(Math.cos(aL), Math.cos(aR)));
    p.hipY = -drop + (run ? 0.05 * L * Math.abs(c) - 0.06 * L : 0.012 * L * Math.abs(c));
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
    p.ulX = [1.05, 0.6]; p.llX = [-1.6, -1.1]; p.ftX = [0.45, 0.35];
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
    const sw = Math.sin(t * 9);
    // brazo derecho levantado AL COSTADO (plano lateral): la mano nunca pasa delante de la cara
    p.uaZ[1] = 2.35; p.uaX[1] = 0.25;
    p.faZ[1] = 0.32 + 0.3 * sw; p.faX[1] = 0;
    p.chestZ = -0.05; p.headZ = -0.06;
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
    const lu = lookUpW;
    bHips.position.y = J.hips.y + acc.hipY;
    bHips.rotation.set(acc.hipX, acc.hipYaw, acc.hipZ);
    bChest.rotation.set(acc.chestX + 0.12 * lu, acc.chestYaw, acc.chestZ);
    bNeck.rotation.set(acc.neckX + 0.3 * lu, 0, 0);
    bHead.rotation.set(acc.headX + 0.45 * lu, 0, acc.headZ);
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
      apply();
    },
    setShadows(on: boolean) { body.castShadow = on; },
  };
  apply();
  return rig;
}
