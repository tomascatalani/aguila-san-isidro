// Verificación del mapa real (Google): la nena nunca bajo el piso visible.
// Con el juego corriendo (npx vite --port 5317) y acceso a Cesium ion (proxy del entorno en HTTPS_PROXY):
//   NODE_PATH=<node_modules con playwright> node scripts/check-real.cjs [puerto] [espera_max_ms] [getarget]
// Para cada lugar: lleva a la nena, espera, y mide en su punto y en una grilla de 5×5 alrededor:
//   visible = raycast vertical directo (THREE.Raycaster, sin caché ni BVH) contra las teselas de Google en escena,
//   api = groundHeight / surfaceHeight del mundo, nena = player.position.y, origen (malla / respaldo) y mezcla.
// Sale con código 1 si la nena (o la API a pie) queda más de 0,15 m bajo la superficie visible.
const { chromium } = require('playwright');
(async () => {
  const [port = '5317', maxWait = '420000', target = '20'] = process.argv.slice(2);
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
  });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:${port}/?tiles=google&debug&getarget=${target}`);
  const t0 = Date.now();
  for (;;) {
    await page.waitForTimeout(10000);
    const ok = await page.evaluate(() => { const w = window.__game?.world; return !!w && w.realAvailable && w.debug?.mode() === 'google'; });
    if (ok) break;
    if (Date.now() - t0 > +maxWait) { console.log('Google no quedó disponible a tiempo'); await browser.close(); process.exit(2); }
  }
  console.log(`Google visible a los ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const places = [['plaza-mitre', 0, 0], ['casa-barbara', 0, 0], ['casa-tom', 0, 0], ['paseo-tranvias', 0, 0], ['rio', 0, 0], ['catedral', 6, 6]];
  const rows = [];
  for (const [id, ox, oz] of places) {
    const r = await page.evaluate(async ([id, ox, oz]) => {
      const res = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\.vite\/deps\/three\.js/.test(n));
      const T = await import(res);
      const g = window.__game, w = g.world, gt = w.debug.google;
      const l = w.landmarks.find((q) => q.id === id);
      const x = l.x + ox, z = l.z + oz;
      g.player.position.set(x, w.groundHeight(x, z) + 1.5, z);
      await new Promise((ok) => setTimeout(ok, 9000));
      const rc = new T.Raycaster();
      const visible = (px, pz) => {
        rc.set(new T.Vector3(px, 3000, pz), new T.Vector3(0, -1, 0)); rc.far = 6000;
        const h = rc.intersectObject(gt.tiles.group, true)[0];
        return h ? h.point.y : null;
      };
      const P = g.player.position;
      // piso visible caminable: desde 3 m sobre la nena (una copa o un alero por encima no cuentan)
      const visibleWalk = (px, pz, fromY) => { rc.set(new T.Vector3(px, fromY, pz), new T.Vector3(0, -1, 0)); rc.far = 400; const h = rc.intersectObject(gt.tiles.group, true)[0]; return h ? h.point.y : null; };
      const vis = visibleWalk(P.x, P.z, Math.max(P.y, w.groundHeight(P.x, P.z)) + 3);
      const q = w.gcol ? w.gcol.query(P.x, P.z) : undefined;
      let gridMin = Infinity, gridN = 0, gridBad = 0;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const px = Math.floor(P.x + i * 3) + 0.5, pz = Math.floor(P.z + j * 3) + 0.5; // centro de celda (resolución de la API: 1 m)
        if (w.isBlocked(px, pz)) continue; // dentro de algo: no se camina ahí
        const v = visibleWalk(px, pz, w.groundHeight(px, pz) + 3); if (v === null) continue;
        const d = w.groundHeight(px, pz) - v; gridN++; gridMin = Math.min(gridMin, d); if (d < -0.15) gridBad++;
      }
      // vuelo: el piso de vuelo (surfaceHeight) nunca bajo el tope visible (techos, copas)
      let sMin = Infinity, sN = 0, sBad = 0;
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
        const px = Math.floor(P.x + i * 7) + 0.5, pz = Math.floor(P.z + j * 7) + 0.5, v = visible(px, pz); if (v === null) continue;
        const d = w.surfaceHeight(px, pz) - v; sN++; sMin = Math.min(sMin, d); if (d < -0.15) sBad++;
      }
      return {
        id, x: +P.x.toFixed(1), z: +P.z.toFixed(1), vuelo: `${sN} pts, min surface-visible ${sMin === Infinity ? '-' : sMin.toFixed(2)}, malos ${sBad}`,
        visible: vis === null ? null : +vis.toFixed(2), apiGround: +w.groundHeight(P.x, P.z).toFixed(2), apiSurface: +w.surfaceHeight(P.x, P.z).toFixed(2),
        nena: +P.y.toFixed(2), cam: +g.camera.position.y.toFixed(1), origen: q ? 'malla' : q === null ? 'respaldo' : 'horneado', mezcla: +w.gBlend.toFixed(2),
        baked: +w.bakedGround(P.x, P.z).toFixed(2), safety: w.safetyFixes ?? 0,
        grid: `${gridN} pts, min api-visible ${gridMin === Infinity ? '-' : gridMin.toFixed(2)}, malos ${gridBad}`,
      };
    }, [id, ox, oz]);
    rows.push(r);
    console.log(JSON.stringify(r));
  }
  console.log('\nlugar            visible   api-suelo  nena   (nena - visible)  origen');
  for (const r of rows) console.log(`${r.id.padEnd(16)} ${String(r.visible).padStart(7)} ${String(r.apiGround).padStart(9)} ${String(r.nena).padStart(7)} ${r.visible === null ? '   -' : (r.nena - r.visible).toFixed(2).padStart(8)}         ${r.origen} (${r.mezcla})`);
  await browser.close();
  const fail = rows.some((r) => r.visible !== null && r.nena < r.visible - 0.15) || rows.some((r) => !r.grid.includes('malos 0') || !r.vuelo.endsWith('malos 0'));
  console.log(fail ? 'FALLA: la nena (o el suelo de la API) queda bajo la superficie visible' : 'OK');
  process.exit(fail ? 1 : 0);
})();
