// Hitos con modelo propio: Catedral de San Isidro (neogótica, aguja de ~68 m) y veleros en el puerto.
import * as THREE from 'three';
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
  return g;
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
 * Casa de un personaje: casita de dos aguas del color propio, puerta y ventanas, banderín y un ícono flotante.
 * (sx,sz) = punto en la vereda; (fx,fz) = dirección de la vereda hacia la casa.
 */
export function buildHome(sx: number, sz: number, fx: number, fz: number, color: string, ground: (x: number, z: number) => number) {
  const g = new THREE.Group(); g.name = 'casa';
  const W = 9, D = 10, H = 3.6;
  const setback = 5;
  const cx = sx + fx * (setback + D / 2), cz = sz + fz * (setback + D / 2);
  const y0 = ground(cx, cz);
  g.position.set(cx, y0, cz);
  g.rotation.y = Math.atan2(fx, fz) + Math.PI; // +Z local = frente (mira a la calle)
  const wall = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
  const roofM = new THREE.MeshStandardMaterial({ color: '#c4452f', roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: '#7fb4d8', roughness: 0.15, metalness: 0.2 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; g.add(me); return me; };
  add(new THREE.BoxGeometry(W, H + 1, D), wall, 0, (H + 1) / 2 - 1, 0);
  // techo a dos aguas (cumbrera paralela al frente)
  const shape = new THREE.Shape([new THREE.Vector2(-D / 2 - 0.6, 0), new THREE.Vector2(D / 2 + 0.6, 0), new THREE.Vector2(0, 2.8)]);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: W + 1.0, bevelEnabled: false });
  roof.rotateY(Math.PI / 2); roof.translate(-(W + 1.0) / 2, 0, 0);
  add(roof, roofM, 0, H, 0);
  // hastiales del color de la pared
  const gable = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, 2.5)]));
  for (const s of [-1, 1]) { const m = add(gable, wall, s * (W / 2 + 0.01), H, 0); m.rotation.y = s * Math.PI / 2; }
  // frente: puerta, ventanas con marcos, escalón
  add(new THREE.BoxGeometry(1.2, 2.2, 0.15), white, 0, 1.1, D / 2 + 0.05);
  add(new THREE.BoxGeometry(1.0, 2.0, 0.1), new THREE.MeshStandardMaterial({ color: '#7a4a2a', roughness: 0.7 }), 0, 1.0, D / 2 + 0.12);
  add(new THREE.BoxGeometry(2.0, 0.2, 1.0), white, 0, 0.1, D / 2 + 0.5);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(1.7, 1.4, 0.12), white, s * 2.7, 1.9, D / 2 + 0.04);
    add(new THREE.BoxGeometry(1.4, 1.1, 0.12), glass, s * 2.7, 1.9, D / 2 + 0.08);
  }
  // cerco bajo blanco y caminito
  add(new THREE.BoxGeometry(W + 4, 0.7, 0.12), white, 0, 0.35, D / 2 + setback - 0.4).scale.set(1, 1, 1);
  add(new THREE.BoxGeometry(1.2, 0.05, setback), new THREE.MeshStandardMaterial({ color: '#d8cdb8' }), 0, 0.05, D / 2 + setback / 2);
  // mástil con banderín del color
  const pole = add(new THREE.CylinderGeometry(0.06, 0.06, 7, 6), white, W / 2 + 1.2, 3.5, D / 2 + 2);
  void pole;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
  flag.position.set(W / 2 + 1.2 + 0.9, 6.4, D / 2 + 2); g.add(flag);
  // ícono flotante (sprite, siempre visible de frente)
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: homeIconTexture(color), depthWrite: false }));
  icon.position.set(0, H + 6.5, 0); icon.scale.setScalar(4); g.add(icon);
  g.updateMatrixWorld(true);
  const corner = (a: number, b: number) => { const v = new THREE.Vector3(a, 0, b).applyMatrix4(g.matrixWorld); return [v.x, v.z]; };
  const ring = [...corner(-W / 2, -D / 2), ...corner(W / 2, -D / 2), ...corner(W / 2, D / 2), ...corner(-W / 2, D / 2)];
  return {
    group: g, ring, top: y0 + H + 1.4, center: { x: cx, z: cz },
    update(t: number) { icon.position.y = H + 6.5 + Math.sin(t * 2) * 0.4; flag.rotation.y = Math.sin(t * 3) * 0.25; },
  };
}
