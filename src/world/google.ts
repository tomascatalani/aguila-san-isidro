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
import { MeshRaySource } from './gcollide';

const DEG = Math.PI / 180;
const GOOGLE_ASSET = '2275207';

export class GoogleTiles {
  readonly root = new THREE.Group();
  readonly tiles: TilesRenderer;
  private ray = new THREE.Raycaster();
  loadedModels = 0;
  errors = 0;
  aligned = false;
  private attrEl: HTMLDivElement;
  private attrT = 0;
  /** modo "mundo real" completo: BVH por tesela para colisiones, cámara de colisión bajo la nena */
  readonly full: boolean;
  readonly rays = new MeshRaySource();
  private bvhQueue: { scene: THREE.Object3D; tile: { geometricError?: number } }[] = [];
  private visibleScenes = new Set<object>();
  private colCam: THREE.PerspectiveCamera | null = null;
  /** se llama con la caja de una tesela que apareció / desapareció (para invalidar la caché de colisión) */
  onChange: ((box: THREE.Box3 | null) => void) | null = null;
  bvhTris = 0; bvhMs = 0; bvhBuilt = 0;

  constructor(token: string, private camera: THREE.PerspectiveCamera, private renderer: THREE.WebGLRenderer, quality: 'low' | 'high', uiRoot: HTMLElement, ellipsoidHeight: number, full = false) {
    this.root.name = 'google-3dtiles';
    this.full = full;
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
    // memoria acotada (cada tesela además lleva su BVH): PC ~300 MB de teselas, celular ~120 MB
    tiles.lruCache.minSize = quality === 'high' ? 450 : 200;
    tiles.lruCache.maxSize = quality === 'high' ? 800 : 350;
    tiles.lruCache.maxBytesSize = (quality === 'high' ? 320 : 120) * 2 ** 20;
    tiles.lruCache.minBytesSize = (quality === 'high' ? 220 : 80) * 2 ** 20;
    // concurrencia acotada (evita 429 de Google)
    tiles.downloadQueue.maxJobs = quality === 'high' ? 6 : 4;
    tiles.parseQueue.maxJobs = quality === 'high' ? 4 : 2;
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    tiles.addEventListener('load-model', (e: { scene?: THREE.Object3D }) => {
      this.loadedModels++;
      e.scene?.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (m && m.map) { m.map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); }
        if (m) m.toneMapped = false; // foto real: sin tone mapping (brillo natural, parecido al modo OSM)
      });
    });
    if (full) {
      // las teselas activas fuera del cuadro de la cámara también quedan (colisiones alrededor de la nena)
      tiles.displayActiveTiles = true;
      tiles.addEventListener('load-model', (e: { scene?: THREE.Object3D; tile?: { geometricError?: number } }) => { if (e.scene) this.bvhQueue.push({ scene: e.scene, tile: e.tile ?? {} }); });
      tiles.addEventListener('dispose-model', (e: { scene?: THREE.Object3D }) => {
        if (!e.scene) return;
        this.bvhQueue = this.bvhQueue.filter((q) => q.scene !== e.scene);
        this.visibleScenes.delete(e.scene);
        const box = this.rays.remove(e.scene);
        if (box) this.onChange?.(box);
      });
      tiles.addEventListener('tile-visibility-change', (e: { scene?: THREE.Object3D; visible?: boolean }) => {
        if (!e.scene) return;
        if (e.visible) { this.visibleScenes.add(e.scene); this.rays.refreshOwner(e.scene); } else this.visibleScenes.delete(e.scene);
        if ((e.scene.userData as { bvh?: boolean }).bvh) this.onChange?.(new THREE.Box3().setFromObject(e.scene));
      });
      // cámara de colisión: mira hacia abajo sobre la nena para que bajo ella siempre haya teselas finas
      this.colCam = new THREE.PerspectiveCamera(70, 1, 1, 400);
      tiles.setCamera(this.colCam);
      tiles.setResolution(this.colCam, 384, 384);
    }
    tiles.addEventListener('load-error', (e: { error?: unknown }) => { this.errors++; console.warn('3D Tiles: error de carga', e.error); });
    this.tiles = tiles;
    this.root.add(tiles.group);
    (this.ray as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;

    this.attrEl = document.createElement('div');
    this.attrEl.className = 'world-attribution-google';
    this.attrEl.style.cssText = 'position:absolute;left:4px;bottom:3px;max-width:60%;font:10px/1.2 system-ui,sans-serif;color:#fff;text-shadow:0 1px 1px #000;pointer-events:none;z-index:5';
    uiRoot.appendChild(this.attrEl);
  }

  /** ¿la tesela (escena) está activa/visible? (solo esas cuentan para colisión) */
  isActive = (owner: object) => this.visibleScenes.has(owner);

  /** BVH de las teselas recién cargadas, con presupuesto de tiempo por cuadro (ms). */
  buildBVH(budgetMs: number) {
    const t0 = performance.now();
    while (this.bvhQueue.length && performance.now() - t0 < budgetMs) {
      const q = this.bvhQueue.shift()!;
      const t1 = performance.now();
      this.bvhTris += this.rays.add(q.scene, q.tile.geometricError ?? 999, q.scene);
      (q.scene.userData as { bvh?: boolean }).bvh = true;
      this.bvhMs += performance.now() - t1; this.bvhBuilt++;
      this.onChange?.(new THREE.Box3().setFromObject(q.scene));
    }
  }
  get bvhPending() { return this.bvhQueue.length; }

  /** Ubica la cámara de colisión sobre el foco (la nena o el águila). */
  setFocus(p: THREE.Vector3, ground: number) {
    if (!this.colCam) return;
    this.colCam.position.set(p.x, ground + 70, p.z + 0.01);
    this.colCam.lookAt(p.x, ground, p.z);
    this.colCam.updateMatrixWorld();
  }

  setVisible(v: boolean) { this.root.visible = v; this.attrEl.style.display = v ? '' : 'none'; }

  /** Altura (y local) de la primera superficie bajo (x,z), o null si no hay teselas cargadas ahí. */
  raycastDown(x: number, z: number, fromY = 3000): number | null {
    this.ray.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
    this.ray.far = fromY + 3000;
    // (medido: determinante de las teselas > 0 y todas las caras aciertan desde arriba con FrontSide)
    const hit = this.ray.intersectObject(this.tiles.group, true)[0];
    return hit ? hit.point.y : null;
  }

  /**
   * Alineación vertical ÚNICA contra el terreno horneado (calles cerca de la cámara). Se acota a ±8 m:
   * la altura base ya usa la ondulación del geoide medida, así que esto solo corrige el residuo. Luego queda congelada.
   */
  alignOnce(samples: { x: number; z: number; ground: number }[]) {
    const diffs: number[] = [];
    for (const s of samples) { const h = this.raycastDown(s.x, s.z); if (h !== null) diffs.push(h - s.ground); }
    let d = 0;
    if (diffs.length >= 8) {
      diffs.sort((a, b) => a - b);
      const q1 = diffs[Math.floor(diffs.length * 0.25)], med = diffs[Math.floor(diffs.length * 0.5)];
      if (med - diffs[0] < 6 && Math.abs(q1) <= 8) d = q1;
    }
    this.root.position.y -= d;
    this.root.updateMatrixWorld(true);
    this.rays.refresh(); this.onChange?.(null);
    this.aligned = true;
    console.info(`3D Tiles: corrección vertical fija ${(-d).toFixed(1)} m (${diffs.length} muestras)`);
  }

  update(dt: number) {
    this.camera.updateMatrixWorld();
    this.tiles.setResolutionFromRenderer(this.camera, this.renderer);
    this.tiles.update();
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
