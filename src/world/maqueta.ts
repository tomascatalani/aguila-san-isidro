// Suelo "maqueta": cobertura del suelo horneada desde OSM (public/data/ground/*.png, 2 m/px) sobre la elevación horneada.
// No usa ninguna URL externa: es el suelo del modo sin red y el suelo a pie cuando hay satélite.
import * as THREE from 'three';
import { DATA_URL, type Meta } from './data';

/** el sol de la tarde es fuerte: el mapa pintado se oscurece un poco para no quedar lavado */
const GROUND_TINT = '#b4b8aa';

export interface GroundMeta { size: number; res: number; keys: string[]; lot: string; garden: string; overview: { file: string; x0: number; z0: number; x1: number; z1: number } }

interface GChunk { key: string; x0: number; z0: number; mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; state: 0 | 1 | 2 | 3; fails?: number; retryAt?: number; gpuFree?: boolean } // 0 sin pedir, 1 cargando, 2 lista, 3 falló

function hash(x: number, z: number) { let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Textura de detalle gris (media ~0.5): grano de tierra/pasto que se multiplica en mundo cada 6 m. */
function detailTexture(): THREE.Texture {
  const S = 128; const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!; const img = g.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    // ruido periódico (tileable) en dos escalas + grano
    const n1 = vnoiseP(i / 16, j / 16, 8), n2 = vnoiseP(i / 4, j / 4, 32);
    const v = 0.5 + (n1 - 0.5) * 0.5 + (n2 - 0.5) * 0.35 + (hash(i * 7 + 1, j * 13 + 5) - 0.5) * 0.25;
    const b = Math.max(0, Math.min(255, Math.round(v * 255)));
    const o = (j * S + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  return t;
}
function vnoiseP(x: number, z: number, p: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const H = (a: number, b: number) => hash(((a % p) + p) % p, ((b % p) + p) % p);
  const a = H(ix, iz), b = H(ix + 1, iz), c = H(ix, iz + 1), d = H(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export class MaquetaGround {
  readonly group = new THREE.Group();
  private chunks: GChunk[] = [];
  private loader = new THREE.TextureLoader();
  private inflight = 0;
  private detail = detailTexture();
  /** borde difuso del círculo cercano (xz de la cámara, radio, ancho): afuera manda el satélite. z = 0: sin borde. */
  readonly fade = { value: new THREE.Vector4(0, 0, 0, 1) };
  private far: THREE.Mesh;
  private gm: GroundMeta;
  private hstep: number;
  /** distancia hasta la que se dibujan los chunks de 2 m/px (más allá, el suelo lejano de una sola malla). */
  viewDist: number;
  loaded = 0;
  failed = 0;

  constructor(meta: Meta & { ground?: GroundMeta }, private ground: (x: number, z: number) => number, private waterY: number, private low: boolean, private anisotropy: number) {
    this.group.name = 'maqueta-ground';
    this.gm = meta.ground!;
    this.hstep = meta.height.step;
    this.viewDist = low ? 1000 : 2000;
    const S = this.gm.size;
    for (const key of this.gm.keys) {
      const [ix, iz] = key.split('_').map(Number);
      const x0 = ix * S, z0 = iz * S;
      const mat = this.makeMaterial(null);
      const mesh = new THREE.Mesh(this.chunkGeometry(x0, z0), mat);
      mesh.position.set(x0, 0, z0);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.name = 'ground ' + key;
      this.group.add(mesh);
      this.chunks.push({ key, x0, z0, mesh, mat, state: 0 });
    }
    this.far = this.farMesh();
    this.group.add(this.far);
  }

  get ready(): boolean { return this.chunks.every((c) => c.state >= 2); }

  private makeMaterial(map: THREE.Texture | null): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ map, color: map ? GROUND_TINT : new THREE.Color(this.gm.lot).multiply(new THREE.Color(GROUND_TINT)), vertexColors: true, roughness: 0.97, metalness: 0, envMapIntensity: 0.55 });
    const detail = this.detail, fade = this.fade;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = { value: detail };
      sh.uniforms.uFade = fade;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDetUv;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDetUv = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vDetUv;\nuniform sampler2D detailMap;\nuniform vec4 uFade;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          // borde del círculo cercano: tramado (sin transparencia ni orden) que deja ver el satélite de abajo
          if (uFade.z > 0.0) {
            float fd = (length(vDetUv - uFade.xy) - (uFade.z - uFade.w)) / uFade.w;
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (fd > ign) discard;
          }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          // pasto: grano fino y nítido (a pie no tiene que verse una mancha); pisos: grano suave
          float green = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 9.0, 0.0, 1.0);
          float dFine = texture2D(detailMap, vDetUv / 1.3).r * 0.55 + texture2D(detailMap, vDetUv / 0.45 + 0.17).r * 0.45;
          float dSoft = texture2D(detailMap, vDetUv / 6.0).r;
          float dt = mix(dSoft, dFine, green);
          diffuseColor.rgb *= mix(0.86 + 0.28 * dt, 0.62 + 0.76 * dt, green);
          // fondos de lote y jardines: manchas grandes de pasto más verde / más seco (no un plano liso)
          float gg = max(diffuseColor.g, 1e-3);
          float veg = smoothstep(0.2, 0.3, (diffuseColor.g - diffuseColor.b) / gg) * (1.0 - smoothstep(0.1, 0.2, (diffuseColor.r - diffuseColor.g) / gg));
          float nb = texture2D(detailMap, vDetUv / 37.0).r * 0.6 + texture2D(detailMap, vDetUv / 97.0 + 0.31).r * 0.4;
          vec3 lush = vec3(0.74, 1.04, 0.66), dry = vec3(1.08, 1.0, 0.9);
          diffuseColor.rgb *= mix(vec3(1.0), mix(lush, dry, smoothstep(0.38, 0.62, nb)), veg);`);
    };
    m.customProgramCacheKey = () => 'maqueta-ground';
    return m;
  }

  /** Malla del chunk sobre la grilla horneada (20 m, mismos triángulos que HeightField.sample): suelo visible = suelo de juego. */
  private chunkGeometry(x0: number, z0: number): THREE.BufferGeometry {
    const S = this.gm.size, step = this.hstep;
    const n = Math.round(S / step);
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = i * step, z = j * step;
      pos.push(x, this.ground(x0 + x, z0 + z), z);
      uv.push(x / S, 1 - z / S);
      const k = 0.94 + 0.1 * vnoise((x0 + x) / 230, (z0 + z) / 230);
      col.push(k, k, k * 0.99);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // pollera para tapar grietas contra el suelo lejano
    const edge = (list: number[]) => {
      for (let k = 0; k + 1 < list.length; k++) {
        const a = list[k], b = list[k + 1], base = pos.length / 3;
        pos.push(pos[a * 3], pos[a * 3 + 1] - 3, pos[a * 3 + 2], pos[b * 3], pos[b * 3 + 1] - 3, pos[b * 3 + 2]);
        uv.push(uv[a * 2], uv[a * 2 + 1], uv[b * 2], uv[b * 2 + 1]);
        col.push(col[a * 3], col[a * 3 + 1], col[a * 3 + 2], col[b * 3], col[b * 3 + 1], col[b * 3 + 2]);
        idx.push(a, base, b, b, base, base + 1, a, b, base, b, base + 1, base);
      }
    };
    const top: number[] = [], bot: number[] = [], left: number[] = [], right: number[] = [];
    for (let i = 0; i <= n; i++) { top.push(i); bot.push(n * (n + 1) + i); left.push(i * (n + 1)); right.push(i * (n + 1) + n); }
    edge(top); edge(bot); edge(left); edge(right);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Suelo lejano: UNA malla con la textura general (8 m/px) sobre toda el área horneada (paso 50 m, apenas por debajo
   * del suelo cercano) y alrededor una grilla gruesa con el color de borde estirado (suburbio arbolado).
   */
  private farMesh(): THREE.Mesh {
    const ov = this.gm.overview;
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const g = this.ground;
    const lowAt = (x: number, z: number, r: number) => Math.min(g(x, z), g(x + r, z), g(x - r, z), g(x, z + r), g(x, z - r)) - 0.4;
    const grid = (x0: number, z0: number, x1: number, z1: number, step: number, inner: boolean) => {
      const nx = Math.round((x1 - x0) / step), nz = Math.round((z1 - z0) / step), base = pos.length / 3;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = x0 + i * step, z = z0 + j * step;
        pos.push(x, inner ? lowAt(x, z, step / 2) : g(x, z) - 0.6, z);
        uv.push((x - ov.x0) / (ov.x1 - ov.x0), 1 - (z - ov.z0) / (ov.z1 - ov.z0));
        const k = inner ? 0.97 + 0.06 * vnoise(x / 400, z / 400) : 0.86 + 0.2 * vnoise(x / 700, z / 700);
        col.push(k, k, k * 0.98);
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const cx = x0 + (i + 0.5) * step, cz = z0 + (j + 0.5) * step;
        if (!inner && cx > ov.x0 && cx < ov.x1 && cz > ov.z0 && cz < ov.z1) continue;
        const a = base + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        if (!inner && Math.min(pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1], pos[d * 3 + 1]) + 0.6 < this.waterY) continue; // río: lo pone el plano de agua
        idx.push(a, c, b, b, c, d);
      }
    };
    grid(ov.x0, ov.z0, ov.x1, ov.z1, 50, true);
    const R = 9000, st = 500;
    grid(Math.floor((ov.x0 - R) / st) * st, Math.floor((ov.z0 - R) / st) * st, Math.ceil((ov.x1 + R) / st) * st, Math.ceil((ov.z1 + R) / st) * st, st, false);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color('#9ca27a').multiply(new THREE.Color(GROUND_TINT)), roughness: 1, envMapIntensity: 0.5 });
    this.loader.load(`${DATA_URL}ground/${ov.file}`, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.anisotropy; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      mat.map = tex; mat.color.set(GROUND_TINT); mat.needsUpdate = true;
    }, undefined, () => { this.failed++; });
    const m = new THREE.Mesh(geo, mat);
    m.name = 'ground-far';
    m.matrixAutoUpdate = false;
    return m;
  }

  private load(c: GChunk) {
    c.state = 1; this.inflight++;
    this.loader.load(`${DATA_URL}ground/${c.key}.png`, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.anisotropy;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      c.mat.map = tex; c.mat.color.set(GROUND_TINT); c.mat.needsUpdate = true;
      c.state = 2; this.inflight--; this.loaded++;
    }, undefined, () => {
      // reintento con espera creciente (1, 2, 5, 15, 30 s): un 502 aislado no deja el suelo liso para siempre
      c.state = 3; this.inflight--; this.failed++;
      c.fails = (c.fails ?? 0) + 1; c.retryAt = performance.now() + [1, 2, 5, 15, 30][Math.min(c.fails - 1, 4)] * 1000;
    });
  }

  /** near: solo dibujar hasta esa distancia (a pie con satélite); 0 = todo el alcance. */
  update(cam: THREE.Vector3, near = 0) {
    const S = this.gm.size;
    const maxD = near > 0 ? near : this.viewDist;
    const pend: { c: GChunk; d: number }[] = [];
    for (const c of this.chunks) {
      const dx = Math.max(c.x0 - cam.x, 0, cam.x - (c.x0 + S)), dz = Math.max(c.z0 - cam.z, 0, cam.z - (c.z0 + S));
      const d = Math.hypot(dx, dz);
      c.mesh.visible = d < maxD;
      // lejos: se liberan los buffers de la GPU (la geometría queda en memoria y se vuelve a subir sola si se dibuja)
      if (d > maxD + 900) { if (!c.gpuFree) { c.mesh.geometry.dispose(); c.gpuFree = true; } } else c.gpuFree = false;
      if (c.state === 3 && (c.retryAt ?? 0) < performance.now()) c.state = 0;
      if (c.state === 0 && d < maxD + 300) pend.push({ c, d });
      else if (c.state === 2 && d > maxD + 900 && c.mat.map) {
        // lejos: se libera la textura (se vuelve a pedir si la cámara regresa)
        c.mat.map.dispose(); c.mat.map = null;
        c.mat.color.copy(new THREE.Color(this.gm.lot).multiply(new THREE.Color(GROUND_TINT))); c.mat.needsUpdate = true;
        c.state = 0;
      }
    }
    this.far.visible = near === 0;
    if (pend.length && this.inflight < 4) {
      pend.sort((a, b) => a.d - b.d);
      for (const p of pend) { if (this.inflight >= 4) break; this.load(p.c); }
    }
  }

  /** Por encima del satélite (a pie con red). Con logarithmicDepthBuffer polygonOffset no sirve: se eleva unos cm. */
  setOverlay(on: boolean) {
    for (const c of this.chunks) { c.mesh.position.y = on ? 0.05 : 0; c.mesh.updateMatrix(); }
  }
}
