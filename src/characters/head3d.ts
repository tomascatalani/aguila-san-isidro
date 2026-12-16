// Cabeza 3D con la cara real (public/faces/<id>.head.json + .head.jpg, generados por scripts/faces/cabezas_3d.py):
// - cara: malla del FaceMesh de MediaPipe (relieve real promediado de varias fotos), UV = su posición en la foto;
// - cráneo, mandíbula/nuca y orejas: procedurales y SOLDADOS al borde del óvalo (mismos vértices => normales
//   continuas; la textura se funde a piel lisa antes del borde => sin costura);
// - pelo 3D por persona (mirando sus fotos): casquete con volumen y mechones, melena, rodete, colita, mechones sueltos.
// Unidades del asset: distancia entre ojos = 1; x a la derecha de la foto, y arriba, z hacia adelante.
import * as THREE from 'three';

export interface HeadAsset {
  v: number[]; uv: number[]; idx: number[]; oval: number[];
  skin: [number, number, number]; hair: [number, number, number];
}

interface HairSpec {
  color: string;
  /** espesor base y volumen extra arriba (unidades de cabeza) */
  thick: number; volume: number;
  /** mechones: cantidad, relieve, barrido hacia atrás (rad), rulos (0..1) */
  locks: number; amp: number; sweep: number; curl: number;
  /** línea del pelo: cuánto baja sobre la frente (rad), costados y nuca (ángulo polar desde arriba) */
  front: number; side: number; back: number;
  /** melena que cae (unidades) y desde qué ángulo (|azimut|) empieza a caer, y cuánto se abre hacia afuera */
  fall: number; open: number; flare: number;
  /** raya: azimut (rad, 0 = centro) y marca */
  part: number | null;
  bun?: boolean; tuft?: string; strands?: boolean; beard?: boolean;
  /** patilla delante de la oreja: hasta qué ángulo polar baja */
  burn?: number;
}

// Mirando las fotos de cada uno (fotos-originales/<id>/):
const HAIR: Record<string, HairSpec> = {
  // pelo oscuro ondulado, con volumen arriba, peinado hacia atrás, hasta la nuca; barba corta
  tom: { color: '#2a201b', thick: 0.045, volume: 0.05, locks: 10, amp: 0.05, sweep: 0.3, curl: 0.3, front: -0.02, side: 1.62, back: 2.12, fall: 0, open: 2.2, flare: 0.05, part: null, beard: true, burn: 2.08 },
  // largo, lacio, negro, con raya al costado; cae por delante de los hombros
  barbara: { color: '#1b1413', thick: 0.07, volume: 0.1, locks: 16, amp: 0.035, sweep: 0.1, curl: 0, front: -0.04, side: 1.62, back: 1.75, fall: 3.6, open: 1.0, flare: 0.22, part: 0.35 },
  // castaño ondulado, recogido en un rodete flojo, raya al medio y mechones sueltos al costado de la cara
  giuli: { color: '#463328', thick: 0.05, volume: 0.08, locks: 12, amp: 0.09, sweep: 0.5, curl: 0.4, front: -0.05, side: 1.45, back: 2.25, fall: 0, open: 2, flare: 0, part: 0, bun: true, strands: true, burn: 1.82 },
  // castaño oscuro por los hombros, raya al costado y colita arriba con gomita rosa
  nena: { color: '#45301f', thick: 0.07, volume: 0.08, locks: 13, amp: 0.05, sweep: 0.2, curl: 0.15, front: -0.06, side: 1.6, back: 1.8, fall: 1.25, open: 1.0, flare: 0.14, part: 0.3, tuft: '#ff5fa2' },
};

const assetCache = new Map<string, Promise<{ data: HeadAsset; tex: THREE.Texture } | null>>();

export function loadHeadAsset(id: string): Promise<{ data: HeadAsset; tex: THREE.Texture } | null> {
  let p = assetCache.get(id);
  if (!p) {
    const base = `${import.meta.env.BASE_URL}faces/${id}.head`;
    p = (async () => {
      try {
        const r = await fetch(`${base}.json`);
        if (!r.ok) return null;
        const data = (await r.json()) as HeadAsset;
        const tex = await new THREE.TextureLoader().loadAsync(`${base}.jpg`);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return { data, tex };
      } catch {
        return null;
      }
    })();
    assetCache.set(id, p);
  }
  return p;
}

/** cuánto se aplanan las normales de la cara (0 = geometría pura, 1 = elipsoide liso) */
const FACE_SMOOTH = 0.72;

const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Elipsoide del cráneo (abajo más corto: mandíbula), derivado de la cara. */
class Skull {
  c = new THREE.Vector3();
  rx = 1; ryUp = 1; ryDn = 1; rz = 1;
  // arriba la bóveda es un poco más ancha (redonda, no "huevo" en punta)
  private wx(ey: number) { return 1 + 0.12 * Math.max(0, ey) * (1 - 0.5 * Math.max(0, ey)); }
  toE(p: THREE.Vector3) {
    const y = p.y - this.c.y;
    const ey = y / (y >= 0 ? this.ryUp : this.ryDn), w = this.wx(ey);
    return new THREE.Vector3((p.x - this.c.x) / (this.rx * w), ey, (p.z - this.c.z) / (this.rz * w));
  }
  fromE(e: THREE.Vector3) {
    const w = this.wx(e.y);
    return new THREE.Vector3(this.c.x + e.x * this.rx * w, this.c.y + e.y * (e.y >= 0 ? this.ryUp : this.ryDn), this.c.z + e.z * this.rz * w);
  }
  /** punto de la superficie en ángulos (theta polar desde arriba, phi azimut; phi=0 adelante +z) */
  at(theta: number, phi: number, r = 1) {
    return this.fromE(new THREE.Vector3(Math.sin(theta) * Math.sin(phi) * r, Math.cos(theta) * r, Math.sin(theta) * Math.cos(phi) * r));
  }
}

function slerpDir(a: THREE.Vector3, b: THREE.Vector3, t: number) {
  const d = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  const w = Math.acos(d);
  if (w < 1e-4) return a.clone();
  const s = Math.sin(w);
  return a.clone().multiplyScalar(Math.sin((1 - t) * w) / s).add(b.clone().multiplyScalar(Math.sin(t * w) / s));
}

export interface Head3D {
  group: THREE.Group;
  /** altura de la coronilla sobre el mentón (m) */
  height: number;
  /** alto de la cara (mentón a frente) */
  faceHeight: number;
  skin: THREE.Color;
  /** material de piel del cráneo/orejas (para el cuello: mismo tono que la cabeza) */
  skinMat: THREE.Material;
  triangles: number;
}

/**
 * Arma la cabeza. `scale` = metros por unidad (distancia entre ojos). El grupo queda con el mentón en y=0,
 * centrado en x, mirando a -Z (como el rig).
 */
export function buildHead3D(id: string, asset: { data: HeadAsset; tex: THREE.Texture }, scale: number, castShadow: boolean): Head3D {
  const { data, tex } = asset;
  const nF = data.v.length / 3;
  const P: THREE.Vector3[] = [];
  for (let i = 0; i < nF; i++) P.push(new THREE.Vector3(data.v[i * 3], data.v[i * 3 + 1], data.v[i * 3 + 2]));
  const oval = data.oval.map((i) => P[i]);

  // ---- cráneo derivado de la cara (un poco más grande que lo real: muñeco cabezón simpático)
  const S = new Skull();
  let halfW = 0;
  for (const p of oval) halfW = Math.max(halfW, Math.abs(p.x));
  const topY = P[10].y, chinY = P[152].y;
  const fh = topY - chinY;
  S.c.set(0, chinY + 0.56 * fh, 0);
  S.rx = halfW * 1.02;
  S.ryUp = topY - S.c.y + 0.27 * fh;
  S.ryDn = (S.c.y - chinY) * 0.93;
  S.rz = S.rx * 1.25;
  const ey = (P[10].y - S.c.y) / S.ryUp;
  S.c.z = P[10].z - S.rz * Math.sqrt(Math.max(0.05, 1 - ey * ey)) * 0.98;

  // ---- geometría: cara (grupo 0, con textura) + cráneo y orejas (grupo 1, piel lisa) con vértices compartidos
  const pos: number[] = [...data.v];
  const uv: number[] = [...data.uv];
  const faceIdx = [...data.idx];
  const skullIdx: number[] = [];
  const push = (p: THREE.Vector3) => { pos.push(p.x, p.y, p.z); uv.push(0.01, 0.99); return pos.length / 3 - 1; };
  const K = 7;
  const pole = new THREE.Vector3(0, 0.08, -1).normalize();
  const rings: number[][] = [data.oval.slice()];
  for (let k = 1; k < K; k++) {
    const t = k / K;
    const ring: number[] = [];
    for (const p of oval) {
      const e = S.toE(p);
      const len = e.length();
      const d = slerpDir(e.clone().divideScalar(len), pole, t);
      const r = len + (1 - len) * sstep(0, 0.4, t);
      ring.push(push(S.fromE(d.multiplyScalar(r))));
    }
    rings.push(ring);
  }
  const poleI = push(S.fromE(pole));
  const n = oval.length;
  for (let k = 0; k < rings.length; k++) {
    const a = rings[k], b = rings[k + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (b) skullIdx.push(a[i], b[i], b[j], a[i], b[j], a[j]);
      else skullIdx.push(a[i], poleI, a[j]);
    }
  }
  // orientación: que el cráneo mire hacia afuera
  {
    const i0 = skullIdx[0], i1 = skullIdx[1], i2 = skullIdx[2];
    const v = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const nn = v(i1).sub(v(i0)).cross(v(i2).sub(v(i0)));
    const out = v(i0).sub(S.c);
    if (nn.dot(out) < 0) for (let i = 0; i < skullIdx.length; i += 3) { const t = skullIdx[i + 1]; skullIdx[i + 1] = skullIdx[i + 2]; skullIdx[i + 2] = t; }
  }
  // orejas: elipsoides achatados a los costados, a la altura de los ojos/nariz
  const earIdx: number[] = [];
  const spec0 = HAIR[id] ?? HAIR.tom;
  // con pelo largo/suelto que tapa las orejas, no hacen falta (asomaban como manchas claras)
  if (spec0.fall <= 0.5) for (const s of [-1, 1]) {
    const g = new THREE.SphereGeometry(1, 9, 6);
    {
      // oreja con forma: más ancha arriba, lóbulo abajo y la cara de afuera hundida (concha) con borde
      const ep = g.getAttribute('position');
      for (let i = 0; i < ep.count; i++) {
        let x = ep.getX(i), y = ep.getY(i), z = ep.getZ(i);
        if (y > 0) z *= 1.12; else z *= 0.85 + 0.15 * (1 + y);
        const rr = Math.hypot(y * 0.9, z);
        if (s * x > 0 && rr < 0.78) x *= 1 - 1.5 * (1 - rr / 0.78);
        ep.setXYZ(i, x, y, z);
      }
    }
    const ec = S.at(Math.PI / 2 + 0.12, s * (Math.PI / 2 + 0.12), 0.97);
    const m = new THREE.Matrix4().compose(ec, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s * 0.35, s * -0.1)), new THREE.Vector3(0.17, 0.42, 0.3));
    g.applyMatrix4(m);
    const base = pos.length / 3;
    const gp = g.getAttribute('position');
    for (let i = 0; i < gp.count; i++) { pos.push(gp.getX(i), gp.getY(i), gp.getZ(i)); uv.push(0.01, 0.99); }
    const gi = g.getIndex()!;
    for (let i = 0; i < gi.count; i++) earIdx.push(base + gi.getX(i));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex([...faceIdx, ...skullIdx, ...earIdx]);
  geo.addGroup(0, faceIdx.length, 0);
  geo.addGroup(faceIdx.length, skullIdx.length + earIdx.length, 1);
  geo.computeVertexNormals();
  // la foto ya trae sus sombras (nariz, cuencas): suavizar las normales de la cara hacia las del elipsoide
  // evita la sombra "doble" que ensucia la piel, y conserva el volumen general de la cabeza
  {
    const nrm = geo.getAttribute('normal');
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < nF; i++) {
      v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const e = S.toE(v);
      const en = new THREE.Vector3(e.x / S.rx, e.y / (e.y >= 0 ? S.ryUp : S.ryDn), e.z / S.rz).normalize();
      n.fromBufferAttribute(nrm, i).lerp(en, FACE_SMOOTH).normalize();
      nrm.setXYZ(i, n.x, n.y, n.z);
    }
  }

  // barba "fundida": los primeros anillos del cráneo bajo la nariz toman el color del borde de la foto
  // (la barba real de esa zona) y se desvanecen hacia la piel; sin placa 3D separada
  const vcol = new Float32Array(pos.length).fill(1);
  const spec1 = HAIR[id] ?? HAIR.tom;
  if (spec1.beard && (tex.image as { width?: number })?.width) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g2 = cv.getContext('2d', { willReadFrequently: true })!;
    g2.drawImage(tex.image as CanvasImageSource, 0, 0, 128, 128);
    const px = g2.getImageData(0, 0, 128, 128).data;
    const skinLin = new THREE.Color().setRGB(data.skin[0] / 255, data.skin[1] / 255, data.skin[2] / 255, THREE.SRGBColorSpace);
    const lowY = P[2].y; // debajo de la nariz
    const arc = data.oval.map((_, i) => i).filter((i) => oval[i].y < lowY);
    const c = new THREE.Color();
    arc.forEach((i, ai) => {
      const vi = data.oval[i];
      const u = data.uv[vi * 2], v = data.uv[vi * 2 + 1];
      const x = Math.min(127, Math.max(0, Math.round(u * 127))), y = Math.min(127, Math.max(0, Math.round((1 - v) * 127)));
      const o = (y * 128 + x) * 4;
      c.setRGB(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255, THREE.SRGBColorSpace);
      const edge = sstep(0, 0.3, Math.min(ai, arc.length - 1 - ai) / Math.max(1, arc.length / 2));
      const ratio = [c.r / skinLin.r, c.g / skinLin.g, c.b / skinLin.b].map((q) => Math.min(1.1, q));
      [0.95, 0.75, 0.4, 0.12].forEach((wk, k) => {
        const ri = rings[k + 1]?.[i];
        if (ri === undefined) return;
        const w = wk * edge;
        for (let ch = 0; ch < 3; ch++) vcol[ri * 3 + ch] = 1 + (ratio[ch] - 1) * w;
      });
    });
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(vcol, 3));

  const skin = new THREE.Color().setRGB(data.skin[0] / 255, data.skin[1] / 255, data.skin[2] / 255, THREE.SRGBColorSpace);
  // piel con sombreado suave; un poco de emisivo para que no se ensucie a la sombra (la foto ya trae luz)
  // sheen cálido = un toque de luz de borde (rim) para que la piel no se vea plástica
  const rim = { sheen: 0.45, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffd9c2') };
  const faceMat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.78, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.24, ...rim });
  const skinMat = new THREE.MeshPhysicalMaterial({ color: skin, vertexColors: true, roughness: 0.8, emissive: skin, emissiveIntensity: 0.06, ...rim });
  const head = new THREE.Mesh(geo, [faceMat, skinMat]);
  head.name = 'head3d';
  head.castShadow = castShadow;

  const spec = HAIR[id] ?? HAIR.tom;
  const hair = buildHair(S, spec, P);
  hair.castShadow = castShadow;
  const inner = new THREE.Group();
  inner.add(head, hair);
  inner.rotation.y = Math.PI; // el asset mira a +z; el rig a -z
  inner.position.set(0, -chinY * scale, 0);
  inner.scale.setScalar(scale);
  inner.position.z = 0;
  const group = new THREE.Group();
  group.name = `head3d-${id}`;
  group.add(inner);
  // centro del cráneo en z=0 del grupo (gira sobre el cuello y no "cuelga" la cara adelante)
  inner.position.z = S.c.z * scale;
  const tris = (geo.getIndex()!.count + (hair.geometry.getIndex()?.count ?? 0)) / 3;
  return { group, height: (S.c.y + S.ryUp - chinY) * scale, faceHeight: fh * scale, skin, skinMat, triangles: tris };
}

// ---------------------------------------------------------------- pelo
function buildHair(S: Skull, h: HairSpec, P: THREE.Vector3[]): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const base = new THREE.Color(h.color);
  const NA = 28, NT = 7, NC = h.fall > 0 ? 6 : 0;
  // línea del pelo adelante: un poco por debajo del punto más alto de la frente (tapa el borde de la foto)
  const e10 = S.toE(P[10]).normalize();
  const thFront = Math.acos(THREE.MathUtils.clamp(e10.y, -1, 1)) + h.front;
  const ears = h.fall <= 0.5;
  const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 4)); // meseta suave
  const thEnd = (phi: number) => {
    const a = Math.abs(phi) / Math.PI; // 0 adelante, 0.5 costado, 1 atrás
    // frente -> sien -> costado; detrás de la oreja ya baja hasta la nuca (sin parche de piel)
    let fs = a < 0.5 ? thFront + (h.side - thFront) * sstep(0.18, 0.45, a) : h.side + (h.back - h.side) * sstep(0.5, 0.6, a);
    if (ears) {
      fs += ((h.burn ?? h.side + 0.12) - fs) * bump(a, 0.465, 0.03); // patilla
      fs -= Math.max(0, fs - 1.45) * bump(a, 0.54, 0.05); // arco justo sobre la oreja
    }
    // línea del pelo irregular y suave (no un corte recto)
    return fs + (0.02 * Math.sin(phi * h.locks * 0.5 + 1.3) * sstep(0.2, 0.5, a) + 0.018 * Math.sin(phi * 7.3 + 0.5) + 0.008 * Math.sin(phi * 13.1)) * (0.35 + 0.65 * sstep(0.1, 0.3, a));
  };
  const lockAt = (phi: number, th: number) => {
    const ph = phi * h.locks + th * h.sweep * 6 + (h.curl > 0 ? Math.sin(th * 9 + phi * 3) * h.curl * 1.5 : 0);
    return 0.5 + 0.5 * Math.cos(ph);
  };
  const thickAt = (phi: number, th: number, te = thEnd(phi)) => {
    // volumen en meseta (redondeado, no en punta) más cargado adelante
    let t = h.thick + h.volume * sstep(1.75, 0.6, th) * (0.75 + 0.25 * Math.cos(phi));
    t += h.amp * lockAt(phi, th);
    if (h.part !== null && th < 1.1) t *= 1 - 0.55 * Math.exp(-(((phi - h.part) / 0.09) ** 2)) * (1 - th / 1.1);
    // se afina hacia el borde: apoya en la piel (sin labio de casco)
    return t * (0.15 + 0.85 * sstep(te, te - 0.25, th));
  };
  const grid: number[][] = [];
  const colorFor = (l: number, dark: number) => {
    const c = base.clone().multiplyScalar(0.78 + 0.42 * l);
    c.lerp(new THREE.Color(0, 0, 0), dark);
    return c;
  };
  for (let a = 0; a <= NA; a++) {
    const phi = -Math.PI + (a / NA) * Math.PI * 2;
    const te = thEnd(phi);
    const row: number[] = [];
    let last = new THREE.Vector3();
    for (let k = 0; k <= NT; k++) {
      const th = (k / NT) * te;
      const r = 1 + thickAt(phi, th, te);
      const p = S.at(th, phi, r);
      pos.push(p.x, p.y, p.z);
      const c = colorFor(lockAt(phi, th), NC && h.fall * sstep(h.open, h.open + 0.55, Math.abs(phi)) > 0.05 ? 0 : 0.22 * sstep(te - 0.3, te, th));
      col.push(c.r, c.g, c.b);
      row.push(pos.length / 3 - 1);
      last = p;
    }
    // melena: cae desde el borde, solo fuera del sector de la cara
    if (NC) {
      const L = h.fall * sstep(h.open, h.open + 0.55, Math.abs(phi));
      const out = new THREE.Vector3(last.x - S.c.x, 0, last.z - S.c.z).normalize();
      for (let j = 1; j <= NC; j++) {
        const t = j / NC;
        const tipJag = 1 + 0.03 * Math.sin(phi * h.locks + 0.7) * t;
        const wave = h.amp * 1.4 * lockAt(phi, 1.6 + t);
        const p = last.clone().addScaledVector(out, (h.flare * t ** 0.7 + wave) * (L > 0 ? 1 : 0));
        p.y -= L * t * tipJag;
        pos.push(p.x, p.y, p.z);
        const c = colorFor(lockAt(phi, 1.6 + t * 2), 0.12 * t);
        col.push(c.r, c.g, c.b);
        row.push(pos.length / 3 - 1);
      }
    }
    grid.push(row);
  }
  for (let a = 0; a < NA; a++) {
    const A = grid[a], B = grid[a + 1];
    for (let k = 0; k < A.length - 1; k++) idx.push(A[k], A[k + 1], B[k + 1], A[k], B[k + 1], B[k]);
  }
  // capas: tiras de mechones sobre el casquete (de la coronilla al borde), un poco levantadas y de otro tono
  {
    const NR = 8, SEG = 6;
    for (let i = 0; i < NR; i++) {
      const phi0 = -Math.PI + ((i + 0.5) / NR) * Math.PI * 2 + 0.13 * Math.sin(i * 2.7);
      const te = thEnd(phi0);
      if (te < 0.5) continue;
      const w = 0.11 + 0.04 * Math.sin(i * 1.9);
      const tone = 0.92 + 0.3 * ((i * 7) % 3) / 2;
      const b0 = pos.length / 3;
      for (let k = 0; k <= SEG; k++) {
        const t = k / SEG;
        const th = 0.18 + t * (te - 0.22);
        const phi = phi0 + h.sweep * 0.25 * Math.sin(t * 2.2) + h.curl * 0.12 * Math.sin(t * 6 + i);
        const ww = w * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.15)));
        const r = 1 + thickAt(phi, th, te) + 0.03 * (1 - t * 0.7);
        for (const sgn of [-1, 1]) {
          const p = S.at(th, phi + (sgn * ww) / Math.max(0.35, Math.sin(th)), r);
          pos.push(p.x, p.y, p.z);
          const c = base.clone().multiplyScalar(tone * (0.85 + 0.25 * (1 - t)));
          col.push(c.r, c.g, c.b);
        }
      }
      for (let k = 0; k < SEG; k++) {
        const a0 = b0 + k * 2;
        idx.push(a0, a0 + 2, a0 + 3, a0, a0 + 3, a0 + 1);
      }
    }
  }
  // borde: mechones cortos y finos (triángulos) que caen sobre la frente, la sien y la nuca: rompen el corte
  // recto de "casco" y apoyan el pelo en la piel
  {
    const NL = 56;
    for (let i = 0; i < NL; i++) {
      const phi = -Math.PI + ((i + 0.5) / NL) * Math.PI * 2 + 0.05 * Math.sin(i * 3.1);
      if (NC && Math.abs(phi) > h.open - 0.05) continue; // dentro de la melena ya hay mechones
      const te = thEnd(phi);
      const front = 1 - sstep(0.15, 0.35, Math.abs(phi) / Math.PI);
      const len = (0.03 + 0.085 * (0.5 + 0.5 * Math.sin(i * 2.3)) * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(i * 0.9 + 1)))) * (1 - 0.5 * front);
      const tw = (0.038 + 0.014 * Math.sin(i * 1.7)) / Math.max(0.35, Math.sin(te));
      const lean = 0.05 * Math.sin(i * 4.1) + (h.part !== null ? 0.07 * Math.sign(phi - h.part) * front : 0);
      const th0 = te - 0.07, r0 = 1 + thickAt(phi, th0, te) * 0.8 + 0.004;
      const b0 = pos.length / 3;
      const pts = [
        S.at(th0, phi - tw, r0), S.at(th0, phi + tw, r0),
        S.at(te + len * 0.5, phi + lean * 0.5 - tw * 0.55, 1.022), S.at(te + len * 0.5, phi + lean * 0.5 + tw * 0.55, 1.022),
        S.at(te + len, phi + lean, 1.014),
      ];
      const tone = 0.9 + 0.2 * (0.5 + 0.5 * Math.sin(i * 5.3));
      pts.forEach((p, j) => {
        pos.push(p.x, p.y, p.z);
        const c = base.clone().multiplyScalar(tone * (j < 2 ? 0.85 : j < 4 ? 0.95 : 1.05));
        col.push(c.r, c.g, c.b);
      });
      idx.push(b0, b0 + 1, b0 + 3, b0, b0 + 3, b0 + 2, b0 + 2, b0 + 3, b0 + 4);
    }
  }
  // rodete, colita, mechones sueltos: elipsoides con bultos
  const blob = (c: THREE.Vector3, r: THREE.Vector3, lumps: number, color: THREE.Color, rot = new THREE.Euler()) => {
    const g = new THREE.SphereGeometry(1, 8, 6);
    const gp = g.getAttribute('position');
    const b0 = pos.length / 3;
    const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(rot), r);
    const v = new THREE.Vector3();
    for (let i = 0; i < gp.count; i++) {
      v.set(gp.getX(i), gp.getY(i), gp.getZ(i));
      const l = 0.5 + 0.5 * Math.sin(Math.atan2(v.z, v.x) * lumps + v.y * 4);
      v.multiplyScalar(1 + 0.12 * l * (lumps > 0 ? 1 : 0)).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      const cc = color.clone().multiplyScalar(0.8 + 0.35 * l);
      col.push(cc.r, cc.g, cc.b);
    }
    const gi = g.getIndex()!;
    for (let i = 0; i < gi.count; i++) idx.push(b0 + gi.getX(i));
  };
  if (h.bun) blob(S.at(0.62, Math.PI, 1.1), new THREE.Vector3(0.66, 0.6, 0.55), 5, base);
  if (h.tuft) {
    blob(S.at(0.35, Math.PI * 0.85, 1.12), new THREE.Vector3(0.28, 0.42, 0.28), 4, base, new THREE.Euler(-0.5, 0, 0));
    const tie = new THREE.Color(h.tuft);
    blob(S.at(0.4, Math.PI * 0.85, 1.1), new THREE.Vector3(0.24, 0.11, 0.24), 6, tie, new THREE.Euler(-0.5, 0, 0));
  }
  if (h.strands) {
    for (const s of [-1, 1]) {
      // mechón suelto que baja por la sien hasta la mejilla
      const top = S.at(1.2, s * 1.36, 1.05), bot = S.at(1.86, s * 1.46, 1.03);
      const curve = new THREE.CatmullRomCurve3([top, top.clone().lerp(bot, 0.5).add(new THREE.Vector3(s * 0.05, 0, 0.03)), bot]);
      const SEG = 8, RAD = 5;
      const g = new THREE.TubeGeometry(curve, SEG, 0.04, RAD, false);
      const gp = g.getAttribute('position');
      const b0 = pos.length / 3;
      const lc = base.clone().lerp(new THREE.Color('#c9a27e'), 0.2);
      const c0 = new THREE.Vector3(), v = new THREE.Vector3();
      for (let i = 0; i < gp.count; i++) {
        // afinado hacia la punta (un mechón fino, no una patilla)
        const t = Math.floor(i / (RAD + 1)) / SEG;
        curve.getPoint(t, c0);
        v.fromBufferAttribute(gp, i).sub(c0).multiplyScalar(1 - 0.75 * t).add(c0);
        pos.push(v.x, v.y, v.z); col.push(lc.r, lc.g, lc.b);
      }
      const gi = g.getIndex()!;
      for (let i = 0; i < gi.count; i++) idx.push(b0 + gi.getX(i));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // brillo sutil de pelo (sheen) en vez de plástico
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide,
    sheen: 0.7, sheenRoughness: 0.35, sheenColor: base.clone().lerp(new THREE.Color('#ffffff'), 0.35) });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'hair3d';
  return m;
}
