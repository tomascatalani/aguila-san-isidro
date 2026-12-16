// Mundo de San Isidro: suelo satelital con elevación, edificios OSM + relleno, calles, árboles, hitos, cielo.
import * as THREE from 'three';
import type { GameContext, Landmark, RoadPath, WorldApi } from '../core/types';
import { HeightField, SolidIndex, loadJson, makeSolid, DATA_URL, type ChunkData, type Meta } from './data';
import { SatelliteTerrain } from './terrain';
import { buildBuildings, buildRoads, buildSmallWater, buildTrees, type Materials, type TreeSet } from './chunkbuild';
import { buildCathedral, buildBoats } from './landmarks';
import { createEnvironment, type Environment } from './env';
import * as T from './textures';
import { GoogleTiles } from './google';
import { CESIUM_ION_TOKEN } from '../core/config';

const WALK_W: Record<string, number> = { primary: 14, secondary: 11, tertiary: 9, unclassified: 7, residential: 7.5, living_street: 5, service: 4, pedestrian: 5, footway: 2, path: 1.6, cycleway: 2, track: 3, steps: 2 };

interface ChunkState {
  key: string; cx: number; cz: number;
  data?: ChunkData; loading?: boolean;
  built?: boolean; group?: THREE.Group; trees?: TreeSet | null;
}

export interface WorldDebug { terrain: SatelliteTerrain; chunks: Map<string, ChunkState>; env: Environment; meta: Meta; google: GoogleTiles | null; mode(): 'google' | 'osm'; }

class World implements WorldApi {
  roads: RoadPath[] = [];
  landmarks: Landmark[] = [];
  debug!: WorldDebug;
  private ctx!: GameContext;
  private meta!: Meta;
  private hf!: HeightField;
  private solids = new SolidIndex();
  private chunks = new Map<string, ChunkState>();
  private terrain!: SatelliteTerrain;
  private env!: Environment;
  private mats!: Materials;
  private root = new THREE.Group();
  private water!: THREE.Mesh;
  private waterNormal!: THREE.Texture;
  private time = 0;
  private loadingCount = 0;
  /** y del terreno horneado que se resta para que el suelo de Plaza Mitre quede en y=0 */
  private yOffset = 0;
  private waterY = 0;
  private osmRoot = new THREE.Group();
  private google: GoogleTiles | null = null;
  /** true mientras se muestran las teselas de Google (y las alturas salen de ellas) */
  private googleActive = false;
  private googleReady = false;
  private tilesMode: 'google' | 'hybrid' | 'osm' = 'osm';
  private alignT = 0;
  private googleT = 0;
  private roadMask: Uint8Array | null = null;
  private alignSamples: { x: number; z: number; ground: number }[] = [];

  async init(ctx: GameContext): Promise<void> {
    this.ctx = ctx;
    const q = ctx.quality;
    this.root.name = 'world';
    ctx.scene.add(this.root);
    const [meta, hbuf, roads] = await Promise.all([
      loadJson<Meta>('meta.json'),
      fetch(DATA_URL + 'height.bin').then((r) => { if (!r.ok) throw new Error('world: falta height.bin'); return r.arrayBuffer(); }),
      loadJson<{ kind: string; p: number[] }[]>('roads.json'),
    ]);
    this.meta = meta;
    this.hf = new HeightField(meta.height, hbuf);
    this.roads = roads.map((r) => { const points = []; for (let i = 0; i < r.p.length; i += 2) points.push({ x: r.p[i], z: r.p[i + 1] }); return { kind: r.kind, points }; });
    this.landmarks = meta.landmarks.map((l) => ({ ...l }));
    const plaza0 = this.landmarks.find((l) => l.id === 'plaza-mitre') ?? { x: 0, z: 0 };
    this.yOffset = this.hf.sample(plaza0.x, plaza0.z);
    this.waterY = meta.waterY - this.yOffset;
    this.addRiverLandmark();
    this.root.add(this.osmRoot);
    this.osmRoot.name = 'osm-world';

    this.env = createEnvironment(ctx.scene, ctx.renderer, q);
    this.mats = this.makeMaterials();
    const aniso = Math.min(ctx.renderer.capabilities.getMaxAnisotropy(), q === 'high' ? 8 : 4);
    this.terrain = new SatelliteTerrain((x, z) => this.groundHeight(x, z), {
      maxZoom: q === 'high' ? 19 : 18, radius: q === 'high' ? 7000 : 5000, lodFactor: q === 'high' ? 1.3 : 1.1, segments: q === 'high' ? 32 : 16, maxTextures: q === 'high' ? 400 : 220,
    }, aniso);
    this.osmRoot.add(this.terrain.group);
    this.makeWater();

    // Catedral procedural
    const cat = this.landmarks.find((l) => l.id === 'catedral')!;
    const plaza = this.landmarks.find((l) => l.id === 'plaza-mitre') ?? cat;
    const c = buildCathedral(meta.cathedral?.ring ?? null, cat, plaza.x, plaza.z, (x, z) => this.groundHeight(x, z), q);
    this.osmRoot.add(c.group);
    for (const s of c.solids) this.solids.add(makeSolid(s.ring, s.top));
    // Veleros en el río frente al puerto
    const puerto = this.landmarks.find((l) => l.id === 'puerto');
    if (puerto) this.osmRoot.add(buildBoats(puerto.x, puerto.z, this.waterY, (x, z) => this.groundHeight(x, z) < this.waterY - 0.8, q === 'high' ? 40 : 18));

    this.addAttribution(ctx.uiRoot);

    // Chunks: cargamos ya los cercanos al centro (para que isBlocked funcione al aparecer); el resto en segundo plano.
    for (const key of meta.chunks) {
      const [ix, iz] = key.split('_').map(Number);
      this.chunks.set(key, { key, cx: (ix + 0.5) * meta.chunkSize, cz: (iz + 0.5) * meta.chunkSize });
    }
    const near = [...this.chunks.values()].filter((ch) => Math.min(Math.hypot(ch.cx, ch.cz), Math.hypot(ch.cx - cat.x, ch.cz - cat.z)) < 900);
    await Promise.all(near.map((ch) => this.loadChunk(ch)));
    for (const ch of near) this.buildChunk(ch);
    this.buildRoadMask();
    // Modo fotorrealista (opcional): ?tiles=osm en la URL lo fuerza apagado
    // Modo de teselas: 'hybrid' (default con token: Google al volar alto, satélite+OSM a pie), 'google', 'osm'.
    const force = new URLSearchParams(location.search).get('tiles');
    this.tilesMode = !CESIUM_ION_TOKEN || force === 'osm' ? 'osm' : force === 'google' ? 'google' : 'hybrid';
    if (this.tilesMode !== 'osm') {
      try {
        this.google = new GoogleTiles(CESIUM_ION_TOKEN, ctx.camera, ctx.renderer, q, ctx.uiRoot, this.yOffset + 16);
        this.google.setVisible(false);
        this.root.add(this.google.root);
        // muestras para alinear: puntos de calles cerca de Plaza Mitre
        for (const r of this.roads) {
          if (!['residential', 'tertiary', 'secondary', 'primary'].includes(r.kind)) continue;
          for (const p of r.points) if (Math.hypot(p.x - plaza0.x, p.z - plaza0.z) < 250 && this.alignSamples.length < 24) this.alignSamples.push({ x: p.x, z: p.z, ground: this.groundHeight(p.x, p.z) });
        }
      } catch (e) { console.warn('3D Tiles no disponibles, uso satélite + OSM', e); this.google = null; }
    }
    this.debug = { terrain: this.terrain, chunks: this.chunks, env: this.env, meta, google: this.google, mode: () => (this.googleActive ? 'google' : 'osm') };
    (this.debug as WorldDebug & { tilesMode: string }).tilesMode = this.tilesMode;
  }

  /** Máscara (celdas de 2 m) de calles/veredas: ahí nunca hay bloqueo en modo Google. */
  private buildRoadMask() {
    const e = this.meta.ext; const W = Math.ceil((e.x1 - e.x0) / 2), H = Math.ceil((e.z1 - e.z0) / 2);
    const m = new Uint8Array(W * H);
    for (const r of this.roads) {
      const half = (WALK_W[r.kind] ?? 3) / 2 + (r.kind === 'footway' || r.kind === 'path' ? 0.5 : 2.5);
      for (let i = 0; i + 1 < r.points.length; i++) {
        const a = r.points[i], b = r.points[i + 1]; const L = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 0; s <= L; s += 1.5) {
          const x = a.x + ((b.x - a.x) * s) / (L || 1), z = a.z + ((b.z - a.z) * s) / (L || 1);
          for (let dz = -half; dz <= half; dz += 2) for (let dx = -half; dx <= half; dx += 2) {
            if (dx * dx + dz * dz > half * half) continue;
            const ix = Math.floor((x + dx - e.x0) / 2), iz = Math.floor((z + dz - e.z0) / 2);
            if (ix >= 0 && iz >= 0 && ix < W && iz < H) m[iz * W + ix] = 1;
          }
        }
      }
    }
    this.roadMask = m;
  }
  private onRoad(x: number, z: number) {
    const e = this.meta.ext; const W = Math.ceil((e.x1 - e.x0) / 2);
    const ix = Math.floor((x - e.x0) / 2), iz = Math.floor((z - e.z0) / 2);
    if (!this.roadMask || ix < 0 || iz < 0 || ix >= W || x > e.x1 || z > e.z1) return false;
    return this.roadMask[iz * W + ix] === 1;
  }

  private updateGoogle(dt: number, camH: number) {
    const g = this.google; if (!g) return;
    g.update(dt);
    this.googleT += dt; this.alignT += dt;
    // alineación vertical: primero cada 0.5 s hasta lograrla; después se refina cada 4 s mientras cargan teselas finas
    if (g.loadedModels > 0 && this.alignT > (g.aligned ? 4 : 0.5) && this.googleT < 180) {
      this.alignT = 0;
      const plaza = this.landmarks.find((l) => l.id === 'plaza-mitre')!;
      const cam = this.ctx.camera.position;
      if (!g.aligned || Math.hypot(cam.x - plaza.x, cam.z - plaza.z) < 2500) g.tryAlign(this.alignSamples);
    }
    if (g.aligned && !this.googleReady) { this.googleReady = true; console.info(`Mundo: Google Photorealistic 3D Tiles listas (modo ${this.tilesMode})`); }
    // sin progreso: abandonamos y queda satélite + OSM
    if (!this.googleReady && (this.googleT > 120 || (g.errors > 5 && g.loadedModels === 0))) {
      console.warn('3D Tiles: sin carga útil, quedo en satélite + OSM');
      g.dispose(); this.google = null; this.debug.google = null; this.tilesMode = 'osm';
      return;
    }
    // híbrido: Google cuando la cámara vuela alto, OSM a pie (con histéresis)
    const want = this.googleReady && (this.tilesMode === 'google' || camH > (this.googleActive ? 35 : 55));
    if (want !== this.googleActive) {
      this.googleActive = want;
      g.setVisible(want); this.osmRoot.visible = !want;
    }
  }

  private addRiverLandmark() {
    // punto sobre el Río de la Plata: desde el puerto hacia el este hasta encontrar agua
    const p = this.landmarks.find((l) => l.id === 'puerto') ?? { x: 500, z: -1100 };
    for (let d = 0; d < 3000; d += 20) {
      if (this.groundHeight(p.x + d, p.z) < this.waterY - 1) { this.landmarks.push({ id: 'rio', name: 'Río de la Plata', x: Math.round(p.x + d + 150), z: Math.round(p.z) }); return; }
    }
  }

  private makeMaterials(): Materials {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const road = (map: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) => std({ map, roughness: 0.92, depthWrite: false, ...extra });
    const facH = T.facadeTexture('house'), facB = T.facadeTexture('building');
    return {
      wallHouse: std({ map: facH, vertexColors: true, roughness: 0.88 }),
      wallBuilding: std({ map: facB, vertexColors: true, roughness: 0.75, metalness: 0.05 }),
      roofFlat: std({ map: T.roofFlatTexture(), vertexColors: true, roughness: 0.95 }),
      roofTile: std({ map: T.roofTileTexture(), vertexColors: true, roughness: 0.8 }),
      asphalt: road(T.asphaltTexture(false)),
      asphaltMarked: road(T.asphaltTexture(true)),
      sidewalk: road(T.sidewalkTexture()),
      path: road(T.sidewalkTexture(), { color: '#c9b79b' }),
      rail: road(T.ballastTexture()),
      pool: std({ color: '#3fb4d0', roughness: 0.05, metalness: 0.1, depthWrite: false, envMapIntensity: 1.2 }),
      pond: std({ color: '#4c5a48', roughness: 0.08, depthWrite: false }),
      trunk: std({ color: '#4a3a2c', roughness: 1 }),
      crown: std({ map: T.leafTexture(), vertexColors: true, roughness: 0.92 }),
    };
  }

  private makeWater() {
    this.waterNormal = T.waterNormalTexture();
    this.waterNormal.repeat.set(600, 600);
    const mat = new THREE.MeshStandardMaterial({
      color: '#7a6f58', roughness: 0.12, metalness: 0.0, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.4,
    });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), mat);
    this.water.position.y = this.waterY;
    this.water.receiveShadow = true;
    this.water.name = 'rio';
    this.osmRoot.add(this.water);
  }

  private addAttribution(ui: HTMLElement) {
    const d = document.createElement('div');
    d.className = 'world-attribution';
    d.textContent = '© OpenStreetMap contributors, Esri, AWS Terrain';
    d.style.cssText = 'position:absolute;right:4px;bottom:3px;font:11px/1.2 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.35);padding:2px 6px;border-radius:4px;pointer-events:none;z-index:5;text-shadow:0 1px 1px #000';
    ui.appendChild(d);
  }

  private async loadChunk(c: ChunkState) {
    if (c.data || c.loading) return;
    c.loading = true; this.loadingCount++;
    try {
      c.data = await loadJson<ChunkData>(`chunks/${c.key}.json`);
    } catch (e) { console.warn(e); } finally { c.loading = false; this.loadingCount--; }
  }

  private buildChunk(c: ChunkState) {
    if (!c.data || c.built) return;
    const q = this.ctx.quality;
    const g = new THREE.Group(); g.name = 'chunk ' + c.key;
    const gh = (x: number, z: number) => this.groundHeight(x, z);
    const b = buildBuildings(c.data.b, gh, this.mats, () => false);
    for (const m of b.meshes) { m.castShadow = this.ctx.renderer.shadowMap.enabled; g.add(m); }
    for (const s of b.solids) this.solids.add(makeSolid(s.ring, s.top, s.ridge));
    for (const m of buildRoads(c.data.r, this.meta.kinds, gh, this.mats, true)) g.add(m);
    for (const m of buildSmallWater(c.data.w, gh, this.mats)) g.add(m);
    c.trees = buildTrees(c.data.t, gh, this.mats, q === 'high' ? 1 : 2, q === 'high' && this.ctx.renderer.shadowMap.enabled);
    if (c.trees) g.add(c.trees.group);
    this.osmRoot.add(g);
    c.group = g; c.built = true;
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    const cam = this.ctx.camera;
    const camH = cam.position.y - this.groundHeight(cam.position.x, cam.position.z);
    this.updateGoogle(dt, camH);
    if (!this.googleActive || this.tilesMode === 'hybrid') this.terrain.update(cam.position, camH);
    this.env.update(focus, cam);
    this.waterNormal.offset.set(this.time * 0.004, this.time * 0.0025);

    // carga progresiva: datos de los chunks más cercanos sin cargar
    const list = [...this.chunks.values()].sort((a, b) => Math.hypot(a.cx - focus.x, a.cz - focus.z) - Math.hypot(b.cx - focus.x, b.cz - focus.z));
    let n = 0;
    for (const c of list) { if (!c.data && !c.loading && this.loadingCount < 4) { void this.loadChunk(c); if (++n >= 2) break; } }
    // construir con presupuesto de tiempo
    const t0 = performance.now();
    for (const c of list) {
      if (c.data && !c.built) { this.buildChunk(c); if (performance.now() - t0 > 8) break; }
    }
    // LOD de árboles por distancia a la cámara
    const hiDist = this.ctx.quality === 'high' ? 450 : 300, maxDist = this.ctx.quality === 'high' ? 3200 : 1600;
    for (const c of list) {
      if (!c.trees) continue;
      const d = Math.hypot(c.cx - cam.position.x, c.cz - cam.position.z);
      c.trees.group.visible = d < maxDist;
      c.trees.hi[0].visible = d < hiDist;
      c.trees.hi[1].visible = d < hiDist * 1.5; // troncos
      for (const m of c.trees.lo) m.visible = d >= hiDist;
    }
  }

  /** Terreno horneado (sin techos), con y=0 en Plaza Mitre. */
  bakedGround(x: number, z: number): number {
    return this.hf ? this.hf.sample(x, z) - this.yOffset : 0;
  }

  groundHeight(x: number, z: number): number {
    const b = this.bakedGround(x, z);
    if (this.googleActive && this.google) {
      const s = this.google.surface(x, z);
      if (s !== null && s - b < 2.5 && s - b > -4) return s;
    }
    return b;
  }

  surfaceHeight(x: number, z: number): number {
    if (this.googleActive && this.google) {
      const s = this.google.surface(x, z);
      if (s !== null) return Math.max(s, this.waterY);
    }
    const g = this.groundHeight(x, z);
    const s = this.solids.find(x, z);
    if (!s) return g;
    return Math.max(g, s.top + s.ridge * 0.5);
  }

  isBlocked(x: number, z: number): boolean {
    if (this.googleActive && this.google) {
      if (this.onRoad(x, z)) return false;
      const s = this.google.surface(x, z);
      if (s !== null) return s - this.bakedGround(x, z) > 2.5;
    }
    return this.solids.find(x, z) !== null;
  }
}

export function createWorld(): WorldApi {
  return new World();
}
