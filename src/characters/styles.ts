// Aspecto de cada personaje (lo que no está en core/config.ts): pelo, piel por defecto, mangas, frases.
// Cuando lleguen las fotos reales, ajustar acá el color/estilo de pelo para que combine con la cara.
import { CHARACTERS, type CharacterDef } from '../core/config';

export type HairStyle = 'short' | 'long' | 'ponytail' | 'pigtails' | 'bun' | 'bald' | 'curly';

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
  sleeves: 'short' | 'long';
  legs: 'long' | 'shorts';
  /** cabeza más grande (1 = realista). 1.3–1.5 = "cabezón" simpático */
  headScale: number;
  /** cara real en public/faces/<id>.png */
  photo: boolean;
  /** mostrar etiqueta con el nombre */
  label: boolean;
}

const FAMILY: Record<string, Partial<Look>> = {
  nena: { hair: '#5a3621', hairStyle: 'ponytail', sleeves: 'short', legs: 'long', shoes: '#f8f9fa', skin: '#f1c7a5' },
  tom: { hair: '#3b2a20', hairStyle: 'short', sleeves: 'short', legs: 'long', shoes: '#212529', skin: '#e9b896' },
  barbara: { hair: '#6b4228', hairStyle: 'long', sleeves: 'long', legs: 'long', shoes: '#7c2d12', skin: '#f0c2a0' },
  almendrita: { hair: '#8a5a32', hairStyle: 'pigtails', sleeves: 'short', legs: 'long', shoes: '#e64980', skin: '#f3cdb0' },
};

export function lookFor(def: CharacterDef): Look {
  const f = FAMILY[def.id] ?? {};
  const kid = def.heightM < 1.45;
  return {
    id: def.id, name: def.name, heightM: def.heightM, shirt: def.shirt, pants: def.pants,
    shoes: '#343a40', skin: '#eab995', hair: '#4a3020', hairStyle: 'short', sleeves: 'short', legs: 'long',
    headScale: kid ? 1.5 : 1.35, photo: true, label: true,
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
const STYLES: HairStyle[] = ['short', 'short', 'long', 'ponytail', 'bun', 'bald', 'curly', 'short', 'long'];

export function randomLook(seed: number): Look {
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const kid = r() < 0.18;
  const style = pick(STYLES);
  const hair = style === 'bald' ? '#7a7a7a' : pick(HAIRS);
  return {
    id: `peaton-${seed}`, name: '', heightM: kid ? 1.15 + r() * 0.25 : 1.58 + r() * 0.3,
    shirt: pick(SHIRTS), pants: pick(PANTS), shoes: pick(['#212529', '#f8f9fa', '#5c3d2e', '#1c7ed6', '#495057']),
    skin: pick(SKINS), hair, hairStyle: style,
    sleeves: r() < 0.6 ? 'short' : 'long', legs: r() < 0.25 ? 'shorts' : 'long',
    headScale: kid ? 1.45 : 1.25 + r() * 0.1, photo: false, label: false,
  };
}

// ---------------------------------------------------------------- frases
export interface Lines { greet: string[]; eagle: string[] }
export const LINES: Record<string, Lines> = {
  tom: {
    greet: ['¡Esa es mi hija!', '¿Hiciste la tarea?', '¡Cuidado al cruzar la calle!', '¡Qué rápida que sos!', '¿Vamos por un helado?', '¡Chocá esos cinco!'],
    eagle: ['¡Esa es mi hija… volando!', '¡Volá alto, águila!', '¡No te olvides de bajar a cenar!', '¡Saludame desde arriba!'],
  },
  barbara: {
    greet: ['¡Hola, mi amor!', '¡Abrigate que refresca!', '¿Comiste algo?', '¡Te quiero muchísimo!', '¡Qué linda que estás hoy!'],
    eagle: ['¡Bajá con cuidado!', '¡Qué alto estás!', '¡Mirá qué águila más linda!', '¡Sacame una foto desde arriba!'],
  },
  almendrita: {
    greet: ['¡Esperame!', '¿Jugamos a la mancha?', '¡Te gané corriendo!', '¡Hola, hola, hola!', '¡Mirá lo que encontré!'],
    eagle: ['¡Yo también quiero volar!', '¡Llevame a upa, águila!', '¡Wiii, qué alto!', '¡Esperame que me transformo!'],
  },
};
export const DEFAULT_LINES: Lines = {
  greet: ['¡Hola!', '¡Qué lindo día!', '¡Chau, chau!'],
  eagle: ['¡Mirá, un águila!', '¡Qué águila enorme!', '¿Eso es un pájaro?'],
};
