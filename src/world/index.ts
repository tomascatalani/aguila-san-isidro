// Mundo de San Isidro: suelo satelital con elevación, edificios OSM + relleno, calles, árboles, hitos, cielo.
// Opcional: Google Photorealistic 3D Tiles al volar alto (modo 'hybrid'). Las alturas SIEMPRE salen de los datos horneados.
// Sin red externa (CSP del artefacto, sin conexión, VITE_OFFLINE=1 o ?sat=0): suelo "maqueta" horneado, cero pedidos externos.
import * as THREE from 'three';
import type { GameContext, Landmark, RoadPath, WorldApi } from '../core/types';
import { HeightField, SolidIndex, loadJson, makeSolid, pointInRing, DATA_URL, type ChunkData, type Meta } from './data';
import { SatelliteTerrain, probeSatellite } from './terrain';
import { MaquetaGround, type GroundMeta } from './maqueta';
import { localToLatLon } from '../core/geo';
import { buildBuildings, buildGreens, buildRoads, buildSmallWater, buildTrees, carGeometry, carSlots, CAR_COLORS, crownHiGeometry, crownSize, treeHash, treeTrunkH, type Materials, type TreeSet } from './chunkbuild';
import { Vida, type RailChain } from './vida';
import { buildCathedral, buildBoats, buildPlazaFurniture, buildHome, buildShore, HOME_COLORS } from './landmarks';
import { createEnvironment, type Environment } from './env';
import * as T from './textures';
import { GoogleTiles } from './google';
import { GCollide } from './gcollide';
import { CESIUM_ION_TOKEN } from '../core/config';

interface ChunkState {
  key: string; cx: number; cz: number;
  data?: ChunkData; loading?: boolean; crowns?: boolean; solidList?: ReturnType<typeof makeSolid>[]; fences?: { x: number; z: number; hx: number; hz: number; yaw: number }[];
  built?: boolean; group?: THREE.Group; trees?: TreeSet | null; greens?: THREE.Mesh[]; roadMeshes?: THREE.Mesh[]; detail?: THREE.Mesh[]; detailCells?: Map<string, { cx: number; cz: number; meshes: THREE.Mesh[] | null }>; cars?: Float32Array; carBox?: number[]; fails?: number; retryAt?: number; solidsDone?: boolean;
}

export interface WorldDebug {
  terrain: SatelliteTerrain | null; maqueta: MaquetaGround; net(): string; chunks: Map<string, ChunkState>; env: Environment; meta: Meta; google: GoogleTiles | null;
  mode(): 'google' | 'osm'; tilesMode: string;
}

/** Altura elipsoidal aproximada del suelo de Plaza Mitre = altura horneada + ondulación del geoide medida (~11.7 m). */
const GEOID_N = 11.7;

class World implements WorldApi {
  roads: RoadPath[] = [];
  landmarks: Landmark[] = [];
  debug!: WorldDebug;
  private ctx!: GameContext;
  private meta!: Meta;
  private hf!: HeightField;
  private solids = new SolidIndex();
  private chunks = new Map<string, ChunkState>();
  private terrain: SatelliteTerrain | null = null;
  private maqueta!: MaquetaGround;
  /** 'probe': probando ESRI; 'online': satélite (+ Google si hay token); 'offline': solo datos locales */
  private net: 'probe' | 'online' | 'offline' = 'probe';
  private attribution: HTMLDivElement | null = null;
  private aniso = 1;
  private env!: Environment;
  private mats!: Materials;
  private root = new THREE.Group();
  private osmRoot = new THREE.Group();
  /** lo del juego que queda también sobre Google: marcadores de las casas, trenes, globos, pájaros */
  private gameRoot = new THREE.Group();
  /** colisiones desde la malla de Google (modo mundo real) */
  private gcol: GCollide | null = null;
  private gDebug: HTMLDivElement | null = null;
  private gDebugT = 0; private gLogT = 0; private gWin: [number, number][] = [];
  private params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  private water!: THREE.Mesh;
  private waterNormal!: THREE.Texture;
  private time = 0;
  private loadingCount = 0;
  /** y del terreno horneado que se resta para que el suelo de Plaza Mitre quede en y=0 */
  private yOffset = 0;
  private waterY = 0;
  private low = false;
  private homes: { center: { x: number; z: number }; ring: number[]; extra: number[][]; update(t: number, cam?: THREE.Vector3, camH?: number): void; setMarkersOnly(on: boolean): void; setFloorY(y: number): void; spot: { x: number; z: number } }[] = [];

  /** ¿El punto cae dentro (con margen) de algún volumen de las casas de la familia? */
  private inHomeLot(x: number, z: number, pad: number): boolean {
    for (const h of this.homes) for (const r of [h.ring, ...h.extra]) {
      const n = r.length / 2; let area = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
      const sg = Math.sign(area) || 1; let inside = true;
      for (let i = 0; i < n && inside; i++) {
        const j = (i + 1) % n, ex = r[j * 2] - r[i * 2], ez = r[j * 2 + 1] - r[i * 2 + 1], L = Math.hypot(ex, ez) || 1;
        const d = (sg * (ex * (z - r[i * 2 + 1]) - ez * (x - r[i * 2]))) / L; // >0 adentro
        if (d < -pad) inside = false;
      }
      if (inside) return true;
    }
    return false;
  }
  // copas de árboles: grilla de 4 m con la altura del tope (para surfaceHeight)
  private crownTop = new Map<number, number>();
  // troncos sólidos (árboles de vereda y plaza): grilla de 2 m con [x, z, x, z, ...]
  private trunks = new Map<number, number[]>();
  // obstáculos chicos (autos estacionados, bancos, faroles, monumento): grilla de 4 m con cajas orientadas
  // [x, z, hx, hz, cos, sin, top] por obstáculo; los autos salen de la misma lista determinista que se dibuja
  private props = new Map<number, number[]>();
  private vida: Vida | null = null;
  /** objetos sueltos con visibilidad por distancia a la cámara (teselas de costa, mobiliario de la plaza) */
  private lod: { o: THREE.Object3D; x: number; z: number; r: number; d: number; maxH: number; freed?: boolean }[] = [];
  /** Nivel del agua del río (y del mundo). */
  waterLevel = 0;
  // copas detalladas: UNA malla instanciada con los árboles a menos de nearTreeR de la cámara (el resto, copa simple por chunk)
  private nearCrowns!: THREE.InstancedMesh;
  private nearTreeR = 150;
  // autos estacionados: una malla instanciada con los cercanos a la cámara
  private nearCars!: THREE.InstancedMesh;
  private carR = 120;
  private nearAt = new THREE.Vector3(1e9, 0, 0);
  private nearT = 0;
  // Google 3D Tiles
  private google: GoogleTiles | null = null;
  private tilesMode: 'google' | 'hybrid' | 'osm' = 'osm';
  private googleActive = false;
  private googleT = 0;
  private googleFrame = 0;
  private fade = { phase: 0, t: 0, target: false }; // 0 nada, 1 cerrando niebla, 2 abriendo
  private baseFog = 0.0001;

  async init(ctx: GameContext): Promise<void> {
    this.ctx = ctx;
    const q = ctx.quality;
    this.low = q === 'low';
    this.root.name = 'world';
    ctx.scene.add(this.root);
    const [meta, hbuf, roads, rails] = await Promise.all([
      loadJson<Meta>('meta.json'),
      fetch(DATA_URL + 'height.bin').then((r) => { if (!r.ok) throw new Error('world: falta height.bin'); return r.arrayBuffer(); }),
      loadJson<{ kind: string; p: number[] }[]>('roads.json'),
      loadJson<RailChain[]>('rails.json').catch(() => [] as RailChain[]), // opcional: sin vías, sin trenes
    ]);
    this.meta = meta;
    this.hf = new HeightField(meta.height, hbuf, meta.waterY);
    this.roads = roads.map((r) => { const points = []; for (let i = 0; i < r.p.length; i += 2) points.push({ x: r.p[i], z: r.p[i + 1] }); return { kind: r.kind, points }; });
    this.landmarks = meta.landmarks.map((l) => ({ ...l }));
    const plaza0 = this.landmarks.find((l) => l.id === 'plaza-mitre') ?? { x: 0, z: 0 };
    this.yOffset = this.hf.sample(plaza0.x, plaza0.z);
    this.waterY = meta.waterY - this.yOffset;
    this.waterLevel = this.waterY;
    this.addRiverLandmark();
    this.root.add(this.osmRoot);
    this.gameRoot.name = 'juego'; this.root.add(this.gameRoot);
    this.osmRoot.name = 'osm-world';

    this.env = createEnvironment(ctx.scene, ctx.renderer, q);
    this.baseFog = (ctx.scene.fog as THREE.FogExp2).density;
    this.mats = this.makeMaterials();
    this.nearTreeR = this.low ? 110 : 240;
    this.nearCrowns = new THREE.InstancedMesh(crownHiGeometry(), this.mats.crown, this.low ? 1200 : 4000);
    this.nearCrowns.count = 0; this.nearCrowns.frustumCulled = false; this.nearCrowns.name = 'near-crowns';
    this.nearCrowns.castShadow = ctx.renderer.shadowMap.enabled;
    this.nearCrowns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.nearCrowns.setColorAt(0, new THREE.Color());
    this.osmRoot.add(this.nearCrowns);
    this.carR = this.low ? 90 : 200;
    this.nearCars = new THREE.InstancedMesh(carGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 }), this.low ? 300 : 600);
    this.nearCars.count = 0; this.nearCars.frustumCulled = false; this.nearCars.name = 'near-cars';
    this.nearCars.castShadow = !this.low && ctx.renderer.shadowMap.enabled;
    this.nearCars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.nearCars.setColorAt(0, new THREE.Color());
    this.osmRoot.add(this.nearCars);
    this.aniso = Math.min(ctx.renderer.capabilities.getMaxAnisotropy(), this.low ? 4 : 8);
    this.maqueta = new MaquetaGround(meta as Meta & { ground?: GroundMeta }, (x, z) => this.bakedGround(x, z), this.waterY, this.low, this.aniso);
    this.osmRoot.add(this.maqueta.group);
    this.makeWater();
    const shore = buildShore(meta.height, (x, z) => this.bakedGround(x, z), this.waterY, this.low);
    this.osmRoot.add(shore);
    for (const o of shore.children) this.lod.push({ o, x: o.userData.cx, z: o.userData.cz, r: 283, d: o.userData.kind === 'reeds' ? (this.low ? 220 : 500) : (this.low ? 900 : 3000), maxH: o.userData.kind === 'reeds' ? 150 : 1e9 });

    // Catedral procedural
    const cat = this.landmarks.find((l) => l.id === 'catedral')!;
    const plaza = this.landmarks.find((l) => l.id === 'plaza-mitre') ?? cat;
    const c = buildCathedral(meta.cathedral?.ring ?? null, cat, plaza.x, plaza.z, (x, z) => this.groundHeight(x, z), q);
    this.osmRoot.add(c.group);
    for (const s of c.solids) this.solids.add(makeSolid(s.ring, s.top));
    // el hito de la Catedral va en el atrio (frente a la puerta), no dentro de la nave
    cat.x = Math.round(c.front.x * 10) / 10; cat.z = Math.round(c.front.z * 10) / 10;
    // casas de la familia: casita del color de cada uno, con banderín e ícono flotante
    for (const l of this.landmarks) {
      const color = HOME_COLORS[l.id];
      if (!color) continue;
      const m = meta.landmarks.find((q) => q.id === l.id) as { fx?: number; fz?: number } | undefined;
      const h = { ...buildHome(l.id, l.x, l.z, m?.fx ?? 0, m?.fz ?? 1, color, (x, z) => this.bakedGround(x, z)), spot: { x: l.x, z: l.z } };
      this.gameRoot.add(h.group);
      this.solids.add(makeSolid(h.ring, h.top));
      for (const r of h.extra) this.solids.add(makeSolid(r, h.top));
      this.homes.push(h);
      (l as Landmark & { color?: string }).color = color;
    }
    // Plaza Mitre amueblada
    if (meta.plaza?.ring) {
      const ring = meta.plaza.ring;
      const paths = this.roads.filter((r) => ['footway', 'path', 'pedestrian'].includes(r.kind) && r.points.some((p) => pointInRing(p.x, p.z, ring))).map((r) => r.points);
      const pf = buildPlazaFurniture(ring, paths, (x, z) => this.groundHeight(x, z), (x, z) => pointInRing(x, z, ring), q);
      this.osmRoot.add(pf.group);
      for (const o of pf.group.children) if ((o as THREE.InstancedMesh).isInstancedMesh) this.lod.push({ o, x: plaza.x, z: plaza.z, r: 120, d: this.low ? 280 : 700, maxH: 250 });
      for (const p of pf.props) this.addProp(p.x, p.z, p.hx, p.hz, p.yaw, p.top);
    }
    // Veleros en el río frente al puerto
    const puerto = this.landmarks.find((l) => l.id === 'puerto');
    if (puerto) this.osmRoot.add(buildBoats(puerto.x, puerto.z, this.waterY, (x, z) => this.groundHeight(x, z) < this.waterY - 0.8, this.low ? 14 : 40));

    // vida: trenes, globos y bandadas
    {
      const ids = ['plaza-mitre', 'hipodromo', 'quinta-pueyrredon'];
      const spots = ids.map((id) => this.landmarks.find((l) => l.id === id)).filter((l): l is Landmark => !!l).map((l) => ({ x: l.x, z: l.z }));
      const water: { x: number; z: number }[] = [];
      const pu = this.landmarks.find((l) => l.id === 'puerto');
      if (pu) for (const [dx, dz] of [[350, -350], [600, -200], [200, -600]]) if (this.isWater(pu.x + dx, pu.z + dz)) { water.push({ x: pu.x + dx, z: pu.z + dz }); break; }
      this.vida = new Vida(rails, (x, z) => this.bakedGround(x, z), spots, water, this.low);
      this.gameRoot.add(this.vida.group);
    }

    this.addAttribution(ctx.uiRoot);

    // Chunks: cargamos ya los cercanos al centro (para que isBlocked funcione al aparecer); el resto en segundo plano.
    for (const key of meta.chunks) {
      const [ix, iz] = key.split('_').map(Number);
      this.chunks.set(key, { key, cx: (ix + 0.5) * meta.chunkSize, cz: (iz + 0.5) * meta.chunkSize });
    }
    const near = [...this.chunks.values()].filter((ch) => Math.min(Math.hypot(ch.cx, ch.cz), Math.hypot(ch.cx - cat.x, ch.cz - cat.z)) < 900);
    await Promise.all(near.map((ch) => this.loadChunk(ch)));
    for (const ch of near) this.buildChunk(ch);

    this.debug = { terrain: null, maqueta: this.maqueta, net: () => this.net, chunks: this.chunks, env: this.env, meta, google: null, mode: () => (this.googleActive ? 'google' : 'osm'), tilesMode: this.tilesMode };

    // Mapa real (Google): independiente del satélite. Por defecto 'real' en PC, 'dibujado' en celular.
    if (this.params.has('debug')) this.makeGDebug();
    const tp = this.params.get('tiles');
    this.styleWanted = tp === 'osm' ? 'dibujado' : tp === 'google' ? 'real' : this.low ? 'dibujado' : 'real';
    if (tp !== 'osm' && (tp === 'google' || !this.low)) this.startGoogle();

    // Red externa: forzada apagada, o se prueba UNA tesela ESRI (4 s). Mientras tanto se juega con la maqueta.
    const sat = new URLSearchParams(location.search).get('sat');
    if (import.meta.env.VITE_OFFLINE === '1' || sat === '0') this.net = 'offline';
    else {
      const ll = localToLatLon(plaza.x, plaza.z);
      void probeSatellite(ll.lat, ll.lon, 4000).then((ok) => { if (ok) this.goOnline(); else { this.net = 'offline'; console.info('world: sin satélite, suelo maqueta (sin red externa)'); } });
    }
  }

  /** Hay satélite: suelo ESRI al volar, maqueta a pie, y Google 3D Tiles si hay token. */
  private goOnline() {
    const ctx = this.ctx, q = ctx.quality;
    this.net = 'online';
    this.terrain = new SatelliteTerrain((x, z) => this.groundHeight(x, z), {
      maxZoom: this.low ? 18 : 19, radius: this.low ? 3000 : 6500, lodFactor: this.low ? 0.8 : 1.1, segments: this.low ? 16 : 32, maxTextures: this.low ? 120 : 400,
    }, this.aniso);
    this.osmRoot.add(this.terrain.group);
    this.maqueta.setOverlay(true);
    if (this.attribution) this.attribution.textContent = '© OpenStreetMap contributors, Esri, AWS Terrain';
    this.debug.terrain = this.terrain;
  }

  // ---------------- Mapa real (Google 3D Tiles) ----------------
  /**
   * Estilo del mapa a pie: 'real' (Google) o 'dibujado' (mapa propio). En vuelo SIEMPRE real si está disponible.
   * ?tiles=osm fuerza dibujado siempre; ?tiles=google real siempre. Por defecto: 'real' en PC, 'dibujado' en celular.
   */
  /** lo que se ve ahora ('dibujado' hasta que el real esté visible) */
  get mapStyle(): 'real' | 'dibujado' { return this.googleActive ? 'real' : 'dibujado'; }
  /** el estilo pedido para andar a pie */
  private styleWanted: 'real' | 'dibujado' = 'dibujado';
  /**
   * PC: hay token, las teselas cargaron y la alineación está lista. Celular: "se puede pedir" (hay token y red,
   * Google se crea al primer setMapStyle('real')). Si la carga falla: false y queda dibujado.
   */
  get realAvailable(): boolean {
    if (this.googleFailed || !CESIUM_ION_TOKEN || this.params.get('tiles') === 'osm' || import.meta.env.VITE_OFFLINE === '1' || this.params.get('sat') === '0') return false;
    if (this.low && !this.google) return true;
    return !!this.google && this.google.aligned;
  }
  private googleFailed = false;
  private flying = false;

  setMapStyle(style: 'real' | 'dibujado') {
    if (this.tilesMode === 'osm' && this.params.get('tiles') === 'osm') return;
    if (this.params.get('tiles') === 'google') style = 'real';
    this.styleWanted = style;
    if (style === 'real' && !this.google && !this.googleFailed) this.startGoogle();
  }

  /** Crea las teselas de Google (independiente del satélite ESRI). */
  private startGoogle() {
    // sin red externa (VITE_OFFLINE=1 o ?sat=0): cero pedidos externos
    if (this.google || !CESIUM_ION_TOKEN || this.params.get('tiles') === 'osm' || import.meta.env.VITE_OFFLINE === '1' || this.params.get('sat') === '0') return;
    const ctx = this.ctx;
    try {
      this.google = new GoogleTiles(CESIUM_ION_TOKEN, ctx.camera, ctx.renderer, ctx.quality, ctx.uiRoot, this.yOffset + GEOID_N, true);
      this.google.setVisible(false);
      this.root.add(this.google.root);
      const g = this.google;
      // por defecto vale cualquier tesela activa (es lo que se ve); ?gerr=N exige teselas con error ≤ N m
      const maxErr = Number(this.params.get('gerr') ?? '') || 1e9;
      this.gcol = new GCollide(g.rays, (x, z) => this.bakedGround(x, z), g.isActive, { maxErr });
      g.onChange = (box) => {
        this.gcol?.invalidate(box);
        // solo las celdas tocadas por la tesela que cambió (las demás siguen valiendo)
        if (!box) { this.gDirect.clear(); this.gSafeG.clear(); this.gSafeS.clear(); return; }
        for (const m of [this.gDirect, this.gSafeG, this.gSafeS] as Map<number, unknown>[]) for (const k of m.keys()) {
          const x = Math.floor(k / 65536) - 32768, z = (k % 65536) - 32768;
          if (x >= box.min.x - 1 && x <= box.max.x + 1 && z >= box.min.z - 1 && z <= box.max.z + 1) m.delete(k);
        }
      };
      this.tilesMode = this.params.get('tiles') === 'google' ? 'google' : 'hybrid';
      this.googleT = performance.now();
    } catch (e) { console.warn('3D Tiles no disponibles: mapa dibujado', e); this.google = null; this.googleFailed = true; this.tilesMode = 'osm'; }
    this.debug.google = this.google; this.debug.tilesMode = this.tilesMode;
  }

  private updateGoogle(dt: number, camH: number, focus: THREE.Vector3) {
    // vuelo: cámara a más de ~13 m del suelo (sale a los 10 m)
    this.flying = this.flying ? camH > 10 : camH > 13;
    const g = this.google;
    if (this.gDebug) this.updateGDebug(dt, focus, camH);
    if (!g) return;
    const forced = this.tilesMode === 'google';
    const wantReal = forced || this.flying || this.styleWanted === 'real';
    // teselas: se actualizan si se muestran, si se van a mostrar, o si está por despegar (que estén listas)
    const busy = this.googleActive || wantReal || camH > 6 || !g.aligned;
    const hq = !this.low;
    g.tiles.errorTarget = this.params.has('getarget') ? Number(this.params.get('getarget')) || 16 // depuración: teselas más gruesas
      : camH < 40 ? (hq ? 6 : 12) : camH < 150 ? (hq ? 10 : 20) : (hq ? 14 : 28);
    if (busy) {
      g.setFocus(focus, this.bakedGround(focus.x, focus.z));
      g.update(dt);
      g.buildBVH(this.googleActive ? 4 : 2);
      if (this.gcol && g.rays.count > 0) { this.gcol.budget = this.low ? 250 : 600; this.gcol.update(focus); }
    }
    const st = (g.tiles as unknown as { stats: { downloading: number; parsing: number } }).stats;
    const settled = g.loadedModels > 20 && st.downloading + st.parsing < 12;
    // alineación vertical: UNA sola vez, con teselas asentadas cerca de la cámara; después queda congelada
    // (el suelo jugable en 'real' sale del raycast en cada punto: la alineación solo afecta lo dibujado encima)
    if (!g.aligned && settled) {
      const cam = this.ctx.camera.position;
      const samples: { x: number; z: number; ground: number }[] = [];
      for (const r of this.roads) {
        if (!['residential', 'tertiary', 'secondary', 'primary'].includes(r.kind)) continue;
        for (const p of r.points) if (samples.length < 30 && Math.hypot(p.x - cam.x, p.z - cam.z) < 500) samples.push({ x: p.x, z: p.z, ground: this.bakedGround(p.x, p.z) });
      }
      g.alignOnce(samples);
    }
    if (!g.aligned && g.loadedModels === 0 && (performance.now() - this.googleT > 120000 || g.errors > 5)) {
      console.warn('3D Tiles: sin carga útil, queda el mapa dibujado');
      g.dispose(); this.google = null; this.gcol = null; this.debug.google = null; this.tilesMode = 'osm'; this.googleFailed = true;
      if (this.googleActive) { this.googleActive = false; this.osmRoot.visible = true; for (const h of this.homes) h.setMarkersOnly(false); }
      return;
    }
    const want = g.aligned && wantReal;
    // mezcla de alturas (sin saltos al cambiar de mundo): 0 = horneado, 1 = Google
    this.gBlend = Math.max(0, Math.min(1, this.gBlend + (this.googleActive && this.fade.phase !== 1 ? dt / 0.8 : -dt / 0.8)));
    if (want !== this.googleActive && this.fade.phase === 0) this.fade = { phase: 1, t: 0, target: want };
    this.stepFade(dt);
  }

  /** Indicador chico de diagnóstico (solo con ?debug): alineación, teselas, BVH, rayos, caché. */
  private makeGDebug() {
    const d = document.createElement('div');
    d.className = 'world-gdebug';
    d.style.cssText = 'position:absolute;right:4px;top:64px;max-width:46%;padding:3px 5px;font:10px/1.25 ui-monospace,monospace;color:#fff;background:#0009;border-radius:4px;pointer-events:none;z-index:6;white-space:pre';
    this.ctx.uiRoot.appendChild(d);
    this.gDebug = d;
  }

  private updateGDebug(dt: number, focus: THREE.Vector3, camH: number) {
    const d = this.gDebug; if (!d) return;
    this.gDebugT -= dt; this.gLogT -= dt;
    if (this.gDebugT > 0) return;
    this.gDebugT = 0.5;
    const g = this.google, c = this.gcol;
    const mem = this.ctx.renderer.info.memory, heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const lines = [`memoria: ${mem.geometries} geometrías · ${mem.textures} texturas · heap JS ${heap ? Math.round(heap.usedJSHeapSize / 1048576) + ' MB' : '?'}`,
      `estilo a pie: ${this.styleWanted} · se ve: ${this.googleActive ? 'REAL' : 'dibujado'} · ${this.flying ? 'vuelo' : 'a pie'} ${camH.toFixed(0)} m · mezcla ${this.gBlend.toFixed(2)}`];
    if (!g) lines.push(`real no disponible (${!CESIUM_ION_TOKEN ? 'sin token' : this.googleFailed ? 'falló la carga' : this.params.get('tiles') === 'osm' ? '?tiles=osm' : 'no iniciado (celular: setMapStyle real)'})`);
    else {
      const st = (g.tiles as unknown as { stats: { downloading: number; parsing: number; active?: number; used?: number } }).stats;
      lines.push(`real: ${this.realAvailable ? 'disponible' : 'cargando'} · alineado ${g.aligned ? (-g.root.position.y).toFixed(1) + ' m' : 'no'} · modelos ${g.loadedModels} · activas ${st.active ?? '?'} · bajando ${st.downloading}+${st.parsing} · err ${g.errors} · errorTarget ${g.tiles.errorTarget}`);
      const r = g.rays;
      lines.push(`BVH ${g.bvhBuilt} teselas (${(g.bvhTris / 1e6).toFixed(2)} M tri, ${(g.bvhMs / Math.max(1, g.bvhBuilt)).toFixed(1)} ms c/u) · cola ${g.bvhPending} · rayos ${r.rays} (${(r.rayMs / Math.max(1, r.rays) * 1000).toFixed(0)} µs) · caché ${c?.cachedBlocks ?? 0} bloques`);
      const p = c ? c.query(focus.x, focus.z) : undefined;
      // % de consultas con malla en los últimos ~2 s
      const hitsNow = c?.hits ?? 0, fbNow = c?.fallbacks ?? 0;
      this.gWin.push([hitsNow, fbNow]); if (this.gWin.length > 5) this.gWin.shift();
      const [h0, f0] = this.gWin[0], dh = hitsNow - h0, df = fbNow - f0;
      const pct = dh + df > 0 ? (100 * dh) / (dh + df) : 100;
      lines.push(`malla ${pct.toFixed(0)} % (últimos 2 s) · respaldo total ${fbNow} (rayo directo) · corrección de seguridad ${this.safetyFixes}`);
      const vis = g.raycastDown(focus.x, focus.z, Math.max(focus.y, this.groundHeight(focus.x, focus.z)) + 3);
      lines.push(`piso visible (rayo directo) ${vis === null ? 'ninguno' : vis.toFixed(2)} · devuelvo ${this.groundHeight(focus.x, focus.z).toFixed(2)} · nena ${focus.y.toFixed(2)}`);
      lines.push(p ? `nena: tope ${p.top.toFixed(1)} · suelo ${p.ground.toFixed(1)} · calle ${p.street.toFixed(1)} · horneado ${this.bakedGround(focus.x, focus.z).toFixed(1)} · ${p.blocked ? 'BLOQ' : 'libre'} · juego ${this.groundHeight(focus.x, focus.z).toFixed(1)}`
        : `nena: sin malla (respaldo horneado ${this.bakedGround(focus.x, focus.z).toFixed(1)} + residuo)`);
    }
    d.textContent = lines.join('\n');
    if (this.gLogT <= 0) { this.gLogT = 5; console.info('[mapa real]\n' + d.textContent); }
  }

  /** Transición con niebla: se cierra 0.6 s, se cambia de mundo, se abre 0.6 s. */
  private stepFade(dt: number) {
    const f = this.fade; if (!f.phase) return;
    const fog = this.ctx.scene.fog as THREE.FogExp2;
    f.t += dt / 0.6;
    const k = Math.min(1, f.t);
    const dense = this.baseFog * 40;
    if (f.phase === 1) {
      fog.density = this.baseFog + (dense - this.baseFog) * k * k;
      if (k >= 1) {
        this.googleActive = f.target;
        this.google?.setVisible(f.target);
        this.osmRoot.visible = !f.target;
        for (const h of this.homes) h.setMarkersOnly(f.target);
        // trenes: en real quedarían a la altura del terreno horneado, no de las vías de Google
        this.vida?.setTrainsVisible(!f.target);
        f.phase = 2; f.t = 0;
      }
    } else {
      fog.density = dense + (this.baseFog - dense) * (1 - (1 - k) * (1 - k));
      if (k >= 1) { fog.density = this.baseFog; f.phase = 0; }
    }
  }

  /** Orilla: punto en tierra a <15 m del agua, el más cercano a (x,z). */
  private shoreNear(x: number, z: number, maxR = 2500): { x: number; z: number } | null {
    for (let r = 0; r <= maxR; r += 10) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 10));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (this.bakedGround(px, pz) < this.waterY + 0.3) continue;
        for (let j = 0; j < 8; j++) {
          const b = (j / 8) * Math.PI * 2;
          if (this.bakedGround(px + Math.cos(b) * 15, pz + Math.sin(b) * 15) < this.waterY - 0.5) return { x: Math.round(px), z: Math.round(pz) };
        }
      }
    }
    return null;
  }

  /** Orilla en tierra con el río ABIERTO a la vista: ≥45% de agua en 150 m y agua a menos de 25 m. */
  private openWaterShore(x: number, z: number, maxR = 3000): { x: number; z: number } | null {
    const wet = (px: number, pz: number) => this.bakedGround(px, pz) < this.waterY - 0.3;
    for (let r = 0; r <= maxR; r += 20) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 20));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (this.bakedGround(px, pz) < this.waterY + 0.4 || this.solids.find(px, pz)) continue;
        let near = false;
        for (let j = 0; j < 8 && !near; j++) { const b = (j / 8) * Math.PI * 2; near = wet(px + Math.cos(b) * 25, pz + Math.sin(b) * 25); }
        if (!near) continue;
        let w = 0, tot = 0;
        for (const rr of [50, 100, 150]) for (let j = 0; j < 24; j++) { const b = (j / 24) * Math.PI * 2; tot++; if (wet(px + Math.cos(b) * rr, pz + Math.sin(b) * rr)) w++; }
        if (w / tot >= 0.45) return { x: Math.round(px), z: Math.round(pz) };
      }
    }
    return null;
  }

  private addRiverLandmark() {
    // puerto y río: en la orilla, con agua a la vista
    const p = this.landmarks.find((l) => l.id === 'puerto');
    if (p) { const s = this.shoreNear(p.x, p.z, 800); if (s) { p.x = s.x; p.z = s.z; } }
    const tr = this.landmarks.find((l) => l.id === 'paseo-tranvias') ?? p ?? { x: 500, z: -500 };
    const s = this.openWaterShore(tr.x, tr.z) ?? this.shoreNear(tr.x, tr.z);
    if (s) this.landmarks.push({ id: 'rio', name: 'Río de la Plata', x: s.x, z: s.z });
  }

  private makeMaterials(): Materials {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const road = (map: THREE.Texture | null, extra: THREE.MeshStandardMaterialParameters = {}) => std({ map, roughness: 0.95, envMapIntensity: 0.35, depthWrite: false, ...extra });
    const facH = T.apartmentFacadeTexture(), roofT = T.roofTileGreyTexture();
    const grassTex = T.grassTexture();
    return {
      // paredes: un solo material (textura de departamentos; las casas usan una UV de revoque liso)
      wallHouse: std({ map: facH, vertexColors: true, roughness: 0.9 }),
      wallBuilding: std({ map: facH, vertexColors: true, roughness: 0.9 }),
      roofFlat: std({ map: roofT, vertexColors: true, roughness: 0.85 }),
      // techos: tejas en gris claro, el color (teja/pizarra/losa) va por vértice
      roofTile: std({ map: roofT, vertexColors: true, roughness: 0.85 }),
      asphalt: road(T.asphaltTexture(false), { color: '#e2d9cc' }),
      asphaltMarked: road(T.asphaltTexture(true), { color: '#e2d9cc' }),
      sidewalk: road(T.sidewalkTexture()),
      path: road(T.sidewalkTexture(), { color: '#d9c7a6' }),
      rail: road(T.ballastTexture()),
      roadLow: road(null, { vertexColors: true }),
      grass: road(grassTex, { envMapIntensity: 0.5, vertexColors: true, transparent: true }),
      paving: road(T.sidewalkTexture(), { color: '#e6dfd2', vertexColors: true, transparent: true }),
      greenLow: road(null, { vertexColors: true }),
      detail: std({ vertexColors: true, roughness: 0.8 }),
      pool: std({ color: '#2b93b8', roughness: 0.2, metalness: 0, envMapIntensity: 0.45 }),
      pond: std({ color: '#3d7fae', roughness: 0.15, depthWrite: false }),
      trunk: std({ color: '#5a4636', roughness: 1 }),
      crown: std({ map: T.leafTexture(), vertexColors: true, roughness: 0.9, envMapIntensity: 0.6 }),
    };
  }

  private makeWater() {
    this.waterNormal = T.waterNormalTexture();
    this.waterNormal.repeat.set(2200, 2200);
    const mat = new THREE.MeshStandardMaterial({
      color: '#2f6f9e', roughness: 0.3, metalness: 0.0, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.18, 0.18), envMapIntensity: 0.6,
    });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), mat);
    this.water.position.y = this.waterY;
    this.water.receiveShadow = !this.low;
    this.water.name = 'rio';
    this.osmRoot.add(this.water);
  }

  private addAttribution(ui: HTMLElement) {
    const d = document.createElement('div');
    d.className = 'world-attribution';
    d.textContent = '© OpenStreetMap contributors';
    this.attribution = d;
    d.style.cssText = 'position:absolute;right:4px;bottom:3px;font:11px/1.2 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.35);padding:2px 6px;border-radius:4px;pointer-events:none;z-index:5;text-shadow:0 1px 1px #000';
    ui.appendChild(d);
  }

  private async loadChunk(c: ChunkState) {
    if (c.data || c.loading) return;
    c.loading = true; this.loadingCount++;
    try {
      c.data = await loadJson<ChunkData>(`chunks/${c.key}.json`);
      // especie con +8 = marca de tronco del horneado: se limpia. Lo sólido tiene que coincidir con lo dibujado:
      // TODOS los árboles que esta calidad dibuja (en 'low', uno de cada dos o los altos, igual que buildTrees) son obstáculo.
      const tr = c.data.t;
      for (let i = 0; i + 3 < tr.length; i += 4) {
        if (tr[i + 3] >= 8) tr[i + 3] -= 8;
        if (this.low && !((i / 4) % 2 === 0 || tr[i + 2] > 13)) continue;
        const k = (Math.floor(tr[i] / 2) + 8192) * 16384 + (Math.floor(tr[i + 1] / 2) + 8192);
        let a = this.trunks.get(k); if (!a) this.trunks.set(k, (a = []));
        a.push(tr[i], tr[i + 1]);
      }
      this.addCrowns(c);
      // autos estacionados (lista determinista): se dibujan solo cerca, pero son obstáculos siempre
      let seed = 7; for (const ch of c.key) seed = seed * 31 + ch.charCodeAt(0);
      c.cars = carSlots(c.data.r, this.meta.kinds, (x, z) => this.bakedGround(x, z), seed, (x, z) => this.landmarks.some((l) => l.id.startsWith('casa-') && Math.hypot(l.x - x, l.z - z) < 16) || this.inHomeLot(x, z, 3));
      const bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < c.cars.length; i += 5) {
        this.addProp(c.cars[i], c.cars[i + 2], 0.92, 2.2, c.cars[i + 3], c.cars[i + 1] + 1.45);
        bb[0] = Math.min(bb[0], c.cars[i]); bb[1] = Math.min(bb[1], c.cars[i + 2]); bb[2] = Math.max(bb[2], c.cars[i]); bb[3] = Math.max(bb[3], c.cars[i + 2]);
      }
      c.carBox = bb;
    } catch (e) {
      // caché negativa con espera creciente (1, 2, 5, 15, 30 s…); un solo aviso por chunk
      c.fails = (c.fails ?? 0) + 1;
      c.retryAt = performance.now() + [1, 2, 5, 15, 30][Math.min(c.fails - 1, 4)] * 1000;
      if (c.fails === 1) console.warn(e);
    } finally { c.loading = false; this.loadingCount--; }
  }

  /** Publica las copas del chunk en la grilla de alturas (el águila y la cámara pasan por encima). */
  private addCrowns(c: ChunkState) {
    if (!c.data || c.crowns) return;
    c.crowns = true;
    const t = c.data.t; const n = Math.floor(t.length / 4);
    for (let i = 0; i < n; i++) {
      const x = t[i * 4], z = t[i * 4 + 1], h = t[i * 4 + 2], sp = t[i * 4 + 3];
      if (this.low && !(i % 2 === 0 || h > 13)) continue; // mismos árboles que se dibujan
      const trunkH = treeTrunkH(h, sp, x, z);
      const { cw, ch } = sp === 3 ? { cw: h * 0.38, ch: h - trunkH } : crownSize(h, sp, trunkH, treeHash(x, z));
      const top = this.bakedGround(x, z) + (sp === 3 ? h : trunkH - ch * 0.12 + ch);
      const rad = cw * 0.42;
      for (let gx = Math.floor((x - rad) / 4); gx <= Math.floor((x + rad) / 4); gx++)
        for (let gz = Math.floor((z - rad) / 4); gz <= Math.floor((z + rad) / 4); gz++) {
          const k = (gx + 4096) * 8192 + (gz + 4096);
          const cur = this.crownTop.get(k);
          if (cur === undefined || cur < top) this.crownTop.set(k, top);
        }
    }
  }

  private buildChunk(c: ChunkState) {
    if (!c.data || c.built) return;
    const low = this.low;
    const g = new THREE.Group(); g.name = 'chunk ' + c.key;
    const gh = (x: number, z: number) => this.bakedGround(x, z);
    const b = buildBuildings(c.data.b, gh, this.mats, (x, z) => this.inHomeLot(x, z, 1.5), low);
    for (const m of b.meshes) { m.castShadow = this.ctx.renderer.shadowMap.enabled; m.receiveShadow = !low; g.add(m); }
    if (!c.solidsDone) {
      c.solidList = b.solids.map((s) => makeSolid(s.ring, s.top, s.ridge));
      for (const s of c.solidList) this.solids.add(s);
      c.fences = b.fences;
      for (const f of b.fences) this.addProp(f.x, f.z, f.hx, f.hz, f.yaw, f.top);
    }
    c.solidsDone = true;
    c.roadMeshes = [...buildRoads(c.data.r, this.meta.kinds, gh, this.mats, true, low), ...buildSmallWater(c.data.w, gh, this.mats)];
    for (const m of c.roadMeshes) g.add(m);
    // detalle (ventanas, rejas, jardines): por celda de 125 m, a pedido cerca de la cámara (ver update)
    c.detailCells = new Map([...b.cells].map(([k, v]) => [k, { ...v, meshes: null }]));
    c.detail = [];
    c.greens = buildGreens(c.data.g ?? [], gh, this.mats, low, (x, z) => {
      for (let j = 0; j < 9; j++) { const a = (j / 8) * Math.PI * 2, r = j === 8 ? 0 : 45; if (this.bakedGround(x + Math.cos(a) * r, z + Math.sin(a) * r) < this.waterY + 0.3) return true; }
      return false;
    });
    for (const m of c.greens) g.add(m);
    c.trees = buildTrees(c.data.t, gh, this.mats, low ? 2 : 1, !low && this.ctx.renderer.shadowMap.enabled);
    if (c.trees) g.add(c.trees.group);
    // memoria: las mallas del chunk no se vuelven a leer en la CPU; al subirlas a la GPU se suelta la copia
    // (?keepgeo la conserva, p. ej. para las verificaciones por raycast)
    if (!this.params.has('keepgeo')) g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
      const geo = m.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      if (!geo.boundingBox) geo.computeBoundingBox();
      for (const a of [...Object.values(geo.attributes), ...(geo.index ? [geo.index] : [])]) (a as THREE.BufferAttribute).onUpload(freeArray);
    });
    this.osmRoot.add(g);
    c.group = g; c.built = true;
  }

  /**
   * Red de seguridad (estilo real visible): rayo corto hacia abajo desde 3 m sobre la nena contra la malla
   * visible; si el piso visible está > 0,25 m sobre lo que devolvimos, se corrige esa celda (y vecinas).
   * Para el águila (lejos del suelo), el techo visible bajo ella contra surfaceHeight.
   */
  private safetyNet(focus: THREE.Vector3) {
    const g = this.google; if (!g || !this.googleActive || this.gBlend < 1) return;
    const now = this.time;
    for (const m of [this.gSafeG, this.gSafeS]) if (m.size > 400) for (const [k, v] of m) if (now - v.t > 20) m.delete(k);
    const api = this.groundHeight(focus.x, focus.z);
    const onFoot = focus.y - api < 3;
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = focus.x + dx, z = focus.z + dz;
      if (onFoot) {
        const y = g.raycastDown(x, z, Math.max(focus.y, api) + 3);
        const a = this.groundHeight(x, z);
        if (y !== null && y > a + 0.25 && y < focus.y + 3) { this.gSafeG.set(this.cellK(x, z), { y: y + 0.04, t: now }); this.safetyFixes++; }
      } else {
        const y = g.raycastDown(x, z, focus.y + 3);
        const a = this.surfaceHeight(x, z);
        if (y !== null && y > a + 0.25) { this.gSafeS.set(this.cellK(x, z), { y: y + 0.04, t: now }); this.safetyFixes++; }
      }
    }
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.gDirectBudget = 250; this.gSlowBudget = 6;
    // primero las celdas que se pidieron y no entraron en el cuadro anterior (NPC lejos, puntos repetidos)
    if (this.gWanted.size && this.google) {
      for (const k of this.gWanted) { if (this.gDirectBudget <= 120) break; this.gWanted.delete(k); if (!this.gDirect.has(k)) this.measureCell(Math.floor(k / 65536) - 32768, (k % 65536) - 32768); }
    }
    if (this.gLast.size > 60000) this.gLast.clear();
    if (this.gDirect.size > 60000) this.gDirect.clear();
    this.safetyNet(focus);
    this.time += dt;
    const cam = this.ctx.camera;
    const camH = cam.position.y - this.bakedGround(cam.position.x, cam.position.z);
    this.updateGoogle(dt, camH, focus);
    if (this.terrain) {
      // con satélite: a pie y en vuelo bajo manda la maqueta nítida en un círculo amplio alrededor de la cámara
      // (el satélite de cerca son techos y copas fotografiados pegados al piso); el satélite queda para lo lejano
      // y para vuelo alto. El círculo se achica entre 110 y 170 m y su borde es un tramado de 180 m.
      const k = Math.min(1, Math.max(0, (170 - camH) / 60));
      const r = k * (this.low ? 650 + Math.min(camH, 110) * 2 : 900 + Math.min(camH, 110) * 4);
      const W = Math.min(180, r * 0.4);
      const on = r > 30;
      if (this.osmRoot.visible) {
        this.terrain.hideRadius = on ? r - W : 0;
        this.terrain.plainRadius = on ? r - W : 0;
        this.terrain.update(cam.position, camH);
      }
      this.maqueta.group.visible = on;
      this.maqueta.fade.value.set(cam.position.x, cam.position.z, on ? r : 0, W);
      if (on) this.maqueta.update(cam.position, r);
    } else this.maqueta.update(cam.position, 0);
    this.env.update(focus, cam);
    this.waterNormal.offset.set(this.time * 0.004, this.time * 0.0025);
    for (const h of this.homes) { h.update(this.time, cam.position, camH); if (this.googleActive) h.setFloorY(this.groundHeight(h.spot.x, h.spot.z)); }
    this.vida?.update(dt, this.time, cam.position, focus, camH);
    for (const l of this.lod) {
      const dd = Math.hypot(l.x - cam.position.x, l.z - cam.position.z) - l.r;
      l.o.visible = camH < l.maxH && dd < l.d;
      // muy lejos: buffers de la GPU liberados (se vuelven a subir solos); las geometrías compartidas no se tocan
      const m = l.o as THREE.Mesh;
      if (dd > l.d + 1500) { if (!l.freed && m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh) { m.geometry.dispose(); l.freed = true; } } else l.freed = false;
    }

    // carga progresiva: datos de los chunks más cercanos sin cargar
    const list = [...this.chunks.values()].sort((a, b) => Math.hypot(a.cx - focus.x, a.cz - focus.z) - Math.hypot(b.cx - focus.x, b.cz - focus.z));
    let n = 0;
    const now = performance.now();
    // datos: en celular solo alrededor (los lejanos se sueltan enteros: obstáculos, árboles, sólidos)
    const loadR = this.low ? 1900 : Infinity, dropR = this.low ? 2700 : Infinity;
    for (const c of list) {
      const d = Math.hypot(c.cx - focus.x, c.cz - focus.z) - 250;
      if (d > loadR) break;
      if (!c.data && !c.loading && this.loadingCount < 4 && !((c.retryAt ?? 0) > now)) { void this.loadChunk(c); if (++n >= 2) break; }
    }
    if (dropR < Infinity && this.frameN++ % 30 === 0) for (const c of list) if (c.data && !c.loading && Math.hypot(c.cx - focus.x, c.cz - focus.z) - 250 > dropR) this.dropData(c);
    if (!this.osmRoot.visible) {
      // mapa real: lo construido del dibujado se suelta si queda lejos
      // (en real no se dibuja: más allá de ~1,5–2 km de la cámara no se guarda; si vuelve el dibujado, se reconstruye)
      for (const c of list) if (c.group && Math.hypot(c.cx - cam.position.x, c.cz - cam.position.z) - 250 > (this.low ? 1500 : 2000)) this.unloadChunk(c);
      return;
    }
    // construir con presupuesto de tiempo
    const t0 = performance.now();
    for (const c of list) {
      if (c.data && !c.built) {
        if (Math.hypot(c.cx - cam.position.x, c.cz - cam.position.z) - 250 > (this.low ? 1200 : 5000) + 150) continue; // lejos: no construir
        this.buildChunk(c); if (performance.now() - t0 > (this.low ? 5 : 8)) break;
      }
    }
    // visibilidad por distancia (chunks, árboles, pasto a baja altura)
    const low = this.low;
    const chunkMax = low ? 1200 : 5000;
    const hiDist = low ? 200 : 400, treeMax = low ? 750 : 2600;
    const greensOn = camH < 30;
    for (const c of list) {
      if (!c.group) continue;
      const d = Math.max(0, Math.hypot(c.cx - cam.position.x, c.cz - cam.position.z) - 250);
      c.group.visible = d < chunkMax;
      if (c.roadMeshes) for (const m of c.roadMeshes) m.visible = d < (low ? 600 : 1200);
      if (c.detailCells) for (const [key, cell] of c.detailCells) {
        // distancia de la cámara a la celda de 125 m: completo cerca (en 'low' ~60 m alrededor), mínimo en la media distancia
        const nd = Math.hypot(Math.max(Math.abs(cell.cx - cam.position.x) - 62.5, 0), Math.max(Math.abs(cell.cz - cam.position.z) - 62.5, 0));
        const near = nd < (low ? 60 : 330), far = low && !near && nd < 200;
        if ((near || far) && d < 600) {
          if (!cell.meshes) this.detailQueue.push({ c, key, nd });
          else for (const m of cell.meshes) m.visible = m.userData.far ? far : near;
        } else if (cell.meshes) {
          for (const m of cell.meshes) m.visible = false;
          // bien lejos: se suelta (memoria); se vuelve a construir si la cámara vuelve
          if (nd > (low ? 320 : 520)) { for (const m of cell.meshes) { m.geometry.dispose(); m.removeFromParent(); } cell.meshes = null; }
        }
      }
      if (c.greens) for (const m of c.greens) m.visible = greensOn && d < 600;
      if (!c.trees) continue;
      c.trees.group.visible = d < treeMax;
      c.trees.hi[1].visible = d < hiDist * 1.2; // troncos
    }
    // celdas de detalle pedidas: las más cercanas primero, con presupuesto de tiempo
    if (this.detailQueue.length) {
      this.detailQueue.sort((a, b) => a.nd - b.nd);
      const t1 = performance.now();
      for (const q of this.detailQueue) {
        if (performance.now() - t1 > (low ? 3 : 5)) break;
        this.buildDetailCell(q.c, q.key);
      }
      this.detailQueue.length = 0;
    }
    // descarga de chunks muy lejanos (sesiones largas en celulares): se reconstruyen si se vuelve
    const unload = chunkMax + (low ? 300 : 900);
    for (const c of list) {
      if (!c.group) continue;
      const d = Math.max(0, Math.hypot(c.cx - cam.position.x, c.cz - cam.position.z) - 250);
      if (d > unload) this.unloadChunk(c);
    }
    this.updateNearCrowns(cam.position);
  }

  /** Copa detallada para los árboles cercanos a la cámara (la copa simple del chunk queda adentro, tapada). */
  private updateNearCrowns(cam: THREE.Vector3) {
    this.nearT++;
    if (cam.distanceToSquared(this.nearAt) < 36 && this.nearT % 20 !== 0) return;
    this.nearAt.copy(cam);
    const R = this.nearTreeR, R2 = R * R, S = this.meta.chunkSize;
    const dst = this.nearCrowns.instanceMatrix.array as Float32Array, dcol = this.nearCrowns.instanceColor!.array as Float32Array;
    const cap = dst.length / 16;
    let n = 0;
    for (const c of this.chunks.values()) {
      if (!c.trees || !c.group?.visible) continue;
      const dx = Math.max(c.cx - S / 2 - cam.x, 0, cam.x - c.cx - S / 2), dz = Math.max(c.cz - S / 2 - cam.z, 0, cam.z - c.cz - S / 2);
      if (dx * dx + dz * dz > R2) continue;
      const im = c.trees.hi[0]; const src = im.instanceMatrix.array as Float32Array, scol = im.instanceColor?.array as Float32Array | undefined;
      for (let i = 0; i < im.count && n < cap; i++) {
        const x = src[i * 16 + 12] - cam.x, y = src[i * 16 + 13] - cam.y, z = src[i * 16 + 14] - cam.z;
        if (x * x + y * y + z * z > R2) continue;
        dst.set(src.subarray(i * 16, i * 16 + 16), n * 16);
        if (scol) dcol.set(scol.subarray(i * 3, i * 3 + 3), n * 3);
        n++;
      }
    }
    this.nearCrowns.count = n;
    this.nearCrowns.instanceMatrix.needsUpdate = true;
    this.nearCrowns.instanceColor!.needsUpdate = true;
    // autos estacionados
    const CR = this.carR, CR2 = CR * CR, cm = this.nearCars, cap2 = cm.instanceMatrix.count;
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    const cand: number[] = [], candI: number[] = [], candA: Float32Array[] = [];
    let k = 0;
    if (cam.y - this.bakedGround(cam.x, cam.z) < 120) for (const c of this.chunks.values()) {
      // (los autos salen de las calles del chunk, que pueden pasarse de su cuadrado: se usa la caja de los autos;
      // tampoco importa si el chunk ya está construido: si bloquean, se dibujan)
      if (!c.cars || !c.carBox) continue;
      const bb = c.carBox;
      const dx = Math.max(bb[0] - cam.x, 0, cam.x - bb[2]), dz = Math.max(bb[1] - cam.z, 0, cam.z - bb[3]);
      if (dx * dx + dz * dz > CR2) continue;
      const a = c.cars;
      for (let i = 0; i < a.length; i += 5) {
        const x = a[i] - cam.x, z = a[i + 2] - cam.z, d2 = x * x + z * z;
        if (d2 <= CR2) { cand.push(d2); candI.push(i); candA.push(a); }
      }
    }
    // los más cercanos primero si no entran todos (los cercanos son los que la nena puede tocar)
    const nC = cand.length, ord = Array.from({ length: nC }, (_, j) => j);
    if (nC > cap2) ord.sort((p, q) => cand[p] - cand[q]);
    for (let j = 0; j < nC && k < cap2; j++) {
      const i = candI[ord[j]], a = candA[ord[j]];
      m4.makeRotationY(a[i + 3]); m4.setPosition(a[i], a[i + 1], a[i + 2]);
      cm.setMatrixAt(k, m4); cm.setColorAt(k, col.set(CAR_COLORS[a[i + 4]])); k++;
    }
    cm.count = k; cm.instanceMatrix.needsUpdate = true; cm.instanceColor!.needsUpdate = true;
  }

  /** Terreno horneado (sin techos), con y=0 en Plaza Mitre. */
  bakedGround(x: number, z: number): number {
    return this.hf ? this.hf.sample(x, z) - this.yOffset : 0;
  }

  /**
   * Mapa real visible: el punto según la malla de Google (null = sin malla ahí: respaldo horneado + residuo local,
   * para no quedar bajo el piso). undefined = se usan los datos horneados (mapa dibujado).
   */
  private gq(x: number, z: number) { return this.gcol && this.gBlend > 0 ? this.gcol.query(x, z) : undefined; }
  /** mezcla 0→1 (~0,8 s) entre alturas horneadas y de Google al cambiar de mundo: la nena y el águila no saltan */
  private gBlend = 0;
  private mixG(baked: number, real: number) { return baked + (real - baked) * this.gBlend; }
  /** respaldo sin BVH: rayo directo contra las teselas visibles (caché por celda de 1 m, pocos por cuadro) */
  private gDirect = new Map<number, number>();
  private gDirectBudget = 0; private gSlowBudget = 0;
  /** última altura real medida por celda (sobrevive a los cambios de tesela) y celdas pedidas sin presupuesto */
  private gLast = new Map<number, number>();
  private gWanted = new Set<number>();
  /** diferencia Google − horneado por celda de 64 m */
  private gResGrid = new Map<number, number>();
  /** red de seguridad: piso/techo visibles medidos bajo la nena/águila que corrigen la respuesta en esa celda */
  private gSafeG = new Map<number, { y: number; t: number }>();
  private gSafeS = new Map<number, { y: number; t: number }>();
  safetyFixes = 0;
  private cellK(x: number, z: number) { return (Math.floor(x) + 32768) * 65536 + (Math.floor(z) + 32768); }
  /** Superficie visible (tope) por rayo directo, para cuando la caché/BVH no tiene la celda. */
  private gFallback(x: number, z: number): number {
    const k = this.cellK(x, z), c = this.gDirect.get(k);
    if (c !== undefined) return c;
    if (this.google && this.gDirectBudget > 0) {
      const v = this.measureCell(x, z);
      if (v !== null) return v;
    } else if (this.google) this.gWanted.add(k); // sin rayos este cuadro: va primero en el próximo
    // sin dato nuevo: la última altura real medida en esa celda (aunque la tesela haya cambiado), o el horneado más
    // la diferencia real conocida más cercana (grilla de 64 m) — nunca el horneado "crudo"
    const last = this.gLast.get(k);
    if (last !== undefined) return last;
    return this.bakedGround(x, z) + this.nearResid(x, z);
  }

  /** Mide la celda con un rayo (BVH; si no hay, rayo directo) y guarda la altura y la diferencia con lo horneado. */
  private measureCell(x: number, z: number): number | null {
    const g = this.google; if (!g) return null;
    this.gDirectBudget--;
    const cx = Math.floor(x) + 0.5, cz = Math.floor(z) + 0.5;
    const h = g.rays.cast(cx, cz, 3000, g.isActive);
    let y: number | null = h ? h.y : null;
    if (y === null && this.gSlowBudget-- > 0) y = g.raycastDown(cx, cz, 3000);
    if (y === null) return null;
    const k = this.cellK(x, z);
    this.gDirect.set(k, y); this.gLast.set(k, y);
    this.gResGrid.set(this.resKey(cx, cz), y - this.bakedGround(cx, cz));
    return y;
  }
  private resKey(x: number, z: number) { return (Math.floor(x / 64) + 4096) * 8192 + (Math.floor(z / 64) + 4096); }
  /** diferencia Google − horneado más cercana conocida (misma celda de 64 m o vecinas), o la típica de la zona */
  private nearResid(x: number, z: number): number {
    const r = this.gResGrid.get(this.resKey(x, z)); if (r !== undefined) return r;
    for (let d = 1; d <= 3; d++) for (let i = -d; i <= d; i++) for (let j = -d; j <= d; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== d) continue;
      const v = this.gResGrid.get(this.resKey(x + i * 64, z + j * 64)); if (v !== undefined) return v;
    }
    return this.gcol?.resid ?? 0;
  }
  private safeG(x: number, z: number, v: number) { const c = this.gSafeG.get(this.cellK(x, z)); return c && c.y > v ? c.y : v; }
  private safeS(x: number, z: number, v: number) { const c = this.gSafeS.get(this.cellK(x, z)); return c && c.y > v ? c.y : v; }

  groundHeight(x: number, z: number): number {
    const b = this.bakedGround(x, z);
    const p = this.gq(x, z);
    if (p === undefined) return b;
    return Math.max(this.mixG(b, this.safeG(x, z, p ? p.ground : this.gFallback(x, z))), this.waterY);
  }

  surfaceHeight(x: number, z: number): number {
    const p = this.gq(x, z);
    const h = p !== undefined && this.gBlend >= 1 ? this.bakedGround(x, z) : this.bakedSurface(x, z);
    if (p === undefined) return h;
    // real: el tope de la malla (techos reales: el águila no los atraviesa)
    return Math.max(this.mixG(h, this.safeS(x, z, p ? p.top : this.gFallback(x, z))), this.waterY);
  }

  private bakedSurface(x: number, z: number): number {
    let h = this.bakedGround(x, z);
    const s = this.solids.find(x, z);
    if (s) h = Math.max(h, s.top + s.ridge * 0.5);
    const pt = this.propTop(x, z); if (pt > h) h = pt;
    const tt = this.vida ? this.vida.carTop(x, z) : -Infinity; if (tt > h) h = tt;
    const ct = this.crownTop.get((Math.floor(x / 4) + 4096) * 8192 + (Math.floor(z / 4) + 4096));
    if (ct !== undefined && ct > h) h = ct;
    return Math.max(h, this.waterY);
  }

  /**
   * Altura (y de mundo) de lo sólido BAJO en (x, z): autos, bancos, faroles, monumento y sólidos de hasta 3,5 m
   * sobre el suelo (cercos, muretes); sin copas de árboles ni techos. Sin obstáculo = suelo (o nivel del agua).
   */
  lowObstacleHeight(x: number, z: number): number {
    const p = this.gq(x, z);
    if (p !== undefined && this.gBlend >= 0.5) {
      if (p) return Math.max(p.top - p.street < 3.5 ? p.top : p.ground, this.waterY);
      return Math.max(this.gFallback(x, z), this.waterY);
    }
    const g = this.bakedGround(x, z);
    let h = g;
    const s = this.solids.find(x, z);
    if (s && s.top - g <= 3.5) h = Math.max(h, s.top);
    const pt = this.propTop(x, z); if (pt > h) h = pt;
    return Math.max(h, this.waterY);
  }

  private addProp(x: number, z: number, hx: number, hz: number, yaw: number, top: number) {
    const r = Math.hypot(hx, hz), c = Math.cos(yaw), s = Math.sin(yaw);
    for (let gx = Math.floor((x - r) / 4); gx <= Math.floor((x + r) / 4); gx++)
      for (let gz = Math.floor((z - r) / 4); gz <= Math.floor((z + r) / 4); gz++) {
        const k = (gx + 4096) * 8192 + (gz + 4096);
        let a = this.props.get(k); if (!a) this.props.set(k, (a = []));
        a.push(x, z, hx, hz, c, s, top);
      }
  }

  /** Tope del obstáculo chico en (x, z), o -Infinity. */
  private propTop(x: number, z: number): number {
    const a = this.props.get((Math.floor(x / 4) + 4096) * 8192 + (Math.floor(z / 4) + 4096));
    let top = -Infinity; if (!a) return top;
    for (let i = 0; i < a.length; i += 7) {
      const dx = x - a[i], dz = z - a[i + 1];
      // ejes locales: X = (cos, -sin), Z = (sin, cos) (rotación en Y de three.js)
      const u = dx * a[i + 4] - dz * a[i + 5], v = dx * a[i + 5] + dz * a[i + 4];
      if (Math.abs(u) <= a[i + 2] && Math.abs(v) <= a[i + 3] && a[i + 6] > top) top = a[i + 6];
    }
    return top;
  }

  /** ¿Hay agua del río en (x, z)? (suelo por debajo de waterLevel) */
  isWater(x: number, z: number): boolean {
    return this.bakedGround(x, z) < this.waterY;
  }

  isBlocked(x: number, z: number): boolean {
    const p = this.gq(x, z);
    if (p !== undefined && this.gBlend >= 0.5) {
      // real: choques de la malla (y los trenes, que se ven en los dos estilos); sin malla, nada invisible bloquea
      return p ? p.blocked : false; // (los trenes no se muestran en real: no bloquean)
    }
    if (this.solids.find(x, z) !== null) return true;
    if (this.propTop(x, z) > -Infinity) return true;
    if (this.vida && this.vida.carTop(x, z) > -Infinity) return true; // trenes (se dibujan siempre que estén cerca)
    const gx = Math.floor(x / 2), gz = Math.floor(z / 2);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = this.trunks.get((gx + i + 8192) * 16384 + (gz + j + 8192)); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) { const dx = a[k] - x, dz = a[k + 1] - z; if (dx * dx + dz * dz < 0.16) return true; }
    }
    return false;
  }

  private frameN = 0;
  private detailQueue: { c: ChunkState; key: string; nd: number }[] = [];

  private buildDetailCell(c: ChunkState, key: string) {
    const cell = c.detailCells?.get(key);
    if (!cell || cell.meshes || !c.data || !c.group) return;
    const b = buildBuildings(c.data.b, (x, z) => this.bakedGround(x, z), this.mats, (x, z) => this.inHomeLot(x, z, 1.5), this.low, { cell: key });
    cell.meshes = b.meshes;
    for (const m of b.meshes) {
      m.castShadow = this.ctx.renderer.shadowMap.enabled; m.receiveShadow = !this.low; m.visible = false;
      if (!this.params.has('keepgeo')) { const geo = m.geometry; geo.computeBoundingSphere(); for (const a of [...Object.values(geo.attributes), ...(geo.index ? [geo.index] : [])]) (a as THREE.BufferAttribute).onUpload(freeArray); }
      c.group.add(m);
    }
  }

  /** Suelta los datos de un chunk muy lejano (celular) y todo lo que publicó: autos, cercos, troncos, copas, sólidos. */
  private dropData(c: ChunkState) {
    this.unloadChunk(c);
    if (c.cars) for (let i = 0; i < c.cars.length; i += 5) this.removeProp(c.cars[i], c.cars[i + 2], 0.92, 2.2);
    if (c.fences) for (const f of c.fences) this.removeProp(f.x, f.z, f.hx, f.hz);
    if (c.solidList) for (const s of c.solidList) this.solids.remove(s);
    const t = c.data?.t ?? [];
    for (let i = 0; i + 3 < t.length; i += 4) {
      const x = t[i], z = t[i + 1];
      const k = (Math.floor(x / 2) + 8192) * 16384 + (Math.floor(z / 2) + 8192), a = this.trunks.get(k);
      if (a) { for (let j = a.length - 2; j >= 0; j -= 2) if (a[j] === x && a[j + 1] === z) a.splice(j, 2); if (!a.length) this.trunks.delete(k); }
      const rad = Math.max(2, t[i + 2] * 0.3);
      for (let gx = Math.floor((x - rad) / 4); gx <= Math.floor((x + rad) / 4); gx++)
        for (let gz = Math.floor((z - rad) / 4); gz <= Math.floor((z + rad) / 4); gz++) this.crownTop.delete((gx + 4096) * 8192 + (gz + 4096));
    }
    c.data = undefined; c.cars = undefined; c.carBox = undefined; c.fences = undefined; c.solidList = undefined;
    c.solidsDone = false; c.crowns = false;
  }

  private removeProp(x: number, z: number, hx: number, hz: number) {
    const r = Math.hypot(hx, hz);
    for (let gx = Math.floor((x - r) / 4); gx <= Math.floor((x + r) / 4); gx++)
      for (let gz = Math.floor((z - r) / 4); gz <= Math.floor((z + r) / 4); gz++) {
        const k = (gx + 4096) * 8192 + (gz + 4096), a = this.props.get(k); if (!a) continue;
        for (let j = a.length - 7; j >= 0; j -= 7) if (a[j] === x && a[j + 1] === z) a.splice(j, 7);
        if (!a.length) this.props.delete(k);
      }
  }

  /** Libera la geometría de un chunk lejano (los materiales y geometrías de árboles son compartidos). */
  private unloadChunk(c: ChunkState) {
    if (!c.group) return;
    c.group.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) im.dispose();
      else if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    if (c.trees) for (const im of c.trees.hi) im.dispose();
    c.group.removeFromParent();
    c.group = undefined; c.built = false; c.trees = null; c.roadMeshes = undefined; c.detail = undefined; c.detailCells = undefined; c.greens = undefined;
  }
}

function freeArray(this: THREE.BufferAttribute) { (this as unknown as { array: unknown }).array = null; }

export function createWorld(): WorldApi {
  return new World();
}
