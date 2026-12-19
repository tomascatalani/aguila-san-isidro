// Verificación automática "lo sólido se ve": con el juego corriendo (npx vite --port 5317), lleva a la nena a varios
// lugares y muestrea isBlocked en 30 m alrededor; cada punto bloqueado tiene que tener geometría visible (raycast contra
// la escena dibujada, sin suelo, calles ni copas) y, al revés, cada auto/tronco dibujado cerca tiene que bloquear.
// Uso: NODE_PATH=<node_modules con playwright> node scripts/check-solidos.cjs [low|high] [game|dev] [lugares,...] [puerto]
// Sale con código 1 si hay inconsistencias.
const { chromium } = require('playwright');
const VC = String.raw`async (R) => {
  const g = window.__game || null;
  const w = g ? g.world : window.__world;
  const { scene, camera } = g ? g : window.__three;
  const THREE = (window.__three && window.__three.THREE) || await import("/node_modules/three/build/three.module.js");
  const P = g ? g.player.position : camera.position;
  const ground = (x, z) => w.groundHeight(x, z);
  // objetos visibles candidatos (sin suelo, calles, agua ni copas)
  const objs = [];
  const skipName = /maqueta-ground|satellite-terrain|calles|cinta|costa|^rio$|google/;
  scene.updateMatrixWorld(true);
  scene.traverseVisible((o) => {
    if (!o.isMesh) return;
    let n = o; while (n) { if (skipName.test(n.name || '')) return; n = n.parent; }
    if (w.mats && (o.material === w.mats.crown || o.material === w.mats.grass || o.material === w.mats.paving)) return;
    if (o.name === 'near-crowns') return;
    if (o.isInstancedMesh) { o.computeBoundingSphere(); o.computeBoundingBox(); }
    objs.push(o);
  });
  const rc = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const hitVisible = (x, z, top, trunk) => {
    const g0 = ground(x, z);
    rc.set(new THREE.Vector3(x, top + 6, z), down); rc.far = top + 6 - g0;
    for (const h of rc.intersectObjects(objs, false)) if (h.point.y > g0 + 0.3) return h.object.name || h.object.parent?.name || h.object.type;
    // horizontales (troncos, paredes cuando se arranca adentro)
    for (let a = 0; a < 8; a++) {
      const dx = Math.cos(a * Math.PI / 4), dz = Math.sin(a * Math.PI / 4);
      rc.set(new THREE.Vector3(x - dx * 1.5, g0 + 0.7, z - dz * 1.5), new THREE.Vector3(dx, 0, dz)); rc.far = 1.9;
      const hs = rc.intersectObjects(objs, false); if (hs.length) return (hs[0].object.name || hs[0].object.type) + '~h';
    }
    return null;
  };
  const cause = (x, z) => {
    const s = w.solids.find(x, z); if (s) return { c: 'solido', top: s.top + (s.ridge || 0) };
    const pt = w.propTop(x, z);
    if (pt > -Infinity) {
      const a = w.props.get((Math.floor(x / 4) + 4096) * 8192 + (Math.floor(z / 4) + 4096)); let kind = 'prop';
      for (let i = 0; i < a.length; i += 7) { const dx = x - a[i], dz = z - a[i + 1]; const u = dx * a[i + 4] - dz * a[i + 5], v = dx * a[i + 5] + dz * a[i + 4]; if (Math.abs(u) <= a[i + 2] && Math.abs(v) <= a[i + 3]) { kind = a[i + 2] === 0.92 ? 'auto' : a[i + 3] <= 0.3 && a[i + 2] > 1 ? 'cerco' : 'plaza'; break; } }
      return { c: kind, top: pt };
    }
    return { c: 'tronco', top: ground(x, z) + 2.5 };
  };
  const bad = {}, ok = {}, ex = [];
  for (let x = -R; x <= R; x += 0.5) for (let z = -R; z <= R; z += 0.5) {
    if (x * x + z * z > R * R) continue;
    const px = P.x + x, pz = P.z + z;
    if (!w.isBlocked(px, pz)) continue;
    const c = cause(px, pz);
    const v = hitVisible(px, pz, c.top, c.c === 'tronco');
    if (v) ok[c.c] = (ok[c.c] || 0) + 1; else { bad[c.c] = (bad[c.c] || 0) + 1; if (ex.length < 6) ex.push([c.c, +px.toFixed(1), +pz.toFixed(1)]); }
  }
  // al revés: autos y troncos dibujados cerca que no bloquean
  const m4 = new THREE.Matrix4(), v3 = new THREE.Vector3();
  let carsDrawn = 0, carsFree = 0, trunksDrawn = 0, trunksFree = 0;
  scene.traverseVisible((o) => {
    if (!o.isInstancedMesh) return;
    const isCar = o.name === 'near-cars', isTrunk = w.mats && o.material === w.mats.trunk;
    if (!isCar && !isTrunk) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4); v3.setFromMatrixPosition(m4).applyMatrix4(o.matrixWorld);
      if (Math.hypot(v3.x - P.x, v3.z - P.z) > R) continue;
      if (isCar) { carsDrawn++; if (!w.isBlocked(v3.x, v3.z)) carsFree++; } else { trunksDrawn++; if (!w.isBlocked(v3.x, v3.z)) trunksFree++; }
    }
  });
  return { at: [+P.x.toFixed(1), +P.z.toFixed(1)], bad, ok, ex, carsDrawn, carsFree, trunksDrawn, trunksFree };
}`;
(async () => {
  const [q = 'low', mode = 'game', places = 'casa-barbara,casa-tom,casa-giuli,plaza-mitre,catedral,estacion-mitre,puerto,quinta-pueyrredon', port = '5317'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(mode === 'game' ? `http://localhost:${port}/?q=${q}&debug&keepgeo` : `http://localhost:${port}/src/world/dev.html?q=${q}&keepgeo`);
  await page.waitForTimeout(35000);
  let totalBad = 0;
  for (const id of places.split(',')) {
    const r = await page.evaluate(async ([id, VC]) => {
      const g = window.__game; const w = g ? g.world : window.__world;
      const l = w.landmarks.find((q) => q.id === id);
      if (g) { g.player.position.set(l.x, w.groundHeight(l.x, l.z), l.z); }
      else window.__place(id, 1.7, 6, 0, 0, 0);
      await new Promise((res) => setTimeout(res, 3500));
      return await (eval(VC))(30);
    }, [id, VC]);
    const nb = Object.values(r.bad).reduce((a, b) => a + b, 0); totalBad += nb + r.carsFree + r.trunksFree;
    console.log(id.padEnd(18), JSON.stringify(r));
  }
  console.log('TOTAL inconsistencias', totalBad);
  await browser.close();
  process.exit(totalBad ? 1 : 0);
})();
