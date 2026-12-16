// La protagonista es Almendrita (4 años, no lee: todo con íconos, fotos y voz). Sus fotos: carpeta 'almendrita' o 'nena' -> public/faces/nena.png
// Personajes. Las caras van en public/faces/<id>.png (recortadas, fondo transparente).
// Si falta el archivo, se usa una cara dibujada de reemplazo.
export interface CharacterDef { id: string; name: string; role: 'player' | 'npc'; heightM: number; shirt: string; pants: string;
  /** Cómo le dice la protagonista (para misiones y globitos): 'papá', 'mamá'... */
  label?: string;
  /** id del landmark de su casa (lo provee el mundo). Si está, el personaje anda por ahí cerca. */
  home?: string;
  /** 'roam' = corre por toda la ciudad sin casa fija */
  behavior?: 'home' | 'roam'; }

export const CHARACTERS: CharacterDef[] = [
  { id: 'nena', name: 'Almendrita', role: 'player', heightM: 1.05, shirt: '#ff6fa8', pants: '#3b5bdb' },
  { id: 'tom', name: 'Tom', label: 'papá', role: 'npc', heightM: 1.8, shirt: '#2f9e44', pants: '#343a40', home: 'casa-tom', behavior: 'home' },
  { id: 'barbara', name: 'Barbara', label: 'Barbara', role: 'npc', heightM: 1.65, shirt: '#e8590c', pants: '#495057', home: 'casa-barbara', behavior: 'home' },
  { id: 'giuli', name: 'Giuli', label: 'mamá', role: 'npc', heightM: 1.65, shirt: '#0ca678', pants: '#5c4033', home: 'casa-giuli', behavior: 'home' },
];

/** Token gratuito de Cesium ion (opcional). Con él se cargan las teselas fotorrealistas 3D. Sin él, mapa satelital + edificios OSM. */
export const CESIUM_ION_TOKEN: string = import.meta.env.VITE_CESIUM_ION_TOKEN ?? '';

/** Casas de los personajes: el mundo las ubica (por calle y altura en los datos de OSM) y las publica como landmarks con estos ids. */
export const HOMES: { id: string; name: string; street: string; number: number; locality: string }[] = [
  { id: 'casa-barbara', name: 'Casa de Barbara', street: 'Martín y Omar', number: 381, locality: 'San Isidro' },
  { id: 'casa-tom', name: 'Casa de Tom', street: 'Vuelta de Obligado', number: 458, locality: 'Acassuso' },
  { id: 'casa-giuli', name: 'Casa de Giuli', street: 'Pringles', number: 1767, locality: 'Martínez' },
];
