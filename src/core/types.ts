// CONTRATOS ENTRE MÓDULOS. Cada agente implementa su parte; nadie cambia estos tipos sin avisar al director.
import type * as THREE from 'three';

/** Estado de controles. Lo ESCRIBE src/ui (teclado, mouse, táctil). Lo LEE src/player. */
export interface InputState {
  /** Movimiento -1..1. y>0 = adelante. En vuelo: x = girar/alabear, y = picar(+)/subir(-) si no hay flapUp */
  move: { x: number; y: number };
  /** Delta de mirada acumulado este frame, en radianes. dx>0 = girar a la derecha, dy>0 = mirar abajo. El player lo consume y lo pone en 0. */
  look: { dx: number; dy: number };
  jump: boolean;        // caminando: saltar. volando: aletear/subir
  sprint: boolean;      // caminando: correr. volando: picada rápida
  /** Pulso de un frame: pedir transformación niña <-> águila. El player lo consume y lo pone en false. */
  transform: boolean;
}

export interface Landmark { id: string; name: string; x: number; z: number; }
export interface RoadPath { points: { x: number; z: number }[]; kind: string; }

/** Implementado por src/world */
export interface WorldApi {
  init(ctx: GameContext): Promise<void>;
  /** focus = posición del jugador; para cargar/descargar zonas */
  update(dt: number, focus: THREE.Vector3): void;
  /** Altura del suelo (terreno, SIN techos) en metros */
  groundHeight(x: number, z: number): number;
  /** Altura de la superficie más alta (techos incluidos) para colisión/aterrizaje. Puede ser = groundHeight. */
  surfaceHeight(x: number, z: number): number;
  /** true si (x,z) está dentro de un edificio (para no atravesar paredes caminando) */
  isBlocked(x: number, z: number): boolean;
  /** Altura (y) del agua del río en coordenadas del mundo. Opcional: usar con `world.waterLevel ?? -Infinity`. */
  waterLevel?: number;
  /** true si (x,z) es agua (río, dársenas). Opcional. */
  isWater?(x: number, z: number): boolean;
  /** Altura (y) de lo sólido BAJO en (x,z): autos, bancos, faroles, monumento, cercos (hasta ~3,5 m). No cuenta copas ni techos. Sin obstáculo devuelve el suelo. Opcional. */
  lowObstacleHeight?(x: number, z: number): number;
  /** Estilo de mapa actual: 'real' = Google fotorrealista también a pie; 'dibujado' = mapa propio (maqueta). Opcional. */
  mapStyle?: 'real' | 'dibujado';
  /** true si el estilo 'real' está disponible (hay token y las teselas cargan). Opcional. */
  realAvailable?: boolean;
  /** Cambia el estilo de mapa en caliente (sin recargar). Opcional. */
  setMapStyle?(style: 'real' | 'dibujado'): void;
  roads: RoadPath[];
  landmarks: Landmark[];
}

export type PlayerMode = 'walk' | 'fly' | 'transforming';

/** Implementado por src/player */
export interface PlayerApi {
  init(ctx: GameContext): Promise<void>;
  update(dt: number): void;
  readonly position: THREE.Vector3;
  /** radianes, sentido horario visto desde arriba: 0 = norte (-Z), π/2 = este (+X). Adelante = (sin h, -cos h) */
  readonly heading: number;
  readonly mode: PlayerMode;
  readonly speed: number; // m/s
}

/** Implementado por src/characters */
export interface CharactersApi {
  init(ctx: GameContext): Promise<void>;
  update(dt: number): void;
}

/** Implementado por src/ui */
export interface UiApi {
  init(ctx: GameContext): Promise<void>;
  update(dt: number): void;
}

/** Personaje humanoide animado (lo construye src/characters, lo usan player y NPCs) */
export type HumanoidAnim = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'wave';
export interface HumanoidRig {
  /** Raíz: pies en y=0, mirando hacia -Z. Para orientar según heading del proyecto: root.rotation.y = -heading */
  root: THREE.Object3D;
  setAnim(anim: HumanoidAnim): void;
  /** Velocidad real de desplazamiento en m/s, para sincronizar el paso de walk/run y que los pies no patinen. */
  setSpeed?(metersPerSecond: number): void;
  update(dt: number): void;
}

export interface GameContext {
  /** Lo setea src/player en init: pide a la cámara encuadrar suavemente un punto del mundo durante unos segundos (p.ej. un familiar recién encontrado). */
  focusOn?: (x: number, z: number, seconds?: number) => void;
  /** Lo setea src/ui en init: dice una frase corta en voz alta (la jugadora tiene 4 años y no lee). Puede no existir todavía: llamar con ctx.say?.(...) en runtime. */
  say?: (text: string) => void;
  /** Posiciones de los NPC de la familia (lo conecta main desde src/characters). */
  npcPositions?: () => { id: string; name?: string; x: number; z: number }[];
  /** Lo setea main.ts con la implementación de src/characters. Si falta, usar un placeholder. */
  buildHumanoid?: (characterId: string) => Promise<HumanoidRig>;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  input: InputState;
  world: WorldApi;
  player: PlayerApi;
  uiRoot: HTMLElement;
  /** Calidad elegida (tablet vieja = 'low') */
  quality: 'low' | 'high';
}
