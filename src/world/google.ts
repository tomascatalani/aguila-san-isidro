// Modo fotorrealista: Google Photorealistic 3D Tiles vía Cesium ion (asset 2275207) con 3d-tiles-renderer.
// Marco local: origen = ORIGIN de core/geo, +X este, -Z norte, +Y arriba (ajustado luego para que el
// suelo coincida con el terreno horneado). Alturas por raycast con caché en grilla.
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import { CesiumIonAuthPlugin } from '3d-tiles-renderer/core/plugins';
import { GLTFExtensionsPlugin, ReorientationPlugin, TileCompressionPlugin, UnloadTilesPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { ORIGIN } from '../core/geo';
import { DATA_URL } from './data';

const DEG = Math.PI / 180;
const GOOGLE_ASSET = '2275207';

export class GoogleTiles {
  readonly root = new THREE.Group();
  readonly tiles: TilesRenderer;
  private ray = new THREE.Raycaster();
  private cache = new Map<number, number>();
  private dirty = false;
  private lastClear = 0;
  loadedModels = 0;
  errors = 0;
  aligned = false;
  private attrEl: HTMLDivElement;
  private attrT = 0;

  constructor(token: string, private camera: THREE.PerspectiveCamera, private renderer: THREE.WebGLRenderer, quality: 'low' | 'high', uiRoot: HTMLElement, ellipsoidHeight: number) {
    this.root.name = 'google-3dtiles';
    // OBJECT_FRAME de la librería: X oeste, Z norte. Giramos 180° para X este, -Z norte.
    this.root.rotation.y = Math.PI;
    const tiles = new TilesRenderer();
    tiles.registerPlugin(new CesiumIonAuthPlugin({ apiToken: token, assetId: GOOGLE_ASSET, autoRefreshToken: true }));
    const draco = new DRACOLoader().setDecoderPath(DATA_URL + 'draco/');
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
    tiles.registerPlugin(new TileCompressionPlugin());
    tiles.registerPlugin(new UnloadTilesPlugin());
    tiles.registerPlugin(new ReorientationPlugin({ lat: ORIGIN.lat * DEG, lon: ORIGIN.lon * DEG, height: ellipsoidHeight }));
    tiles.errorTarget = quality === 'high' ? 12 : 24;
    tiles.lruCache.minSize = quality === 'high' ? 900 : 400;
    tiles.lruCache.maxSize = quality === 'high' ? 1600 : 700;
    tiles.lruCache.maxBytesSize = (quality === 'high' ? 700 : 300) * 2 ** 20;
    tiles.lruCache.minBytesSize = (quality === 'high' ? 450 : 200) * 2 ** 20;
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    tiles.addEventListener('load-model', (e: { scene?: THREE.Object3D }) => {
      this.loadedModels++; this.dirty = true;
      e.scene?.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (m && m.map) { m.map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); }
      });
    });
    tiles.addEventListener('dispose-model', () => { this.dirty = true; });
    tiles.addEventListener('load-error', (e: { error?: unknown }) => { this.errors++; console.warn('3D Tiles: error de carga', e.error); });
    this.tiles = tiles;
    this.root.add(tiles.group);
    (this.ray as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;

    this.attrEl = document.createElement('div');
    this.attrEl.className = 'world-attribution-google';
    this.attrEl.style.cssText = 'position:absolute;left:4px;bottom:3px;max-width:60%;font:10px/1.2 system-ui,sans-serif;color:#fff;text-shadow:0 1px 1px #000;pointer-events:none;z-index:5';
    uiRoot.appendChild(this.attrEl);
  }

  setVisible(v: boolean) { this.root.visible = v; this.attrEl.style.display = v ? '' : 'none'; }

  /** Altura (y local) de la primera superficie bajo (x,z), o null si no hay teselas cargadas ahí. */
  raycastDown(x: number, z: number): number | null {
    this.ray.set(new THREE.Vector3(x, 3000, z), new THREE.Vector3(0, -1, 0));
    this.ray.far = 6000;
    const hit = this.ray.intersectObject(this.tiles.group, true)[0];
    return hit ? hit.point.y : null;
  }

  /** Igual que raycastDown pero cacheado en celdas de 1.5 m (se invalida cuando cambian las teselas). */
  surface(x: number, z: number): number | null {
    const ix = Math.floor(x / 1.5), iz = Math.floor(z / 1.5);
    const k = (ix + 20000) * 40000 + (iz + 20000);
    const c = this.cache.get(k);
    if (c !== undefined) return Number.isNaN(c) ? null : c;
    if (this.cache.size > 60000) this.cache.clear();
    const h = this.raycastDown((ix + 0.5) * 1.5, (iz + 0.5) * 1.5);
    this.cache.set(k, h === null ? NaN : h);
    return h;
  }

  /** Corrige la altura vertical para que el suelo de las teselas coincida con el terreno horneado. */
  tryAlign(samples: { x: number; z: number; ground: number }[]) {
    const diffs: number[] = [];
    for (const s of samples) { const h = this.raycastDown(s.x, s.z); if (h !== null) diffs.push(h - s.ground); }
    if (diffs.length < Math.max(4, samples.length * 0.6)) return false;
    diffs.sort((a, b) => a - b);
    // las calles pueden tener árboles encima: usamos el cuartil inferior
    const d = diffs[Math.floor(diffs.length * 0.25)];
    // teselas gruesas (todavía sin refinar) dan alturas absurdas: esperamos a tener detalle
    const spread = diffs[Math.floor(diffs.length * 0.5)] - diffs[0];
    if (Math.abs(d) > 60 || spread > 12) { console.debug(`3D Tiles: alineación pendiente (d=${d.toFixed(1)}, dispersión=${spread.toFixed(1)}, n=${diffs.length})`); return false; }
    if (this.aligned && Math.abs(d) < 0.3) return true;
    this.root.position.y -= d;
    this.root.updateMatrixWorld(true);
    this.cache.clear();
    this.aligned = true;
    console.info(`3D Tiles alineadas: corrección vertical ${(-d).toFixed(1)} m (${diffs.length} muestras)`);
    return true;
  }

  update(dt: number) {
    this.camera.updateMatrixWorld();
    this.tiles.setResolutionFromRenderer(this.camera, this.renderer);
    this.tiles.update();
    this.lastClear += dt;
    if (this.dirty && this.lastClear > 0.5) { this.cache.clear(); this.dirty = false; this.lastClear = 0; }
    this.attrT -= dt;
    if (this.attrT <= 0) {
      this.attrT = 2;
      const parts: string[] = [];
      for (const a of this.tiles.getAttributions()) {
        if (a.type === 'string') parts.push(String(a.value));
        else if (a.type === 'html') parts.push(String(a.value).replace(/<[^>]+>/g, ''));
      }
      this.attrEl.textContent = `Google · Cesium ion${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    }
  }

  dispose() { this.tiles.dispose(); this.attrEl.remove(); this.root.removeFromParent(); }
}
