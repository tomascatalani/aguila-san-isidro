// Personajes. Las caras van en public/faces/<id>.png (recortadas, fondo transparente).
// Si falta el archivo, se usa una cara dibujada de reemplazo.
export interface CharacterDef { id: string; name: string; role: 'player' | 'npc'; heightM: number; shirt: string; pants: string; }

export const CHARACTERS: CharacterDef[] = [
  { id: 'nena', name: 'La protagonista', role: 'player', heightM: 1.25, shirt: '#ff6fa8', pants: '#3b5bdb' },
  { id: 'tom', name: 'Tom', role: 'npc', heightM: 1.8, shirt: '#2f9e44', pants: '#343a40' },
  { id: 'barbara', name: 'Barbara', role: 'npc', heightM: 1.65, shirt: '#e8590c', pants: '#495057' },
  { id: 'almendrita', name: 'Almendrita', role: 'npc', heightM: 1.3, shirt: '#ae3ec9', pants: '#1c7ed6' },
];

/** Token gratuito de Cesium ion (opcional). Con él se cargan las teselas fotorrealistas 3D. Sin él, mapa satelital + edificios OSM. */
export const CESIUM_ION_TOKEN: string = import.meta.env.VITE_CESIUM_ION_TOKEN ?? '';
