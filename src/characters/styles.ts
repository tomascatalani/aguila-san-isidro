// Aspecto de cada personaje (lo que no está en core/config.ts): pelo, piel por defecto, mangas, frases.
// Cuando lleguen las fotos reales, ajustar acá el color/estilo de pelo para que combine con la cara.
import { CHARACTERS, type CharacterDef } from '../core/config';

export type HairStyle = 'short' | 'long' | 'ponytail' | 'pigtails' | 'bun' | 'bald' | 'curly' | 'bob';
export type Build = 'man' | 'woman' | 'kid';

export interface Look {
  id: string;
  name: string;
  heightM: number;
  shirt: string;
  pants: string;
  shoes: string;
  /** piel por defecto (si hay foto, se reemplaza por el color muestreado de la foto) */
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  /** contextura: proporciones del cuerpo (kid = cabeza grande, piernas y torso cortos) */
  build: Build;
  /** barba 3D alrededor de la mandíbula (la cara de la foto ya la trae al frente) */
  beard: boolean;
  /** cómo le dice la protagonista ('papá', 'mamá'…) — es lo que va en la etiqueta */
  label: string;
  sleeves: 'short' | 'long';
  legs: 'long' | 'shorts';
  /** cabeza más grande (1 = realista). 1.3–1.5 = "cabezón" simpático */
  headScale: number;
  /** cara real en public/faces/<id>.png */
  photo: boolean;
  /** mostrar etiqueta flotante */
  showLabel: boolean;
  /** vestido (color) con cinta (color): en vez de remera + pantalón */
  dress?: { color: string; sash: string };
  /** color de su casa: aro del retrato flotante que se ve de lejos */
  ring?: string;
}

// Elegidos mirando las caras reales de public/faces (pelo, barba, piel).
const FAMILY: Record<string, Partial<Look>> = {
  // en sus fotos usa vestidos celestes/blancos de princesa con zapatillas blancas
  nena: { hair: '#5b3b26', hairStyle: 'bob', sleeves: 'short', legs: 'shorts', shoes: '#f8f9fa', skin: '#f3d2bd', build: 'kid', dress: { color: '#a9d2f7', sash: '#ff6fa8' } },
  tom: { hair: '#1f1713', hairStyle: 'short', beard: false, sleeves: 'short', legs: 'long', shoes: '#212529', skin: '#d9a98a', build: 'man', ring: '#4dabf7' },
  barbara: { hair: '#3a2417', hairStyle: 'long', sleeves: 'long', legs: 'long', shoes: '#7c2d12', skin: '#e8b99c', build: 'woman', ring: '#f783ac' },
  giuli: { hair: '#4a3426', hairStyle: 'bun', sleeves: 'short', legs: 'long', shoes: '#343a40', skin: '#d8a88a', build: 'woman', ring: '#ffd43b' },
};

export function lookFor(def: CharacterDef): Look {
  const f = FAMILY[def.id] ?? {};
  const kid = def.heightM < 1.35;
  return {
    id: def.id, name: def.name, heightM: def.heightM, shirt: def.shirt, pants: def.pants,
    shoes: '#343a40', skin: '#eab995', hair: '#4a3020', hairStyle: 'short', sleeves: 'short', legs: 'long',
    build: kid ? 'kid' : 'man', beard: false, label: def.label ?? def.name,
    headScale: kid ? 1.0 : 1.04, photo: true, showLabel: def.role === 'npc',
    ...f,
  };
}

export function lookById(id: string): Look {
  const def = CHARACTERS.find((c) => c.id === id);
  if (def) return lookFor(def);
  return lookFor({ id, name: id, role: 'npc', heightM: 1.72, shirt: '#868e96', pants: '#343a40' });
}

// ---------------------------------------------------------------- peatones genéricos
const SHIRTS = ['#e03131', '#1971c2', '#f08c00', '#2b8a3e', '#f8f9fa', '#212529', '#9c36b5', '#0c8599', '#fcc419', '#d6336c', '#5c940d', '#495057', '#74c0fc', '#ffa8a8'];
const PANTS = ['#1c3d5a', '#343a40', '#495057', '#5c3d2e', '#2b2b2b', '#1864ab', '#8d7b68', '#e9ecef', '#364fc7'];
const SKINS = ['#f6d3b8', '#eab995', '#d9a37f', '#c68863', '#a36a46', '#7d4b2e', '#f1c7a5'];
const HAIRS = ['#1b1210', '#3b2a20', '#5a3621', '#8a5a32', '#b08850', '#d8c07a', '#7a7a7a', '#c9c9c9', '#a5402d'];
const STYLES: HairStyle[] = ['short', 'bob', 'pigtails', 'ponytail', 'curly'];

export function randomLook(seed: number): Look {
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const kid = r() < 0.18;
  const woman = !kid && r() < 0.5;
  const style = woman ? pick(['long', 'ponytail', 'bun', 'bob', 'curly'] as HairStyle[]) : kid ? pick(STYLES) : pick(['short', 'short', 'bald', 'curly'] as HairStyle[]);
  const hair = style === 'bald' ? '#7a7a7a' : pick(HAIRS);
  return {
    id: `peaton-${seed}`, name: '', label: '', heightM: kid ? 1.1 + r() * 0.25 : woman ? 1.55 + r() * 0.17 : 1.68 + r() * 0.2,
    build: kid ? 'kid' : woman ? 'woman' : 'man', beard: !kid && !woman && r() < 0.3,
    shirt: pick(SHIRTS), pants: pick(PANTS), shoes: pick(['#212529', '#f8f9fa', '#5c3d2e', '#1c7ed6', '#495057']),
    skin: pick(SKINS), hair, hairStyle: style,
    sleeves: r() < 0.6 ? 'short' : 'long', legs: r() < 0.25 ? 'shorts' : 'long',
    headScale: 0.95 + r() * 0.1, photo: false, showLabel: false,
  };
}

// ---------------------------------------------------------------- frases
// La protagonista tiene 4 años y no lee: cada globito lleva un emoji grande + texto corto.
export interface Line { e: string; t: string }
export interface Lines {
  /** saludo cuando ella está quieta o caminando */
  greet: Line[];
  /** cuando viene corriendo */
  running: Line[];
  /** cuando es águila y vuela por arriba */
  eagle: Line[];
  /** cuando no hay lugar a la vista junto a ella (contra una pared): la llama desde lo abierto */
  call?: Line[];
}
export const LINES: Record<string, Lines> = {
  tom: {
    greet: [{ e: '👋', t: '¡Hola, hija!' }, { e: '❤️', t: '¡Te quiero!' }, { e: '🤗', t: '¡Un abrazo!' }, { e: '🍦', t: '¿Helado?' }, { e: '✋', t: '¡Chocá los cinco!' }],
    running: [{ e: '🏃‍♀️', t: '¡Qué rápida!' }, { e: '⚡', t: '¡Sos un rayo!' }],
    eagle: [{ e: '🦅', t: '¡Mi hija vuela!' }, { e: '👀', t: '¡Te veo, Almen!' }, { e: '😍', t: '¡Qué linda águila!' }, { e: '👋', t: '¡Hola, águila!' }],
    call: [{ e: '🙋', t: '¡Almen, acá!' }, { e: '👋', t: '¡Acá está papá!' }],
  },
  giuli: {
    greet: [{ e: '👋', t: '¡Hola, mi amor!' }, { e: '❤️', t: '¡Te quiero!' }, { e: '😘', t: '¡Muack!' }, { e: '🤗', t: '¡Vení, abrazo!' }],
    running: [{ e: '🏃‍♀️', t: '¡Qué rápida!' }, { e: '😄', t: '¡Cuidado, mi amor!' }],
    eagle: [{ e: '🦅', t: '¡Qué alto!' }, { e: '😮', t: '¡Wow, cómo volás!' }, { e: '❤️', t: '¡Mi águila!' }, { e: '👀', t: '¡Te veo, Almen!' }],
    call: [{ e: '🙋', t: '¡Almen, acá!' }, { e: '👋', t: '¡Acá está mamá!' }],
  },
  barbara: {
    greet: [{ e: '👋', t: '¡Hola, Almendrita!' }, { e: '❤️', t: '¡Te quiero!' }, { e: '🌸', t: '¡Qué linda!' }, { e: '🍪', t: '¿Galletitas?' }],
    running: [{ e: '🏃‍♀️', t: '¡Qué rápida!' }, { e: '👏', t: '¡Bravo!' }],
    eagle: [{ e: '😍', t: '¡Qué linda águila!' }, { e: '☁️', t: '¡Qué alto!' }, { e: '👋', t: '¡Hola, águila!' }, { e: '👀', t: '¡Te veo, Almen!' }],
    call: [{ e: '🙋', t: '¡Almen, acá!' }, { e: '👋', t: '¡Acá estoy!' }],
  },
};
export const DEFAULT_LINES: Lines = {
  greet: [{ e: '👋', t: '¡Hola!' }, { e: '😊', t: '¡Qué lindo día!' }],
  running: [{ e: '😮', t: '¡Uy, qué rápida!' }],
  eagle: [{ e: '🦅', t: '¡Mirá, un águila!' }, { e: '😮', t: '¡Wow!' }],
};

// ---------------------------------------------------------------- frases dichas en voz alta (ctx.say)
// Ella no lee: cuando un familiar la saluda, la frase se dice en voz alta. Cortas, cariñosas, con su nombre,
// y quien habla se presenta (la voz es la misma para todos).
export interface Spoken { greet: string[]; eagle: string[]; call?: string[] }
export const SPOKEN: Record<string, Spoken> = {
  tom: {
    greet: ['¡Hola, Almen! ¡Soy papá!', '¡Te quiero, Almendrita! Un beso de papá.', '¡Hola, hija! ¡Un abrazo de papá!'],
    eagle: ['¡Almen, qué alto estás! Te ve papá.', '¡Hola, águila Almendrita! Soy papá.', '¡Qué linda águila! Te veo, Almen.'],
    call: ['¡Almen, acá! ¡Soy papá!', '¡Acá está papá, Almen! Vení.'],
  },
  giuli: {
    greet: ['¡Hola, Almen! ¡Soy mamá!', '¡Te quiero, Almendrita! Un beso de mamá.', '¡Hola, mi amor! ¡Un abrazo de mamá!'],
    eagle: ['¡Almen, qué alto estás! Te ve mamá.', '¡Hola, águila Almendrita! Soy mamá.', '¡Qué águila tan linda, mi amor!'],
    call: ['¡Almen, acá! ¡Soy mamá!', '¡Acá está mamá, mi amor! Vení.'],
  },
  barbara: {
    greet: ['¡Hola, Almen! ¡Soy Barbara!', '¡Te quiero, Almendrita!', '¡Qué linda estás, Almen! Soy Barbara.'],
    eagle: ['¡Hola, águila Almendrita! Soy Barbara.', '¡Qué linda águila!', '¡Te veo, Almen!'],
    call: ['¡Almen, acá! ¡Soy Barbara!', '¡Acá estoy, Almen! Soy Barbara.'],
  },
};
export function spokenFor(id: string, label: string): Spoken {
  return SPOKEN[id] ?? { greet: [`¡Hola, Almen! ¡Soy ${label}!`, '¡Te quiero, Almendrita!'], eagle: ['¡Hola, águila Almendrita!'], call: [`¡Almen, acá! ¡Soy ${label}!`] };
}
