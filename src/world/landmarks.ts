// Hitos con modelo propio: Catedral de San Isidro (neogótica, aguja de ~68 m) y veleros en el puerto.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rosetteTexture } from './textures';

export interface CathedralResult { group: THREE.Group; solids: { ring: number[]; top: number }[]; front: { x: number; z: number }; }

/** Rectángulo de área mínima alineado a algún lado del polígono. */
function minRect(ring: number[]) {
  const n = ring.length / 2;
  let best = { area: Infinity, cx: 0, cz: 0, ux: 1, uz: 0, L: 0, W: 0 };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    let ux = ring[j * 2] - ring[i * 2], uz = ring[j * 2 + 1] - ring[i * 2 + 1];
    const l = Math.hypot(ux, uz); if (l < 1) continue; ux /= l; uz /= l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = ring[k * 2], z = ring[k * 2 + 1];
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (area < best.area) {
      const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
      let r = { area, cx: am * ux - bm * uz, cz: am * uz + bm * ux, ux, uz, L: a1 - a0, W: b1 - b0 };
      if (r.W > r.L) r = { ...r, ux: -uz, uz: ux, L: r.W, W: r.L };
      best = r;
    }
  }
  return best;
}

export function buildCathedral(ring: number[] | null, fallback: { x: number; z: number }, towardX: number, towardZ: number,
  ground: (x: number, z: number) => number, quality: 'low' | 'high'): CathedralResult {
  let r = ring && ring.length >= 8 ? minRect(ring) : { cx: fallback.x, cz: fallback.z, ux: 0, uz: -1, L: 62, W: 26, area: 0 };
  if (r.L < 35) r = { ...r, L: 55 }; if (r.W < 16) r = { ...r, W: 22 };
  // la fachada (torre) mira hacia la plaza
  if ((towardX - r.cx) * r.ux + (towardZ - r.cz) * r.uz < 0) r = { ...r, ux: -r.ux, uz: -r.uz };
  const { cx, cz, L, W } = r;
  const g = new THREE.Group();
  g.name = 'catedral';
  const y0 = ground(cx, cz);
  g.position.set(cx, y0, cz);
  g.rotation.y = Math.atan2(-r.uz, r.ux); // eje local +X = hacia la fachada
  const stone = new THREE.MeshStandardMaterial({ color: '#d7b3a0', roughness: 0.85 });
  const stone2 = new THREE.MeshStandardMaterial({ color: '#c99c86', roughness: 0.9 });
  const slate = new THREE.MeshStandardMaterial({ color: '#4c5661', roughness: 0.55, metalness: 0.15 });
  const glass = new THREE.MeshStandardMaterial({ color: '#25304a', roughness: 0.25, metalness: 0.3 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  };
  const towerW = Math.min(11, W * 0.42);
  const naveL = L - towerW * 0.5, naveW = W * 0.46, naveH = 21, aisleW = (W - naveW) / 2, aisleH = 12;
  const nx0 = -L / 2 + W * 0.22; // deja lugar al ábside
  const naveLen = L / 2 - towerW - nx0;
  const naveCx = nx0 + naveLen / 2;
  // nave central
  add(new THREE.BoxGeometry(naveLen, naveH + 2, naveW), stone, naveCx, (naveH + 2) / 2 - 2, 0);
  // techo a dos aguas empinado
  const roofShape = new THREE.Shape([new THREE.Vector2(-naveW / 2 - 0.6, 0), new THREE.Vector2(naveW / 2 + 0.6, 0), new THREE.Vector2(0, naveW * 0.75)]);
  const roof = new THREE.ExtrudeGeometry(roofShape, { depth: naveLen, bevelEnabled: false });
  roof.rotateY(Math.PI / 2); roof.translate(nx0, 0, 0);
  add(roof, slate, 0, naveH, 0);
  // naves laterales con techo a un agua
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(naveLen, aisleH + 2, aisleW), stone2, naveCx, aisleH / 2 - 1, s * (naveW / 2 + aisleW / 2));
    const lean = new THREE.BoxGeometry(naveLen, 0.5, aisleW * 1.2);
    const m = add(lean, slate, naveCx, aisleH + aisleW * 0.25, s * (naveW / 2 + aisleW / 2));
    m.rotation.x = s * 0.45;
    // contrafuertes y ventanas ojivales
    for (let x = nx0 + 4; x < nx0 + naveLen - 2; x += 6) {
      add(new THREE.BoxGeometry(1.2, aisleH + 1, 1.6), stone, x, (aisleH + 1) / 2 - 1, s * (W / 2 + 0.5));
      add(new THREE.BoxGeometry(1.6, 5, 0.2), glass, x + 3, 6.5, s * (W / 2 + 0.05));
      add(new THREE.BoxGeometry(1.4, 6, 0.2), glass, x + 3, aisleH + 4.5, s * (naveW / 2 + 0.05));
      // arbotante
      if (quality === 'high') { const fb = add(new THREE.BoxGeometry(0.8, 0.8, aisleW + 1), stone, x, aisleH + 4, s * (naveW / 2 + aisleW / 2)); fb.rotation.x = -s * 0.5; }
    }
  }
  // ábside poligonal
  const apse = new THREE.CylinderGeometry(naveW / 2 + 2, naveW / 2 + 2, naveH - 3, 10, 1, false, 0, Math.PI);
  add(apse, stone, nx0, (naveH - 3) / 2, 0, Math.PI);
  const apseRoof = new THREE.ConeGeometry(naveW / 2 + 2.6, 9, 10, 1, false, 0, Math.PI);
  add(apseRoof, slate, nx0, naveH - 3 + 4.5, 0, Math.PI);
  // fachada + torre central con aguja
  const fx = L / 2 - towerW / 2;
  add(new THREE.BoxGeometry(towerW * 0.9, naveH + 4, W * 0.95), stone, fx - towerW * 0.15, (naveH + 4) / 2 - 1, 0);
  const towerH = 42;
  add(new THREE.BoxGeometry(towerW, towerH, towerW), stone, fx, towerH / 2 - 1, 0);
  // pináculos en esquinas
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    add(new THREE.BoxGeometry(1.4, towerH + 3, 1.4), stone2, fx + a * towerW / 2, (towerH + 3) / 2 - 1, b * towerW / 2);
    add(new THREE.ConeGeometry(1.1, 6, 4), slate, fx + a * towerW / 2, towerH + 5, b * towerW / 2, Math.PI / 4);
  }
  // portal y rosetón
  const ros = new THREE.Mesh(new THREE.CircleGeometry(3.4, 24), new THREE.MeshStandardMaterial({ map: rosetteTexture(), roughness: 0.4 }));
  ros.position.set(fx + towerW / 2 + 0.08, 20, 0); ros.rotation.y = Math.PI / 2; g.add(ros);
  const door = new THREE.Shape([new THREE.Vector2(-2.2, 0), new THREE.Vector2(2.2, 0), new THREE.Vector2(2.2, 6), new THREE.Vector2(0, 9.5), new THREE.Vector2(-2.2, 6)]);
  const dm = new THREE.Mesh(new THREE.ShapeGeometry(door), new THREE.MeshStandardMaterial({ color: '#3a2a20', roughness: 0.8 }));
  dm.position.set(fx + towerW / 2 + 0.08, 0, 0); dm.rotation.y = Math.PI / 2; g.add(dm);
  for (const s of [-1, 1]) {
    const lancet = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.8, 0), new THREE.Vector2(0.8, 0), new THREE.Vector2(0.8, 5), new THREE.Vector2(0, 7), new THREE.Vector2(-0.8, 5)])), glass);
    lancet.position.set(fx + towerW / 2 + 0.08, 29, s * 2.3); lancet.rotation.y = Math.PI / 2; g.add(lancet);
  }
  // campanario octogonal + aguja
  add(new THREE.CylinderGeometry(towerW * 0.42, towerW * 0.46, 9, 8), stone2, fx, towerH + 3.5, 0, Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    add(new THREE.BoxGeometry(0.15, 5, 1.6), glass, fx + Math.cos(a) * towerW * 0.44, towerH + 4, Math.sin(a) * towerW * 0.44, -a);
  }
  const spireH = 68 - (towerH + 8);
  add(new THREE.ConeGeometry(towerW * 0.42, spireH, 8), slate, fx, towerH + 8 + spireH / 2 - 0.5, 0, Math.PI / 8);
  add(new THREE.CylinderGeometry(0.08, 0.08, 3), new THREE.MeshStandardMaterial({ color: '#c8a85a', metalness: 0.8, roughness: 0.3 }), fx, 69, 0);
  add(new THREE.BoxGeometry(0.08, 0.08, 1.4), new THREE.MeshStandardMaterial({ color: '#c8a85a', metalness: 0.8, roughness: 0.3 }), fx, 69.6, 0);

  g.updateMatrixWorld(true);
  // sólidos para colisión
  const toWorld = (a: number, b: number) => { const v = new THREE.Vector3(a, 0, b).applyMatrix4(g.matrixWorld); return [v.x, v.z]; };
  const rect = (x0: number, x1: number, z0: number, z1: number) => [...toWorld(x0, z0), ...toWorld(x1, z0), ...toWorld(x1, z1), ...toWorld(x0, z1)];
  const solids = [
    { ring: rect(-L / 2, L / 2 - towerW, -W / 2, W / 2), top: y0 + naveH + naveW * 0.5 },
    { ring: rect(fx - towerW / 2, fx + towerW / 2, -towerW / 2, towerW / 2), top: y0 + towerH + 8 },
  ];
  const fr = toWorld(fx + towerW / 2 + 14, 0);
  mergeStatic(g);
  return { group: g, solids, front: { x: fr[0], z: fr[1] } };
}

/** Veleros y lanchas amarrados cerca del puerto (solo donde hay agua). */
export function buildBoats(cx: number, cz: number, waterY: number, isWater: (x: number, z: number) => boolean, count: number): THREE.Group {
  const g = new THREE.Group(); g.name = 'barcos';
  const hullGeo = new THREE.CylinderGeometry(1, 0.6, 1, 8, 1); hullGeo.scale(1, 1, 3.2); // proa/popa alargadas
  const mastGeo = new THREE.CylinderGeometry(0.06, 0.08, 1, 5); mastGeo.translate(0, 0.5, 0);
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.1, 0, 0, 1, 0, 0, 0.1, -0.9], 3)); sailGeo.computeVertexNormals();
  const hulls = new THREE.InstancedMesh(hullGeo, new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4 }), count);
  const masts = new THREE.InstancedMesh(mastGeo, new THREE.MeshStandardMaterial({ color: '#cfd2d6', metalness: 0.6, roughness: 0.3 }), count);
  const sails = new THREE.InstancedMesh(sailGeo, new THREE.MeshStandardMaterial({ color: '#fbfaf6', side: THREE.DoubleSide, roughness: 0.8 }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0, tries = 0, seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  while (n < count && tries++ < count * 60) {
    const a = rnd() * Math.PI * 2, d = 60 + rnd() * 900;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (!isWater(x, z) || !isWater(x + 6, z) || !isWater(x - 6, z) || !isWater(x, z + 6) || !isWater(x, z - 6)) continue;
    const L = 3 + rnd() * 3;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    m.compose(p.set(x, waterY + 0.15, z), q, s.set(L * 0.35, 0.7, L * 0.3)); hulls.setMatrixAt(n, m);
    const sail = rnd() < 0.7;
    m.compose(p.set(x, waterY + 0.4, z), q, s.set(1, sail ? L * 2.2 : 0.01, 1)); masts.setMatrixAt(n, m);
    m.compose(p.set(x, waterY + 0.5, z), q, sail ? s.set(1, L * 2, L * 0.9) : s.set(0.001, 0.001, 0.001)); sails.setMatrixAt(n, m);
    n++;
  }
  for (const im of [hulls, masts, sails]) { im.count = n; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; g.add(im); }
  return g;
}

/** Plaza Mitre: bancos y faroles a lo largo de los senderos, canteros con flores y un monumento central. */
export function buildPlazaFurniture(ring: number[], paths: { x: number; z: number }[][], ground: (x: number, z: number) => number, inRing: (x: number, z: number) => boolean, quality: 'low' | 'high'): THREE.Group {
  const g = new THREE.Group(); g.name = 'plaza-mitre';
  const benches: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  for (const pts of paths) {
    let acc = 0, nextB = 6, nextL = 3;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1]; const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.5) continue;
      const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
      for (let s = 0; s < L; s += 1) {
        const x = a.x + ux * s, z = a.z + uz * s; acc += 1;
        if (!inRing(x, z)) continue;
        if (acc >= nextB) { nextB = acc + 14; for (const side of [1, -1]) { const bx = x - uz * 1.9 * side, bz = z + ux * 1.9 * side; q.setFromAxisAngle(Y, Math.atan2(ux, uz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2)); benches.push(new THREE.Matrix4().compose(new THREE.Vector3(bx, ground(bx, bz) + 0.1, bz), q, one)); } }
        if (acc >= nextL) { nextL = acc + 20; const lx = x + uz * 1.6, lz = z - ux * 1.6; lamps.push(new THREE.Matrix4().compose(new THREE.Vector3(lx, ground(lx, lz) + 0.1, lz), q.identity(), one)); }
      }
    }
  }
  // banco: asiento + respaldo de madera sobre patas de hierro (merge simple)
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a32', roughness: 0.8 });
  const iron = new THREE.MeshStandardMaterial({ color: '#2b2f2c', roughness: 0.5, metalness: 0.6 });
  const seat = new THREE.BoxGeometry(1.6, 0.06, 0.45).translate(0, 0.45, 0);
  const back = new THREE.BoxGeometry(1.6, 0.4, 0.05).translate(0, 0.72, -0.22);
  const legs = new THREE.BoxGeometry(0.06, 0.45, 0.4).translate(-0.7, 0.22, 0);
  const legs2 = legs.clone().translate(1.4, 0, 0);
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.castShadow = quality === 'high'; im.computeBoundingSphere(); g.add(im);
  };
  inst(seat, wood, benches); inst(back, wood, benches); inst(legs, iron, benches); inst(legs2, iron, benches);
  // farol: poste + globo
  inst(new THREE.CylinderGeometry(0.06, 0.09, 3.6, 6).translate(0, 1.8, 0), iron, lamps);
  inst(new THREE.SphereGeometry(0.22, 10, 8).translate(0, 3.75, 0), new THREE.MeshStandardMaterial({ color: '#fff6dc', emissive: '#fff0c0', emissiveIntensity: 0.4, roughness: 0.3 }), lamps);
  // canteros con flores en puntos libres del pasto
  let cx = 0, cz = 0; const n = ring.length / 2; for (let i = 0; i < n; i++) { cx += ring[i * 2]; cz += ring[i * 2 + 1]; } cx /= n; cz /= n;
  const flowerCols = ['#e8425a', '#f5c330', '#f07ab0', '#ffffff', '#ff8a3d'];
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const bedGeo = new THREE.CylinderGeometry(2.2, 2.3, 0.35, 20).translate(0, 0.17, 0);
  const soil = new THREE.MeshStandardMaterial({ color: '#5a4030', roughness: 1 });
  const flowerGeo = new THREE.IcosahedronGeometry(0.18, 0);
  const flowers: { mm: THREE.Matrix4; c: THREE.Color }[] = [];
  let beds = 0;
  for (let t = 0; t < 200 && beds < 6; t++) {
    const x = cx + (rnd() - 0.5) * 70, z = cz + (rnd() - 0.5) * 70;
    if (!inRing(x, z) || paths.some((p) => p.some((pp) => Math.hypot(pp.x - x, pp.z - z) < 4))) continue;
    const y = ground(x, z);
    const bed = new THREE.Mesh(bedGeo, soil); bed.position.set(x, y, z); bed.receiveShadow = true; g.add(bed);
    const col = new THREE.Color(flowerCols[beds % flowerCols.length]);
    for (let k = 0; k < 45; k++) { const r = Math.sqrt(rnd()) * 2, a = rnd() * 6.283; flowers.push({ mm: new THREE.Matrix4().makeTranslation(x + Math.cos(a) * r, y + 0.42 + rnd() * 0.1, z + Math.sin(a) * r), c: col.clone().offsetHSL(0, 0, (rnd() - 0.5) * 0.15) }); }
    beds++;
  }
  if (flowers.length) {
    const im = new THREE.InstancedMesh(flowerGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), flowers.length);
    flowers.forEach((f, i) => { im.setMatrixAt(i, f.mm); im.setColorAt(i, f.c); });
    im.computeBoundingSphere(); g.add(im);
  }
  // monumento central (pedestal + figura)
  const stone = new THREE.MeshStandardMaterial({ color: '#cfc8bb', roughness: 0.9 });
  const bronze = new THREE.MeshStandardMaterial({ color: '#5d6b55', roughness: 0.5, metalness: 0.6 });
  const y0 = ground(cx, cz);
  const ped = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 2.2), stone); ped.position.set(cx, y0 + 1.3, cz); ped.castShadow = true; g.add(ped);
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.5, 3.6), stone); base.position.set(cx, y0 + 0.25, cz); g.add(base);
  const fig = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.2, 4, 8), bronze); fig.position.set(cx, y0 + 3.5, cz); fig.castShadow = true; g.add(fig);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), bronze); head.position.set(cx, y0 + 4.45, cz); g.add(head);
  mergeStatic(g);
  return g;
}


/** Une las mallas estáticas de un grupo por material (pocas draw calls). Las de `keep` quedan como están. */
export function mergeStatic(group: THREE.Object3D, keep: Set<THREE.Object3D> = new Set()) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const flags = new Map<THREE.Material, { cast: boolean; recv: boolean }>();
  const remove: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || keep.has(m) || Array.isArray(m.material)) return;
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g = g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const mat = m.material as THREE.Material;
    if (!buckets.has(mat)) { buckets.set(mat, []); flags.set(mat, { cast: false, recv: false }); }
    buckets.get(mat)!.push(g);
    const f = flags.get(mat)!; f.cast ||= m.castShadow; f.recv ||= m.receiveShadow;
    remove.push(m);
  });
  for (const m of remove) m.removeFromParent();
  // grupos vacíos que quedaron (p. ej. ventanas)
  const empties: THREE.Object3D[] = [];
  group.traverse((o) => { if (o !== group && o.type === 'Group' && o.children.length === 0) empties.push(o); });
  for (const e of empties) e.removeFromParent();
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    const f = flags.get(mat)!; mesh.castShadow = f.cast; mesh.receiveShadow = f.recv;
    group.add(mesh);
  }
}

export const HOME_COLORS: Record<string, string> = { 'casa-barbara': '#ff6fb1', 'casa-tom': '#3fa8f5', 'casa-giuli': '#ffcc1f' };

function homeIconTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill();
  g.fillStyle = color; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill();
  // casita blanca
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(64, 24); g.lineTo(102, 60); g.lineTo(26, 60); g.closePath(); g.fill();
  g.fillRect(36, 58, 56, 42);
  g.fillStyle = color; g.fillRect(56, 74, 16, 26);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * Casa de un personaje: casa de una planta (~9×8 m) del color propio, con la fachada (puerta, ventanas con postigos,
 * alero) mirando a la calle, jardín al frente con cerco bajo detrás de la vereda, ventanas también a los costados.
 * (sx,sz) = punto en la vereda; (fx,fz) = dirección de la vereda hacia la casa.
 */
export function buildHome(sx: number, sz: number, fx: number, fz: number, color: string, ground: (x: number, z: number) => number) {
  const g = new THREE.Group(); g.name = 'casa';
  const W = 9, D = 8, H = 3.1;
  const fenceOff = 1.5;          // del punto de vereda a la línea municipal (cerco): la vereda queda libre
  const setback = 4.5;           // del punto de vereda a la fachada (jardín al frente)
  const cx = sx + fx * (setback + D / 2), cz = sz + fz * (setback + D / 2);
  const y0 = Math.max(ground(cx, cz), ground(sx + fx * setback, sz + fz * setback));
  g.position.set(cx, y0, cz);
  g.rotation.y = Math.atan2(fx, fz) + Math.PI; // +Z local = frente (mira a la calle)
  const wall = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const base = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.62), roughness: 0.9 });
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
  const roofM = new THREE.MeshStandardMaterial({ color: '#b8432c', roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: '#86b9dc', roughness: 0.1, metalness: 0.3, envMapIntensity: 1.2 });
  const wood = new THREE.MeshStandardMaterial({ color: '#6e4426', roughness: 0.7 });
  const shutter = new THREE.MeshStandardMaterial({ color: '#2f6e4f', roughness: 0.7 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.y = ry; me.castShadow = true; me.receiveShadow = true; g.add(me); return me;
  };
  // cuerpo (baja 1 m por si el terreno no es plano) + zócalo más oscuro
  add(new THREE.BoxGeometry(W, H + 1, D), wall, 0, (H + 1) / 2 - 1, 0);
  add(new THREE.BoxGeometry(W + 0.06, 1.5, D + 0.06), base, 0, -0.25, 0);
  // techo a dos aguas (cumbrera paralela al frente) con alero
  const shape = new THREE.Shape([new THREE.Vector2(-D / 2 - 0.7, -0.15), new THREE.Vector2(D / 2 + 0.7, -0.15), new THREE.Vector2(0, 2.4)]);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: W + 0.8, bevelEnabled: false });
  roof.rotateY(Math.PI / 2); roof.translate(-(W + 0.8) / 2, 0, 0);
  add(roof, roofM, 0, H, 0);
  const gable = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, 2.1)]));
  for (const s of [-1, 1]) add(gable, wall, s * (W / 2 + 0.01), H, 0, s * Math.PI / 2);
  // ventana con marco, postigos y alféizar, sobre una pared (n = normal local en XZ)
  const winGeo = { frame: new THREE.BoxGeometry(1.5, 1.35, 0.1), glass: new THREE.BoxGeometry(1.2, 1.1, 0.1), bar: new THREE.BoxGeometry(0.06, 1.1, 0.12),
    shut: new THREE.BoxGeometry(0.62, 1.35, 0.06), sill: new THREE.BoxGeometry(1.7, 0.08, 0.25) };
  const windowAt = (x: number, z: number, ry: number) => {
    const w = new THREE.Group(); w.position.set(x, 0, z); w.rotation.y = ry; g.add(w);
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number) => { const me = new THREE.Mesh(geo, m); me.position.set(px, py, pz); w.add(me); };
    put(winGeo.frame, white, 0, 1.75, 0.03); put(winGeo.glass, glass, 0, 1.75, 0.07); put(winGeo.bar, white, 0, 1.75, 0.1);
    put(winGeo.shut, shutter, -1.1, 1.75, 0.06); put(winGeo.shut, shutter, 1.1, 1.75, 0.06);
    put(winGeo.sill, white, 0, 1.03, 0.12);
  };
  // frente: puerta de madera con marco, escalón y alero sobre la puerta; dos ventanas
  const F = D / 2;
  add(new THREE.BoxGeometry(1.5, 2.45, 0.12), white, -0.9, 1.2, F + 0.03);
  add(new THREE.BoxGeometry(1.1, 2.2, 0.1), wood, -0.9, 1.1, F + 0.08);
  add(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardMaterial({ color: '#d8b13a', metalness: 0.8, roughness: 0.3 }), -0.5, 1.05, F + 0.16);
  add(new THREE.BoxGeometry(2.2, 0.18, 1.1), white, -0.9, 0.09, F + 0.55);
  add(new THREE.BoxGeometry(2.4, 0.12, 1.3), roofM, -0.9, 2.75, F + 0.65);
  windowAt(-3.2, F, 0); windowAt(2.6, F, 0);
  // costados y fondo también con ventanas
  windowAt(W / 2, -1.6, Math.PI / 2); windowAt(W / 2, 1.8, Math.PI / 2);
  windowAt(-W / 2, -1.6, -Math.PI / 2); windowAt(-W / 2, 1.8, -Math.PI / 2);
  windowAt(-2.2, -F, Math.PI); windowAt(2.2, -F, Math.PI);
  // jardín al frente: cerco bajo en la línea municipal con portón abierto, caminito y canteros con flores
  const fenceZ = F + setback - fenceOff;
  const fenceM = white;
  const seg = (x0: number, x1: number) => add(new THREE.BoxGeometry(x1 - x0, 0.8, 0.12), fenceM, (x0 + x1) / 2, 0.4, fz);
  seg(-W / 2 - 0.5, -1.6); seg(-0.2, W / 2 + 0.5);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.12, 0.8, setback - fenceOff), fenceM, s * (W / 2 + 0.5), 0.4, F + (setback - fenceOff) / 2);
  add(new THREE.BoxGeometry(1.2, 0.06, setback - fenceOff), new THREE.MeshStandardMaterial({ color: '#d8cdb8', roughness: 0.9 }), -0.9, 0.03, F + (setback - fenceOff) / 2);
  const lawn = new THREE.MeshStandardMaterial({ color: '#6f9e45', roughness: 1 });
  add(new THREE.BoxGeometry(W + 1, 0.04, setback - fenceOff), lawn, 0, 0.01, F + (setback - fenceOff) / 2).castShadow = false;
  const flowers = ['#ff5c8a', '#ffd23f', '#ffffff', '#b06cff'];
  const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.22, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 26);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (let i = 0; i < 26; i++) {
    const side = i < 13 ? -1 : 1, k = i % 13;
    const x = side < 0 ? -W / 2 + 0.2 + k * 0.17 : 0.4 + k * 0.3, z = F + 0.6 + (k % 2) * 0.4;
    m4.makeTranslation(x, 0.25 + (k % 3) * 0.05, z); fl.setMatrixAt(i, m4); fl.setColorAt(i, col.set(flowers[i % flowers.length]));
  }
  g.add(fl);
  // mástil con banderín del color
  const pole = add(new THREE.CylinderGeometry(0.06, 0.06, 7, 6), white, W / 2 - 0.3, 3.5, F + 1.4);
  void pole;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
  flag.position.set(W / 2 - 0.3 - 0.9, 6.4, F + 1.4); g.add(flag);
  // ícono flotante (sprite, siempre visible de frente)
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: homeIconTexture(color), depthWrite: false }));
  icon.position.set(0, H + 6, 0); icon.scale.setScalar(4); g.add(icon);
  mergeStatic(g, new Set([flag]));
  g.updateMatrixWorld(true);
  const corner = (a: number, b: number) => { const v = new THREE.Vector3(a, 0, b).applyMatrix4(g.matrixWorld); return [v.x, v.z]; };
  const ring = [...corner(-W / 2, -D / 2), ...corner(W / 2, -D / 2), ...corner(W / 2, D / 2), ...corner(-W / 2, D / 2)];
  return {
    group: g, ring, top: y0 + H + 1.2, center: { x: cx, z: cz },
    update(t: number) { icon.position.y = H + 6 + Math.sin(t * 2) * 0.4; flag.rotation.y = Math.sin(t * 3) * 0.25; },
  };
}
