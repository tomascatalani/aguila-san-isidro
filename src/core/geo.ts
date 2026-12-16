// Sistema de coordenadas del juego: metros, origen en la Catedral de San Isidro.
// +X = este, -Z = norte, +Y = arriba. (Convención de three.js: la cámara mira hacia -Z = norte.)
export const ORIGIN = { lat: -34.47165, lon: -58.51275 };

// Límites jugables: localidad de San Isidro, desde el río hasta la Panamericana, aprox.
export const BOUNDS = { south: -34.499, north: -34.455, west: -58.545, east: -58.493 };

const R = 6378137;
const DEG = Math.PI / 180;

export function latLonToLocal(lat: number, lon: number): { x: number; z: number } {
  const x = (lon - ORIGIN.lon) * DEG * R * Math.cos(ORIGIN.lat * DEG);
  const z = -(lat - ORIGIN.lat) * DEG * R;
  return { x, z };
}

export function localToLatLon(x: number, z: number): { lat: number; lon: number } {
  const lat = ORIGIN.lat + (-z / R) / DEG;
  const lon = ORIGIN.lon + (x / (R * Math.cos(ORIGIN.lat * DEG))) / DEG;
  return { lat, lon };
}
