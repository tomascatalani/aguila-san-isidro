// Descarga (con caché) datos crudos de la API de OSM por celdas. Usado por fetch-osm.mjs.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
const run = promisify(execFile);
const UA = 'aguila-san-isidro-game/0.1 (juego familiar sin fines de lucro)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Usamos curl (respeta HTTPS_PROXY y está en Linux/macOS/Windows 10+).
export async function httpGet(url, outFile) {
  const { stdout } = await run('curl', ['-sS', '-L', '--compressed', '-A', UA, '-o', outFile, '-w', '%{http_code}', '--max-time', '180', url], { maxBuffer: 1 << 20 });
  return Number(stdout.trim());
}

/** Devuelve lista de archivos XML (una por celda, subdividiendo si la API se queja por exceso de nodos). */
export async function downloadCells(bounds, cellDeg, cacheDir) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const files = [];
  const queue = [];
  // celdas alineadas a una grilla global (múltiplos de cellDeg): ampliar BOUNDS reutiliza la caché
  const k0 = Math.floor(bounds.south / cellDeg + 1e-6), k1 = Math.ceil(bounds.north / cellDeg - 1e-6);
  const j0 = Math.floor(bounds.west / cellDeg + 1e-6), j1 = Math.ceil(bounds.east / cellDeg - 1e-6);
  for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++)
    queue.push([j * cellDeg, k * cellDeg, (j + 1) * cellDeg, (k + 1) * cellDeg]);
  let i = 0;
  while (queue.length) {
    const b = queue.shift().map((v) => +v.toFixed(6));
    const file = path.join(cacheDir, `osm_${b.join('_')}.xml`);
    i++;
    if (fs.existsSync(file) && fs.statSync(file).size > 100) { files.push(file); continue; }
    const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${b.join(',')}`;
    let ok = false;
    for (let attempt = 0; attempt < 5 && !ok; attempt++) {
      const tmp = file + '.part';
      let code = 0;
      try { code = await httpGet(url, tmp); } catch (e) { console.warn('  error de red', e.message); }
      if (code === 200) { fs.renameSync(tmp, file); ok = true; break; }
      if (code === 400) {
        // demasiados nodos: subdividir en 4
        const [w, s, e, n] = b; const mx = (w + e) / 2, my = (s + n) / 2;
        queue.push([w, s, mx, my], [mx, s, e, my], [w, my, mx, n], [mx, my, e, n]);
        console.log(`  celda ${b} demasiado grande, subdivido`);
        ok = null; break;
      }
      console.warn(`  HTTP ${code} en ${url}, reintento ${attempt + 1}`);
      await sleep(3000 * (attempt + 1));
    }
    if (ok) { files.push(file); console.log(`[${i}] ${path.basename(file)} ${(fs.statSync(file).size / 1e6).toFixed(1)} MB (quedan ${queue.length})`); }
    else if (ok === false) throw new Error('No pude bajar ' + url);
    await sleep(1000);
  }
  return files;
}
