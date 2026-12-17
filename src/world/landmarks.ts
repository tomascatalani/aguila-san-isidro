// Hitos con modelo propio: Catedral de San Isidro (neogótica, aguja de ~68 m) y veleros en el puerto.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cathedralSlateTexture, cathedralStoneTexture, rosetteTexture, stainedGlassTexture } from './textures';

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
  let r = ring && ring.length >= 8 ? minRect(ring) : { cx: fallback.x, cz: fallback.z, ux: 0, uz: -1, L: 52, W: 30, area: 0 };
  // la fachada (torre) mira hacia la plaza
  if ((towardX - r.cx) * r.ux + (towardZ - r.cz) * r.uz < 0) r = { ...r, ux: -r.ux, uz: -r.uz };
  const hi = quality === 'high';
  const L = Math.max(46, Math.min(60, r.L)), TW = Math.max(26, Math.min(34, r.W));
  const g = new THREE.Group();
  g.name = 'catedral';
  const y0 = ground(r.cx, r.cz);
  g.position.set(r.cx, y0, r.cz);
  g.rotation.y = Math.atan2(-r.uz, r.ux); // eje local +X = hacia la fachada
  // materiales (pocos: se fusionan por material)
  const stoneTex = cathedralStoneTexture(), slateTex = cathedralSlateTexture(), glassTex = stainedGlassTexture();
  glassTex.repeat.set(0.5, 0.5);
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9 });
  const trim = new THREE.MeshStandardMaterial({ map: stoneTex, color: '#f4ece4', roughness: 0.85 });
  const recess = new THREE.MeshStandardMaterial({ map: stoneTex, color: '#8d7c74', roughness: 0.95 });
  const slate = new THREE.MeshStandardMaterial({ map: slateTex, roughness: 0.55, metalness: 0.1 });
  const tile = new THREE.MeshStandardMaterial({ color: '#a4583c', roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ map: glassTex, emissive: '#ffffff', emissiveMap: glassTex, emissiveIntensity: 0.18, roughness: 0.2, metalness: 0.2 });
  const louvre = new THREE.MeshStandardMaterial({ color: '#2b2624', roughness: 0.9 });
  const wood = new THREE.MeshStandardMaterial({ color: '#4a2e20', roughness: 0.75 });
  const gold = new THREE.MeshStandardMaterial({ color: '#d1ac55', metalness: 0.85, roughness: 0.3 });
  const white = new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.5 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  };
  const box = (sx: number, sy: number, sz: number, mat: THREE.Material, x: number, y: number, z: number) => add(new THREE.BoxGeometry(sx, sy, sz), mat, x, y, z);
  const YB = -2.5; // los muros bajan por si el terreno cae (barranca)
  // cuerpo con hastiales (pentágono extruido) + techo en "V" invertida que sobrevuela el hastial
  const gabled = (len: number, span: number, wallH: number, rise: number, alongX: boolean, x: number, z: number, wallMat: THREE.Material, roofMat: THREE.Material, oh = 0.5) => {
    const s = span / 2, k = rise / s;
    const body = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-s, YB), new THREE.Vector2(s, YB), new THREE.Vector2(s, wallH), new THREE.Vector2(0, wallH + rise), new THREE.Vector2(-s, wallH)]), { depth: len, bevelEnabled: false });
    const a = s + oh, R = a * k, d = 0.45;
    const roof2 = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-a, 0), new THREE.Vector2(0, R), new THREE.Vector2(a, 0), new THREE.Vector2(a - d, 0), new THREE.Vector2(0, R - d * k), new THREE.Vector2(-a + d, 0)]), { depth: len + 0.8, bevelEnabled: false });
    const yRoof = wallH - oh * k + d * k + 0.05;
    if (alongX) {
      body.rotateY(Math.PI / 2); body.translate(-len / 2, 0, 0);
      roof2.rotateY(Math.PI / 2); roof2.translate(-(len + 0.8) / 2, yRoof, 0);
    } else {
      body.translate(0, 0, -len / 2);
      roof2.translate(0, yRoof, -(len + 0.8) / 2);
    }
    add(body, wallMat, x, 0, z); add(roof2, roofMat, x, 0, z);
  };
  // ventana ojival (arco apuntado equilátero) con marco claro; mira hacia (nx, nz)
  const archShape = (w: number, spring: number, y = 0) => {
    const h = w / 2, pts = [new THREE.Vector2(-h, y), new THREE.Vector2(h, y), new THREE.Vector2(h, y + spring)];
    for (let i = 1; i <= 5; i++) { const t = (i / 5) * Math.PI / 3; pts.push(new THREE.Vector2(-h + w * Math.cos(t), y + spring + w * Math.sin(t))); }
    for (let i = 1; i < 5; i++) { const t = Math.PI - Math.PI / 3 + (i / 5) * Math.PI / 3; pts.push(new THREE.Vector2(h + w * Math.cos(t), y + spring + w * Math.sin(t))); }
    return new THREE.Shape(pts);
  };
  const lancet = (x: number, y: number, z: number, nx: number, nz: number, w: number, spring: number, mat: THREE.Material = glass, frame = 0.22) => {
    const ry = Math.atan2(nx, nz);
    if (frame > 0) add(new THREE.ShapeGeometry(archShape(w + frame * 2, spring + frame * 0.6, -frame)), trim, x + nx * 0.06, y, z + nz * 0.06, ry);
    add(new THREE.ShapeGeometry(archShape(w, spring)), mat, x + nx * 0.12, y, z + nz * 0.12, ry);
  };
  const pinnacle = (x: number, y: number, z: number, s: number) => {
    if (!hi && s < 0.9) return;
    add(new THREE.CylinderGeometry(s * 0.45, s * 0.5, s * 2.2, 4, 1), stone, x, y + s * 1.1, z, Math.PI / 4);
    add(new THREE.ConeGeometry(s * 0.55, s * 4, 4), stone, x, y + s * 2.2 + s * 2, z, Math.PI / 4);
  };
  const triPrism = (span: number, rise: number, depth: number, mat: THREE.Material, x: number, y: number, z: number, ry: number) => {
    const ge = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-span / 2, 0), new THREE.Vector2(span / 2, 0), new THREE.Vector2(0, rise)]), { depth, bevelEnabled: false });
    ge.translate(0, 0, -depth / 2); add(ge, mat, x, y, z, ry);
  };

  // ---- planta (X local: fachada en +xF, ábside hacia -X) ----
  const xF = L / 2 - 0.6;                     // plano de la fachada de la torre
  const tw = 9.5, TH = 45;                     // torre: lado y altura del cuerpo (aguja hasta ~68 m)
  const naveW = 10, naveH = 19, rise = 7.2;    // nave central
  const aisleW = 5, aisleH = 9.5;              // naves laterales
  const trW = 9, xT = -L / 2 + 5 + 6 + trW / 2; // crucero (transepto)
  const xA = -L / 2 + 5;                       // centro del ábside
  const k = rise / (naveW / 2);
  // nave + presbiterio + crucero
  const naveX0 = xT + trW / 2, naveX1 = xF - tw + 0.5;
  gabled(naveX1 - naveX0, naveW, naveH, rise, true, (naveX0 + naveX1) / 2, 0, stone, slate);
  gabled(xT - trW / 2 - xA + 0.3, naveW, naveH, rise, true, (xA + xT - trW / 2) / 2, 0, stone, slate);
  gabled(TW, trW, naveH, trW / 2 * k, false, xT, 0, stone, slate);
  // ábside poligonal (medio octógono) con techo cónico
  const apse = new THREE.CylinderGeometry(naveW / 2, naveW / 2, naveH - YB - 1.5, 8, 1, false, 0, Math.PI);
  add(apse, stone, xA, (naveH - 1.5 + YB) / 2, 0, Math.PI);
  add(new THREE.ConeGeometry(naveW / 2 + 0.5, rise + 0.8, 8, 1, false, 0, Math.PI), slate, xA, naveH - 1.5 + (rise + 0.8) / 2, 0, Math.PI);
  for (let i = 0; i < 4; i++) {
    const phi = Math.PI / 2 + Math.PI / 8 + (i * Math.PI) / 4, ap = (naveW / 2) * Math.cos(Math.PI / 8);
    const nx = Math.cos(phi), nz = Math.sin(phi);
    lancet(xA + nx * ap, 5, nz * ap, nx, nz, 1.3, 6.5);
  }
  // naves laterales: un hastial transversal por tramo (techos de teja, como se ve en la foto satelital)
  const ax0 = xT + trW / 2, ax1 = xF - 1.0, nb = Math.max(3, Math.round((ax1 - ax0) / 4.6)), bay = (ax1 - ax0) / nb;
  for (const s of [-1, 1]) {
    const zc = s * (naveW / 2 + aisleW / 2), zo = s * (naveW / 2 + aisleW);
    for (let i = 0; i < nb; i++) {
      const xc = ax0 + (i + 0.5) * bay;
      gabled(aisleW, bay - 0.2, aisleH, 2.3, false, xc, zc, stone, tile, 0.25);
      lancet(xc, 2.6, zo, 0, s, 1.5, 4.4);
      // claraboya alta de la nave central, sobre el techo del tramo
      lancet(xc, aisleH + 3.1, s * naveW / 2, 0, s, 1.25, 2.6);
    }
    // contrafuertes con pináculo entre tramos (y arbotantes en 'high')
    for (let i = 0; i <= nb; i++) {
      const xb = ax0 + i * bay;
      box(0.9, aisleH + 1.6 - YB, 1.3, stone, xb, (aisleH + 1.6 + YB) / 2, zo + s * 0.55);
      box(0.7, 2.5, 0.9, stone, xb, aisleH + 2.8, zo + s * 0.35);
      pinnacle(xb, aisleH + 4.05, zo + s * 0.35, 0.6);
      if (hi && i > 0 && i < nb) {
        const fb = box(0.55, 0.7, aisleW + 0.4, stone, xb, aisleH + 4.6, s * (naveW / 2 + aisleW / 2));
        fb.rotation.x = s * 0.62;
      }
    }
    // frente de la nave lateral: portal secundario + ventana
    const zf = s * (naveW / 2 + aisleW / 2 + 0.25);
    lancet(ax1, 0, zf, 1, 0, 2.2, 2.6, recess, 0.3);
    box(0.12, 2.9, 1.7, wood, ax1 + 0.18, 1.45, zf);
    lancet(ax1, 5.3, zf, 1, 0, 1.3, 2.4);
    pinnacle(ax1 + 0.3, aisleH + 0.2, s * (naveW / 2 + aisleW + 0.3), 0.8);
  }
  // presbiterio: ventanales altos
  for (const s of [-1, 1]) for (let x = xA + 1.6; x < xT - trW / 2 - 1; x += 3.2) lancet(x, 6, s * naveW / 2, 0, s, 1.3, 7);
  // brazos del crucero: rosetón, dos ventanales y contrafuertes en las esquinas
  for (const s of [-1, 1]) {
    const ze = s * TW / 2;
    const ros = new THREE.Mesh(new THREE.CircleGeometry(2.5, 24), new THREE.MeshStandardMaterial({ map: rosetteTexture(), roughness: 0.4 }));
    ros.position.set(xT, naveH - 2, ze + s * 0.12); ros.rotation.y = Math.atan2(0, s); g.add(ros);
    add(new THREE.CircleGeometry(2.85, 24), trim, xT, naveH - 2, ze + s * 0.06, Math.atan2(0, s));
    lancet(xT - 1.6, 3.5, ze, 0, s, 1.4, 7); lancet(xT + 1.6, 3.5, ze, 0, s, 1.4, 7);
    for (const e of [-1, 1]) {
      box(1.2, naveH + 1 - YB, 1.2, stone, xT + e * (trW / 2 + 0.3), (naveH + 1 + YB) / 2, ze + s * 0.3);
      pinnacle(xT + e * (trW / 2 + 0.3), naveH + 1, ze + s * 0.3, 1);
    }
  }
  // ---- torre-fachada ----
  const tcx = xF - tw / 2;
  box(tw, TH - YB, tw, stone, tcx, (TH + YB) / 2, 0);
  // contrafuertes de esquina escalonados, rematados por los cuatro pináculos grandes
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const px = tcx + a * (tw / 2 + 0.2), pz = b * (tw / 2 + 0.2);
    box(2.0, 24 - YB, 2.0, stone, px, (24 + YB) / 2, pz);
    box(1.6, TH + 1 - 24, 1.6, stone, px, (TH + 1 + 24) / 2, pz);
    add(new THREE.CylinderGeometry(0.75, 0.8, 4, 8), stone, px, TH + 3, pz);
    add(new THREE.ConeGeometry(0.85, 8.5, 8), slate, px, TH + 5 + 4.25, pz);
    add(new THREE.SphereGeometry(0.22, 6, 4), gold, px, TH + 9.6, pz);
  }
  // cornisas (impostas) alrededor de la torre
  for (const y of [9.6, 21, 31.5, TH - 0.4]) box(tw + 0.5, 0.45, tw + 0.5, trim, tcx, y, 0);
  // campanario: dos ventanales con persianas por cara + gablete encima
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const fx = tcx + nx * tw / 2, fz = nz * tw / 2, side = new THREE.Vector2(-nz, nx);
    for (const o of [-1.5, 1.5]) lancet(fx + side.x * o, TH - 11.5, fz + side.y * o, nx, nz, 1.5, 6.5, louvre);
    triPrism(tw - 1.2, 4.6, 0.5, trim, fx + nx * 0.1, TH, fz + nz * 0.1, Math.atan2(nx, nz));
    const cr = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), louvre); cr.position.set(fx + nx * 0.4, TH + 1.6, fz + nz * 0.4); cr.rotation.y = Math.atan2(nx, nz); g.add(cr);
  }
  // aguja octogonal muy esbelta con lucarnas, cruz dorada a ~68 m
  const spireH = 67.5 - TH;
  add(new THREE.CylinderGeometry(3.4, 3.6, 1.2, 8), trim, tcx, TH + 0.6, 0, Math.PI / 8);
  add(new THREE.ConeGeometry(3.3, spireH, 8), slate, tcx, TH + spireH / 2, 0, Math.PI / 8);
  if (hi) for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ry = Math.atan2(nx, nz);
    triPrism(1.4, 2.0, 1.2, slate, tcx + nx * 2.75, TH + 5.5, nz * 2.75, ry);
    box(nx ? 0.9 : 1.1, 1.4, nz ? 0.9 : 1.1, louvre, tcx + nx * 2.85, TH + 4.8, nz * 2.85);
  }
  add(new THREE.CylinderGeometry(0.1, 0.1, 3.2, 6), gold, tcx, 67.5 + 1.2, 0);
  box(0.12, 0.12, 1.5, gold, tcx, 69.3, 0);
  // portal principal: arquivolta clara, fondo en sombra, puertas de madera y gablete
  lancet(xF + 0.02, 0, 0, 1, 0, 4.4, 5.8, recess, 0.55);
  box(0.14, 5.2, 3.4, wood, xF + 0.2, 2.6, 0);
  triPrism(6.6, 3.6, 0.5, trim, xF + 0.3, 9.4, 0, Math.PI / 2);
  // rosetón sobre el portal
  const ros = new THREE.Mesh(new THREE.CircleGeometry(2.7, 28), new THREE.MeshStandardMaterial({ map: rosetteTexture(), roughness: 0.4 }));
  ros.position.set(xF + 0.14, 16.2, 0); ros.rotation.y = Math.PI / 2; g.add(ros);
  add(new THREE.CircleGeometry(3.1, 28), trim, xF + 0.07, 16.2, 0, Math.PI / 2);
  // dos ventanales y reloj
  lancet(xF, 22.3, -1.4, 1, 0, 1.2, 4.6); lancet(xF, 22.3, 1.4, 1, 0, 1.2, 4.6);
  add(new THREE.CircleGeometry(1.6, 24), trim, xF + 0.06, 28.2, 0, Math.PI / 2);
  add(new THREE.CircleGeometry(1.35, 24), white, xF + 0.1, 28.2, 0, Math.PI / 2);
  box(0.05, 1.0, 0.1, louvre, xF + 0.14, 28.2 + 0.45, 0);
  box(0.05, 0.1, 0.8, louvre, xF + 0.14, 28.2, 0.35);
  // lucernas laterales de la torre (sobre las naves laterales)
  for (const s of [-1, 1]) lancet(tcx, 13.5, s * tw / 2, 0, s, 1.1, 4);

  // UV en metros por proyección (sillería y pizarra no se estiran)
  mergeStatic(g);
  for (const o of g.children) {
    const m = o as THREE.Mesh; if (!m.isMesh) continue;
    const mat = m.material;
    if (mat === stone || mat === trim || mat === recess || mat === slate) boxUV(m.geometry, 0.25);
  }
  g.updateMatrixWorld(true);
  // sólidos para colisión
  const toWorld = (a: number, b: number) => { const v = new THREE.Vector3(a, 0, b).applyMatrix4(g.matrixWorld); return [v.x, v.z]; };
  const rect = (x0: number, x1: number, z0: number, z1: number) => [...toWorld(x0, z0), ...toWorld(x1, z0), ...toWorld(x1, z1), ...toWorld(x0, z1)];
  const wAll = naveW / 2 + aisleW + 0.1; // pared de la nave lateral (los contrafuertes van aparte: entre ellos se pasa)
  const solids = [
    { ring: rect(xA, xF - tw, -naveW / 2, naveW / 2), top: y0 + naveH + rise * 0.6 },
    { ring: rect(xT + trW / 2, xF - 1, -wAll, -naveW / 2), top: y0 + aisleH + 2.0 },
    { ring: rect(xT + trW / 2, xF - 1, naveW / 2, wAll), top: y0 + aisleH + 2.0 },
    { ring: rect(xT - trW / 2, xT + trW / 2, -TW / 2, TW / 2), top: y0 + naveH + rise * 0.6 },
    { ring: rect(xA - naveW / 2, xA, -naveW / 2, naveW / 2), top: y0 + naveH },
    { ring: rect(xF - tw - 0.8, xF + 0.8, -tw / 2 - 0.8, tw / 2 + 0.8), top: y0 + TH + 4 },
  ];
  for (const sd of [-1, 1]) for (let i = 0; i <= nb; i++) {
    const xb = ax0 + i * bay, zb = sd * (naveW / 2 + aisleW + 0.55);
    solids.push({ ring: rect(xb - 0.45, xb + 0.45, zb - 0.65, zb + 0.65), top: y0 + aisleH + 1.6 });
  }
  const fr = toWorld(xF + 14, 0);
  return { group: g, solids, front: { x: fr[0], z: fr[1] } };
}

/** UV planas en metros según la normal dominante (para texturas repetidas en geometría fusionada). */
function boxUV(geo: THREE.BufferGeometry, scale: number) {
  const p = geo.attributes.position, n = geo.attributes.normal; if (!n) return;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u: number, v: number;
    if (ay > ax && ay > az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax > az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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
/** Obstáculo como caja orientada: centro, medio ancho (x local), medio largo (z local), giro, tope absoluto. */
export interface Prop { x: number; z: number; hx: number; hz: number; yaw: number; top: number; }

export function buildPlazaFurniture(ring: number[], paths: { x: number; z: number }[][], ground: (x: number, z: number) => number, inRing: (x: number, z: number) => boolean, quality: 'low' | 'high'): { group: THREE.Group; props: Prop[] } {
  const g = new THREE.Group(); g.name = 'plaza-mitre';
  const props: Prop[] = [];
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
        if (acc >= nextB) { nextB = acc + 14; for (const side of [1, -1]) { const bx = x - uz * 1.9 * side, bz = z + ux * 1.9 * side; const yaw = Math.atan2(ux, uz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2); q.setFromAxisAngle(Y, yaw); const by = ground(bx, bz) + 0.1; benches.push(new THREE.Matrix4().compose(new THREE.Vector3(bx, by, bz), q, one)); props.push({ x: bx, z: bz, hx: 0.82, hz: 0.28, yaw, top: by + 0.9 }); } }
        if (acc >= nextL) { nextL = acc + 20; const lx = x + uz * 1.6, lz = z - ux * 1.6, ly = ground(lx, lz) + 0.1; lamps.push(new THREE.Matrix4().compose(new THREE.Vector3(lx, ly, lz), q.identity(), one)); props.push({ x: lx, z: lz, hx: 0.14, hz: 0.14, yaw: 0, top: ly + 3.97 }); }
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
  props.push({ x: cx, z: cz, hx: 1.8, hz: 1.8, yaw: 0, top: y0 + 0.5 }, { x: cx, z: cz, hx: 1.1, hz: 1.1, yaw: 0, top: y0 + 4.7 });
  mergeStatic(g);
  return { group: g, props };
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
/** Forma real de cada casa de la familia (solo geometría, sin dirección): volúmenes en ejes de calle.
 *  s = lateral (derecha mirando la casa desde la vereda), f = hacia adentro desde el punto de vereda. */
interface HomeVolume { s: [number, number]; f: [number, number]; floors: number; roof: 'hip' | 'gable' | 'gableSide' | 'mono' | 'flat'; roofColor: string; }
interface HomeSpec { wall: string; trim: string; shutter: string; volumes: HomeVolume[]; door: number; fence: 'ligustro' | 'reja'; paved?: boolean; tree?: [number, number]; }
const HOME_SPECS: Record<string, HomeSpec> = {
  // techo de tejas: volumen al frente con techo a cuatro aguas y cuerpo trasero más oscuro
  'casa-barbara': { wall: '#f1e8d8', trim: '#ffffff', shutter: '#2f6e4f', door: -1.2, fence: 'ligustro',
    volumes: [{ s: [-4.5, 3.5], f: [4.2, 12], floors: 1, roof: 'hip', roofColor: '#b5563a' }, { s: [-6, 1], f: [12, 20.5], floors: 1, roof: 'gable', roofColor: '#8d3f2b' }] },
  // techo gris de dos volúmenes: frente de dos plantas con chapa gris a un agua, cuerpo de atrás con losa gris
  'casa-tom': { wall: '#ecebe6', trim: '#f8f8f6', shutter: '#3b3f44', door: 1.5, fence: 'reja', paved: true,
    volumes: [{ s: [-4, 3.5], f: [5.5, 11.5], floors: 2, roof: 'mono', roofColor: '#5a5e63' }, { s: [-4, 3.5], f: [11.5, 18], floors: 1, roof: 'flat', roofColor: '#8a8d91' }] },
  // losa blanca (dos plantas) y ala de una planta con techo oscuro; árbol grande al frente
  'casa-giuli': { wall: '#f3f0ea', trim: '#ffffff', shutter: '#6b4a32', door: 2.8, fence: 'ligustro', tree: [-2.5, 3.2],
    volumes: [{ s: [0, 6.5], f: [3.5, 13], floors: 2, roof: 'flat', roofColor: '#e4e2dc' }, { s: [-5, 0], f: [3.5, 11], floors: 1, roof: 'hip', roofColor: '#3f4045' }] },
};
const DEFAULT_HOME: HomeSpec = { wall: '#f1e8d8', trim: '#ffffff', shutter: '#2f6e4f', door: -1, fence: 'ligustro',
  volumes: [{ s: [-4.5, 4.5], f: [4.5, 12.5], floors: 1, roof: 'gable', roofColor: '#b8432c' }] };

/** Geometría de triángulos sueltos, con las caras orientadas hacia afuera de `c`. */
function trisGeo(tris: number[][][], c: THREE.Vector3): THREE.BufferGeometry {
  const pos: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  for (const t of tris) {
    a.fromArray(t[0]); b.fromArray(t[1]); d.fromArray(t[2]);
    n.subVectors(b, a).cross(m.subVectors(d, a));
    m.copy(a).add(b).add(d).multiplyScalar(1 / 3).sub(c);
    if (n.dot(m) < 0) pos.push(...t[0], ...t[2], ...t[1]); else pos.push(...t[0], ...t[1], ...t[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

let photoIds: Promise<string[]> | null = null;
/** ids de casas con foto de fachada (public/homes/index.json; si falta o no es JSON, ninguna). */
function homePhotoIds(): Promise<string[]> {
  photoIds ??= fetch(`${import.meta.env.BASE_URL}homes/index.json`)
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : []))
    .then((v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []))
    .catch(() => []);
  return photoIds;
}

export function buildHome(id: string, sx: number, sz: number, fx: number, fz: number, color: string, ground: (x: number, z: number) => number) {
  const spec = HOME_SPECS[id] ?? DEFAULT_HOME;
  const g = new THREE.Group(); g.name = 'casa ' + id;
  // marco local: +Z = hacia la casa (f), +X = -s (izquierda mirando la casa)
  const X = (s: number) => -s;
  const vs = spec.volumes;
  const s0 = Math.min(...vs.map((v) => v.s[0])), s1 = Math.max(...vs.map((v) => v.s[1]));
  const f0 = Math.min(...vs.map((v) => v.f[0])), f1 = Math.max(...vs.map((v) => v.f[1]));
  const at = (s: number, f: number): [number, number] => [sx + fx * f - fz * s, sz + fz * f + fx * s];
  const yFront = ground(...at((s0 + s1) / 2, f0)), yMid = ground(...at((s0 + s1) / 2, (f0 + f1) / 2));
  const y0 = Math.max(yFront, yMid, ground(sx, sz));
  g.position.set(sx, y0, sz);
  g.rotation.y = Math.atan2(fx, fz);
  const FH = 2.8; // altura de piso
  const wallM = new THREE.MeshStandardMaterial({ color: spec.wall, roughness: 0.88 });
  const baseM = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.wall).multiplyScalar(0.7), roughness: 0.9 });
  const trimM = new THREE.MeshStandardMaterial({ color: spec.trim, roughness: 0.6 });
  const glassM = new THREE.MeshStandardMaterial({ color: '#6f93ad', roughness: 0.08, metalness: 0.4, envMapIntensity: 1.3 });
  const woodM = new THREE.MeshStandardMaterial({ color: '#6b4329', roughness: 0.7 });
  // postigos, puerta y alerito del color del personaje: la casa se reconoce de lejos
  const shutM = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const colorM = new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: 0.15 });
  const roofMats = new Map<string, THREE.MeshStandardMaterial>();
  const roofM = (c: string) => { let m = roofMats.get(c); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.05 }); roofMats.set(c, m); } return m; };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.y = ry; me.castShadow = true; me.receiveShadow = true; g.add(me); return me;
  };
  const box = (sx_: number, sy: number, sz_: number, m: THREE.Material, x: number, y: number, z: number) => add(new THREE.BoxGeometry(sx_, sy, sz_), m, x, y, z);
  // ventana apaisada con marco, vidrio, postigos y alféizar; (x,z) sobre la pared, normal local (nx,nz)
  const windowAt = (x: number, y: number, z: number, nx: number, nz: number, w = 1.4, h = 1.15) => {
    const ry = Math.atan2(nx, nz);
    const wg = new THREE.Group(); wg.position.set(x, y, z); wg.rotation.y = ry; g.add(wg);
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number) => { const me = new THREE.Mesh(geo, m); me.position.set(px, py, pz); wg.add(me); };
    put(new THREE.BoxGeometry(w + 0.2, h + 0.2, 0.08), trimM, 0, 0, 0.03);
    put(new THREE.BoxGeometry(w, h, 0.08), glassM, 0, 0, 0.06);
    put(new THREE.BoxGeometry(0.05, h, 0.1), trimM, 0, 0, 0.09);
    put(new THREE.BoxGeometry(w + 0.35, 0.07, 0.22), trimM, 0, -h / 2 - 0.12, 0.1);
    put(new THREE.BoxGeometry(w / 2, h + 0.15, 0.05), shutM, -(w * 0.75 + 0.12), 0, 0.05);
    put(new THREE.BoxGeometry(w / 2, h + 0.15, 0.05), shutM, w * 0.75 + 0.12, 0, 0.05);
  };
  const rings: number[][] = [];
  let top = 0;
  vs.forEach((v, vi) => {
    const xa = X(v.s[1]), xb = X(v.s[0]), za = v.f[0], zb = v.f[1];
    const W = xb - xa, D = zb - za, cx = (xa + xb) / 2, cz = (za + zb) / 2;
    const H = v.floors * FH + 0.25;
    box(W, H + 1, D, wallM, cx, (H + 1) / 2 - 1, cz);
    box(W + 0.08, 1.45, D + 0.08, baseM, cx, -0.275, cz); // zócalo (0.45 m visibles)
    box(W + 0.16, 0.18, D + 0.16, trimM, cx, H - 0.09, cz); // cornisa
    if (v.floors > 1) box(W + 0.06, 0.12, D + 0.06, trimM, cx, FH + 0.05, cz); // moldura entre pisos
    // techo
    const oh = v.roof === 'flat' ? 0 : 0.5;
    const a = W / 2 + oh, b = D / 2 + oh, y = H;
    const C = new THREE.Vector3(cx, y - 1, cz);
    const P = (px: number, py: number, pz: number) => [cx + px, py, cz + pz];
    const rm = roofM(v.roofColor);
    if (v.roof === 'flat') {
      box(W + 0.1, 0.25, D + 0.1, rm, cx, y + 0.12, cz);
      for (const [px, pz, lx, lz] of [[0, D / 2, W + 0.3, 0.2], [0, -D / 2, W + 0.3, 0.2], [W / 2, 0, 0.2, D + 0.3], [-W / 2, 0, 0.2, D + 0.3]]) box(lx, 0.7, lz, wallM, cx + px, y + 0.35, cz + pz);
      top = Math.max(top, y + 0.7);
    } else if (v.roof === 'mono') {
      const r = Math.min(2.2, D * 0.18); // agua hacia atrás, más alto al frente
      const t = [[P(-a, y + r, -b), P(a, y + r, -b), P(a, y, b)], [P(-a, y + r, -b), P(a, y, b), P(-a, y, b)]];
      add(trisGeo(t, C), rm, 0, 0, 0);
      // muros laterales triangulares hasta el techo
      const side = [[P(-W / 2, y, -D / 2), P(-W / 2, y + r * (1 - oh / (2 * b)), -D / 2), P(-W / 2, y, D / 2)], [P(W / 2, y, -D / 2), P(W / 2, y + r * (1 - oh / (2 * b)), -D / 2), P(W / 2, y, D / 2)],
        [P(-W / 2, y, -D / 2), P(W / 2, y, -D / 2), P(W / 2, y + r * (1 - oh / (2 * b)), -D / 2)], [P(-W / 2, y, -D / 2), P(W / 2, y + r * (1 - oh / (2 * b)), -D / 2), P(-W / 2, y + r * (1 - oh / (2 * b)), -D / 2)]];
      add(trisGeo(side, new THREE.Vector3(cx, y, cz)), wallM, 0, 0, 0);
      top = Math.max(top, y + r);
    } else {
      // cumbrera a lo largo del lado más largo (gable/hip) o paralela al frente (gableSide)
      const alongZ = v.roof === 'gableSide' ? false : D >= W;
      const span = alongZ ? a : b, len = alongZ ? b : a;
      const r = Math.min(3.2, span * 0.75);
      const hip = v.roof === 'hip';
      const ins = hip ? Math.min(span, len * 0.45) : 0;
      // en coordenadas (u = a lo largo de la cumbrera, w = transversal)
      const Q = (u: number, yy: number, w: number) => alongZ ? P(w, yy, u) : P(u, yy, w);
      const t: number[][][] = [];
      t.push([Q(-len, y, -span), Q(len, y, -span), Q(len - ins, y + r, 0)], [Q(-len, y, -span), Q(len - ins, y + r, 0), Q(-len + ins, y + r, 0)]);
      t.push([Q(-len, y, span), Q(len, y, span), Q(len - ins, y + r, 0)], [Q(-len, y, span), Q(len - ins, y + r, 0), Q(-len + ins, y + r, 0)]);
      if (hip) { t.push([Q(len, y, -span), Q(len, y, span), Q(len - ins, y + r, 0)], [Q(-len, y, -span), Q(-len, y, span), Q(-len + ins, y + r, 0)]); }
      add(trisGeo(t, C), rm, 0, 0, 0);
      if (!hip) {
        const sp0 = span - oh, rr = r * (sp0 / span), l0 = len - oh;
        add(trisGeo([[Q(l0, y, -sp0), Q(l0, y, sp0), Q(l0, y + rr, 0)], [Q(-l0, y, -sp0), Q(-l0, y, sp0), Q(-l0, y + rr, 0)]], new THREE.Vector3(cx, y, cz)), wallM, 0, 0, 0);
      }
      top = Math.max(top, y + r);
    }
    // ventanas: frente (solo si el volumen asoma al frente), costados y fondo
    const front = za <= f0 + 1.5;
    for (let fl = 0; fl < v.floors; fl++) {
      const wy = fl * FH + 1.45;
      if (front) {
        const slots = Math.max(1, Math.min(3, Math.floor(W / 2.6)));
        for (let k = 0; k < slots; k++) {
          const wx = xa + (W * (k + 0.5)) / slots;
          if (fl === 0 && vi === 0 && Math.abs(wx - X(spec.door)) < 1.4) continue;
          windowAt(wx, wy, za, 0, -1);
        }
      }
      for (const sgn of [-1, 1]) {
        const n = Math.max(1, Math.floor(D / 4));
        for (let k = 0; k < n; k++) windowAt(sgn > 0 ? xb : xa, wy, za + (D * (k + 0.5)) / n, sgn, 0, 1.2, 1.05);
      }
      windowAt(cx, wy, zb, 0, 1, 1.2, 1.05);
    }
    rings.push([xa, za, xb, za, xb, zb, xa, zb]);
  });
  // puerta principal con marco, escalón y alerito
  const v0 = vs[0], dz = v0.f[0], dx = X(spec.door);
  box(1.35, 2.35, 0.1, trimM, dx, 1.17, dz - 0.04);
  box(1.0, 2.15, 0.1, colorM, dx, 1.07, dz - 0.09);
  add(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: '#d8b13a', metalness: 0.8, roughness: 0.3 }), dx - 0.35, 1.05, dz - 0.16);
  box(1.8, 0.16, 0.9, trimM, dx, 0.08, dz - 0.45);
  // toldo del color sobre la puerta
  const awn = box(2.6, 0.08, 1.3, colorM, dx, 2.7, dz - 0.6); awn.rotation.x = -0.25;
  for (const sx_ of [-1.2, 1.2]) box(0.07, 2.6, 0.07, trimM, dx + sx_, 1.3, dz - 1.2);
  if (vs.some((v) => v.floors === 1 && v.f[0] <= f0 + 1.5) && spec.paved) {
    // portón de garage en el frente pavimentado
    const gv = vs.find((v) => v.f[0] <= f0 + 1.5)!;
    const gx = X(gv.s[1]) + 1.7;
    box(2.6, 2.2, 0.08, new THREE.MeshStandardMaterial({ color: '#d9d9d6', roughness: 0.5, metalness: 0.3 }), gx, 1.1, gv.f[0] - 0.05);
  }
  // jardín/patio de frente, cerco bajo (≤1 m) en la línea municipal, caminito
  const lineZ = 1.6, gw = s1 - s0 + 1.2, gx = (X(s0) + X(s1)) / 2, gd = f0 - lineZ;
  if (gd > 0.4) {
    const ground_ = spec.paved ? new THREE.MeshStandardMaterial({ color: '#c9c1b3', roughness: 0.95 }) : new THREE.MeshStandardMaterial({ color: '#6f9e45', roughness: 1 });
    const lawn = box(gw, 0.05, gd, ground_, gx, 0.02, lineZ + gd / 2); lawn.castShadow = false;
    if (!spec.paved) box(1.1, 0.06, gd, new THREE.MeshStandardMaterial({ color: '#d8cdb8', roughness: 0.9 }), dx, 0.04, lineZ + gd / 2);
  }
  const fenceH = spec.fence === 'ligustro' ? 0.95 : 0.9;
  const fenceM = spec.fence === 'ligustro' ? new THREE.MeshStandardMaterial({ color: '#3f6f2c', roughness: 1 }) : new THREE.MeshStandardMaterial({ color: '#2d2f31', roughness: 0.5, metalness: 0.5 });
  const xL = X(s1) - 0.6, xR = X(s0) + 0.6;
  const gate0 = dx - 0.7, gate1 = dx + 0.7;
  const fenceSeg = (x0: number, x1: number) => {
    if (x1 - x0 < 0.2) return;
    if (spec.fence === 'ligustro') box(x1 - x0, fenceH, 0.6, fenceM, (x0 + x1) / 2, fenceH / 2, lineZ + 0.3);
    else {
      box(x1 - x0, 0.4, 0.2, trimM, (x0 + x1) / 2, 0.2, lineZ + 0.1);
      box(x1 - x0, 0.05, 0.05, fenceM, (x0 + x1) / 2, fenceH, lineZ + 0.1);
      for (let x = x0 + 0.1; x < x1; x += 0.14) box(0.03, fenceH - 0.4, 0.03, fenceM, x, 0.4 + (fenceH - 0.4) / 2, lineZ + 0.1);
    }
  };
  if (gd > 0.4) { fenceSeg(xL, gate0); fenceSeg(gate1, xR); }
  // canteros con flores al pie de la fachada
  if (!spec.paved) {
    const flowers = ['#ff5c8a', '#ffd23f', '#ffffff', '#b06cff'];
    const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 24);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    const fa = X(v0.s[1]) + 0.3, fb = X(v0.s[0]) - 0.3;
    for (let i = 0; i < 24; i++) {
      let x = fa + ((fb - fa) * i) / 23; if (Math.abs(x - dx) < 0.9) x += x < dx ? -0.9 : 0.9;
      m4.makeTranslation(x, 0.22 + (i % 3) * 0.05, dz - 0.45 - (i % 2) * 0.3); fl.setMatrixAt(i, m4); fl.setColorAt(i, col.set(flowers[i % flowers.length]));
    }
    g.add(fl);
  }
  // árbol del jardín (si la foto muestra uno)
  if (spec.tree) {
    const [ts, tf] = spec.tree;
    add(new THREE.CylinderGeometry(0.18, 0.25, 3.2, 6), new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 1 }), X(ts), 1.6, tf);
    add(new THREE.IcosahedronGeometry(3.2, 1), new THREE.MeshStandardMaterial({ color: '#3f6a2e', roughness: 0.9, flatShading: true }), X(ts), 5.2, tf);
  }
  // mástil con banderín del color del personaje
  const poleX = Math.abs(X(s1) + 0.4 - dx) < 1.6 ? X(s0) - 0.4 : X(s1) + 0.4, poleZ = lineZ + Math.max(0.6, gd * 0.5);
  add(new THREE.CylinderGeometry(0.06, 0.06, 7, 6), trimM, poleX, 3.5, poleZ);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
  flag.position.set(poleX + 0.9, 6.4, poleZ); g.add(flag);
  // ícono flotante sobre la casa
  const iconMat = new THREE.SpriteMaterial({ map: homeIconTexture(color), depthWrite: false });
  const icon = new THREE.Sprite(iconMat);
  icon.renderOrder = 20;
  const iconY = top + 4;
  const hx = (X(s0) + X(s1)) / 2, hz = (f0 + f1) / 2;
  icon.position.set(hx, iconY, hz); icon.scale.setScalar(4); g.add(icon);
  // haz de luz suave del color (se ve desde el vuelo; a pie no aparece)
  const beamH = 60;
  // (MeshBasicMaterial con alphaMap: respeta el logarithmicDepthBuffer, a diferencia de un ShaderMaterial propio)
  const grad = document.createElement('canvas'); grad.width = 4; grad.height = 128;
  const gg = grad.getContext('2d')!; const lg = gg.createLinearGradient(0, 0, 0, 128);
  lg.addColorStop(1, '#ffffff'); lg.addColorStop(0.92, '#d0d0d0'); lg.addColorStop(0.5, '#a0a0a0'); lg.addColorStop(0, '#202020'); // uv.y=1 arriba
  gg.fillStyle = lg; gg.fillRect(0, 0, 4, 128);
  const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.92), alphaMap: new THREE.CanvasTexture(grad), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, beamH, 20, 1, true), beamMat);
  beam.position.set(hx, top + beamH / 2 - 1, hz); beam.renderOrder = 19; beam.visible = false; g.add(beam);
  // foto opcional de la fachada: public/homes/<id>.jpg (si existe, cubre el frente del volumen principal)
  const W0 = v0.s[1] - v0.s[0], H0 = v0.floors * FH + 0.25;
  // solo se pide si el manifiesto public/homes/index.json (lista de ids con foto) la nombra: nada de pedidos a ciegas
  void homePhotoIds().then((ids) => {
    if (!ids.includes(id)) return;
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}homes/${id}.jpg`, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      const ph = new THREE.Mesh(new THREE.PlaneGeometry(W0, H0), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
      ph.position.set((X(v0.s[0]) + X(v0.s[1])) / 2, H0 / 2, v0.f[0] - 0.2); ph.rotation.y = Math.PI;
      g.add(ph); ph.updateMatrixWorld(true);
    }, undefined, () => { /* sin foto: queda la fachada procedural */ });
  });
  mergeStatic(g, new Set([flag, beam]));
  // mapa real: aro de color en el piso de la vereda (la casa modelada no se dibuja encima de la real)
  const spot = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
  spot.position.set(0, 0.08, 0); spot.renderOrder = 18; spot.visible = false; g.add(spot);
  g.updateMatrixWorld(true);
  const beamWorld = new THREE.Vector3();
  const toW = (x: number, z: number) => { const p = new THREE.Vector3(x, 0, z).applyMatrix4(g.matrixWorld); return [p.x, p.z]; };
  const mainR = rings[0];
  const ring = [...toW(mainR[0], mainR[1]), ...toW(mainR[2], mainR[3]), ...toW(mainR[4], mainR[5]), ...toW(mainR[6], mainR[7])];
  const extra = rings.slice(1).map((r) => [...toW(r[0], r[1]), ...toW(r[2], r[3]), ...toW(r[4], r[5]), ...toW(r[6], r[7])]);
  const c = toW((X(s0) + X(s1)) / 2, (f0 + f1) / 2);
  let markersOnly = false;
  return {
    group: g, ring, extra, top: y0 + top, center: { x: c[0], z: c[1] },
    /** modo mundo real (Google): solo el haz y el ícono, sin la casita procedural */
    setMarkersOnly(on: boolean) {
      if (on === markersOnly) return;
      markersOnly = on;
      for (const ch of g.children) if (ch !== icon && ch !== beam) ch.visible = ch === spot ? on : !on;
    },
    /** altura (mundo) del piso real en la vereda: ahí va el aro */
    setFloorY(y: number) { spot.position.y = y - y0 + 0.08; },
    /** camH = altura de la cámara sobre SU suelo (a pie ~1.6 m). */
    update(t: number, cam?: THREE.Vector3, camH = 0) {
      flag.rotation.y = Math.sin(t * 3) * 0.25;
      let s = 4, up = 0;
      if (cam) {
        const wp = beamWorld.set(c[0], y0 + iconY, c[1]);
        const d = cam.distanceTo(wp);
        // volando: tamaño angular mínimo (~5°) para encontrarla desde el águila; a pie, chico y normal
        const k = Math.min(1, Math.max(0, (camH - 10) / 25));
        s = 4 + Math.max(0, d * 0.09 - 4) * k;
        up = (s - 4) * 0.5;
        beamMat.opacity = 0.85 * k; beam.visible = k > 0.01;
        iconMat.depthTest = k < 0.3; // volando: siempre visible por encima de techos y árboles
      }
      icon.scale.setScalar(s);
      icon.position.y = iconY + up + Math.sin(t * 2) * 0.4;
    },
  };
}

/**
 * Franja costera: curva de nivel del agua sobre la grilla de alturas (marching squares), suavizada (Chaikin),
 * con una cinta de arena/barro que se desvanece hacia el agua y hacia tierra, y matas de juncos.
 */
export function buildShore(grid: { x0: number; z0: number; step: number; nx: number; nz: number }, ground: (x: number, z: number) => number, waterY: number, low: boolean): THREE.Group {
  const g = new THREE.Group(); g.name = 'costa';
  const { x0, z0, step, nx, nz } = grid;
  const L = waterY + 0.05;
  const H = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = ground(x0 + i * step, z0 + j * step) - L;
  // segmentos: cada uno une dos aristas de celda (id de arista -> punto)
  const pt = new Map<number, [number, number]>();
  const edgeId = (i: number, j: number, vert: boolean) => (j * nx + i) * 2 + (vert ? 1 : 0);
  const cross = (i: number, j: number, vert: boolean): number => {
    const a = H[j * nx + i], b = vert ? H[(j + 1) * nx + i] : H[j * nx + i + 1];
    const t = a / (a - b), id = edgeId(i, j, vert);
    if (!pt.has(id)) pt.set(id, vert ? [x0 + i * step, z0 + (j + t) * step] : [x0 + (i + t) * step, z0 + j * step]);
    return id;
  };
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => { (adj.get(a) ?? adj.set(a, []).get(a)!).push(b); (adj.get(b) ?? adj.set(b, []).get(b)!).push(a); };
  for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) {
    const s0 = H[j * nx + i] > 0, s1 = H[j * nx + i + 1] > 0, s2 = H[(j + 1) * nx + i + 1] > 0, s3 = H[(j + 1) * nx + i] > 0;
    const e: number[] = [];
    if (s0 !== s1) e.push(cross(i, j, false));
    if (s1 !== s2) e.push(cross(i + 1, j, true));
    if (s3 !== s2) e.push(cross(i, j + 1, false));
    if (s0 !== s3) e.push(cross(i, j, true));
    if (e.length === 2) link(e[0], e[1]);
    else if (e.length === 4) { link(e[0], e[1]); link(e[2], e[3]); }
  }
  // encadenar en polilíneas
  const used = new Set<number>();
  const lines: [number, number][][] = [];
  const order = [...adj.keys()].sort((a, b) => (adj.get(a)!.length === 1 ? 0 : 1) - (adj.get(b)!.length === 1 ? 0 : 1)); // extremos primero
  for (const start of order) {
    if (used.has(start)) continue;
    let cur = start, prev = -1;
    const line: [number, number][] = [];
    while (cur !== -1 && !used.has(cur)) {
      used.add(cur); line.push(pt.get(cur)!);
      const nb = (adj.get(cur) ?? []).find((n) => n !== prev && !used.has(n));
      prev = cur; cur = nb ?? -1;
    }
    if (line.length >= 4) lines.push(line);
  }
  // suavizado Chaikin (2 pasadas)
  const chaikin = (p: [number, number][]) => {
    const o: [number, number][] = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i], b = p[i + 1];
      o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    o.push(p[p.length - 1]); return o;
  };
  const sand = new THREE.Color('#b8a47c'), mud = new THREE.Color('#8a7c5c'), wet = new THREE.Color('#6b6250'), grassy = new THREE.Color('#7f8d55'), cc = new THREE.Color();
  // salida en teselas de 400 m (visibilidad por distancia desde World.update: la costa entera son decenas de km)
  const T = 400;
  type Tile = { pos: number[]; col: number[]; idx: number[]; reeds: THREE.Matrix4[]; reedCol: string[]; cx: number; cz: number };
  const REED_COLS = ['#6f7f3c', '#82904a', '#9a9a58', '#a99d62', '#5e7034'];
  const tiles = new Map<string, Tile>();
  const tileAt = (x: number, z: number) => {
    const ix = Math.floor(x / T), iz = Math.floor(z / T), k = ix + '_' + iz;
    let t = tiles.get(k); if (!t) tiles.set(k, (t = { pos: [], col: [], idx: [], reeds: [], reedCol: [], cx: (ix + 0.5) * T, cz: (iz + 0.5) * T }));
    return t;
  };
  let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3();
  // el corte real agua/terreno sigue los triángulos de la grilla de 20 m (zigzag de varios metros): la cinta lo tapa
  const OFF = [-9, -4, 0, 5, 11, 17, 25], AL = [0, 0.9, 0.97, 0.97, 0.85, 0.45, 0], LIFT = [0.03, 0.06, 0.1, 0.12, 0.12, 0.12, 0.12], NP = OFF.length;
  for (const raw of lines) {
    let len = 0; for (let i = 0; i + 1 < raw.length; i++) len += Math.hypot(raw[i + 1][0] - raw[i][0], raw[i + 1][1] - raw[i][1]);
    if (len < 80) continue; // islotes/charcos de la grilla: sin cinta
    // suavizado y remuestreo cada ~4 m (la cinta tiene que quedar por encima de los triángulos de 20 m del suelo)
    const p0 = chaikin(raw), p: [number, number][] = [p0[0]];
    for (let i = 1; i < p0.length; i++) {
      const a = p0[i - 1], b = p0[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(L / 4));
      for (let k = 1; k <= m; k++) p.push([a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m]);
    }
    const gMax = (x: number, z: number) => Math.max(ground(x, z), ground(x + 2.5, z), ground(x - 2.5, z), ground(x, z + 2.5), ground(x, z - 2.5), ground(x + 4, z + 4), ground(x - 4, z - 4), ground(x + 4, z - 4), ground(x - 4, z + 4));
    // perfil por punto: NP vértices (agua → orilla → tierra)
    const prof: number[][] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      let nxl = -dz, nzl = dx; // normal: hacia tierra
      if (ground(p[i][0] + nxl * 4, p[i][1] + nzl * 4) < ground(p[i][0] - nxl * 4, p[i][1] - nzl * 4)) { nxl = -nxl; nzl = -nzl; }
      const [x, z] = p[i];
      // color: manchas a lo largo de la costa (arena seca / barro / restos de pasto), franja mojada más oscura junto al agua
      const nA = 0.5 + 0.5 * Math.sin(x * 0.051 + Math.sin(z * 0.037) * 2.3) * Math.cos(z * 0.043 - x * 0.019);
      const nB = 0.5 + 0.5 * Math.sin(x * 0.17 + z * 0.13 + Math.sin(x * 0.07) * 1.7);
      // ancho de la playa: hasta donde el suelo sube ~1,2 m sobre el agua (en la barranca la cinta se angosta y no trepa)
      let wmax = 3;
      while (wmax < 25 && ground(x + nxl * (wmax + 1), z + nzl * (wmax + 1)) < waterY + 1.2) wmax++;
      const sc2 = wmax / 25;
      const v: number[] = [];
      for (let k = 0; k < NP; k++) {
        const o = OFF[k] > 0 ? OFF[k] * sc2 : OFF[k];
        const px = x + nxl * o, pz = z + nzl * o;
        // pegada al suelo: 7-11 cm sobre groundHeight (apenas arriba del suelo maqueta, que va a +5 cm); nunca flota
        const gl = ground(px, pz);
        const y = k === 0 ? waterY + LIFT[0] : Math.max(waterY + LIFT[k], Math.min(gMax(px, pz), gl + 0.04) + 0.07);
        cc.copy(sand).lerp(mud, Math.min(1, nA * 0.9 + (rnd() - 0.5) * 0.25));
        if (k <= 2) cc.multiplyScalar(0.72 + 0.1 * nB).lerp(wet, 0.35); // mojada
        else if (k >= 4) cc.lerp(grassy, Math.max(0, nB - 0.35) * (k - 3) * 0.35); // pasto ralo hacia tierra
        cc.multiplyScalar(0.9 + rnd() * 0.16);
        v.push(px, y, pz, cc.r, cc.g, cc.b, AL[k]);
      }
      prof.push(v);
      // juncos: matas en la orilla (un poco adentro del agua y en el barro)
      // juncales: más densos donde el barro manda
      if (rnd() < (low ? 0.3 : 0.45) + nA * 0.3) for (let t = 1 + Math.floor(rnd() * (low ? 2 : 3)); t > 0; t--) {
        const off = -1.5 + rnd() * 5, sl = (rnd() - 0.5) * 3, rx = x + nxl * off - nzl * sl, rz = z + nzl * off + nxl * sl;
        q.setFromAxisAngle(Y, rnd() * 6.28);
        const s = 1.0 + rnd() * 0.9;
        const tl = tileAt(rx, rz);
        tl.reeds.push(m4.clone().compose(new THREE.Vector3(rx, Math.max(waterY, ground(rx, rz)), rz), q, sc.set(s, s * (0.8 + rnd() * 0.6), s)));
        tl.reedCol.push(REED_COLS[Math.floor(rnd() * REED_COLS.length)]);
      }
    }
    for (let i = 0; i + 1 < p.length; i++) {
      const t = tileAt((p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2), base = t.pos.length / 3;
      for (const v of [prof[i], prof[i + 1]]) for (let k = 0; k < NP; k++) { t.pos.push(v[k * 7], v[k * 7 + 1], v[k * 7 + 2]); t.col.push(v[k * 7 + 3], v[k * 7 + 4], v[k * 7 + 5], v[k * 7 + 6]); }
      for (let k = 0; k < NP - 1; k++) { const a = base + k, b2 = a + NP; t.idx.push(a, a + 1, b2, a + 1, b2 + 1, b2); }
    }
  }
  const ribbonMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.95, side: THREE.DoubleSide });
  // mata de juncos: 11 hojas (triángulos) en abanico, 1-2 m
  const rp: number[] = [];
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2 + (k % 2) * 0.3, lean = 0.15 + (k % 3) * 0.14, h = 1.0 + ((k * 7) % 5) * 0.22;
    const bx = Math.cos(a) * (0.08 + (k % 2) * 0.1), bz = Math.sin(a) * (0.08 + (k % 2) * 0.1), px = -Math.sin(a) * 0.09, pz = Math.cos(a) * 0.09;
    rp.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.computeVertexNormals();
  const reedMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide });
  const rcol = new THREE.Color();
  for (const t of tiles.values()) {
    if (t.idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(t.col, 4));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(t.pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setIndex(t.idx); geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, ribbonMat);
      mesh.renderOrder = 1; mesh.receiveShadow = !low; mesh.name = 'cinta'; mesh.userData = { cx: t.cx, cz: t.cz, kind: 'ribbon' };
      g.add(mesh);
    }
    if (t.reeds.length) {
      const im = new THREE.InstancedMesh(rg, reedMat, t.reeds.length);
      t.reeds.forEach((mm, i) => { im.setMatrixAt(i, mm); im.setColorAt(i, rcol.set(t.reedCol[i])); });
      im.computeBoundingSphere(); im.name = 'juncos'; im.userData = { cx: t.cx, cz: t.cz, kind: 'reeds' }; g.add(im);
    }
  }
  return g;
}
