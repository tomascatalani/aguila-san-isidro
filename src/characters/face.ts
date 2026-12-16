// Texturas de cara: foto real (public/faces/<id>.png, generada por scripts/faces) o cara dibujada.
// Layout común (512x512, igual que el pipeline): ojos en y=215, separados 140 px; óvalo centrado (256,256) semiejes 172x246.
import * as THREE from 'three';

export const FACE = { size: 512, eyeY: 215, eyeDist: 140, cx: 256, cy: 256, a: 172, b: 246 };

export interface FaceTex { texture: THREE.Texture; skin: THREE.Color | null; photo: boolean }

const cache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  let p = cache.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    cache.set(url, p);
  }
  return p;
}

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = FACE.size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function toTexture(c: HTMLCanvasElement): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Mediana del color en mejillas y frente (solo píxeles opacos). */
function sampleSkin(ctx: CanvasRenderingContext2D): THREE.Color | null {
  const pts = [[FACE.cx - 85, 305], [FACE.cx + 85, 305], [FACE.cx, 150], [FACE.cx - 60, 255], [FACE.cx + 60, 255]];
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  for (const [x, y] of pts) {
    const d = ctx.getImageData(x - 12, y - 12, 24, 24).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 230) continue;
      rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
    }
  }
  if (rs.length < 50) return null;
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  return new THREE.Color().setRGB(med(rs) / 255, med(gs) / 255, med(bs) / 255, THREE.SRGBColorSpace);
}

export async function loadFace(id: string, skinHex: string, usePhoto: boolean, seed = 0): Promise<FaceTex> {
  if (usePhoto) {
    const img = await loadImage(`${import.meta.env.BASE_URL}faces/${id}.png`);
    if (img) {
      const [c, ctx] = canvas();
      ctx.drawImage(img, 0, 0, FACE.size, FACE.size);
      const skin = sampleSkin(ctx);
      // suavizar aún más el borde del óvalo para que se funda con el color de piel de la cabeza
      ctx.globalCompositeOperation = 'destination-in';
      const g = ctx.createRadialGradient(0, 0, 0.82, 0, 0, 1);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(FACE.cx, FACE.cy);
      ctx.scale(FACE.a, FACE.b);
      ctx.fillStyle = g;
      ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
      ctx.restore();
      return { texture: toTexture(c), skin, photo: true };
    }
  }
  return { texture: drawnFace(skinHex, seed), skin: null, photo: false };
}

const drawnCache = new Map<string, THREE.Texture>();

/** Cara dibujada simpática (ojos, cejas, mejillas, sonrisa) sobre fondo transparente. */
export function drawnFace(skinHex: string, seed = 0): THREE.Texture {
  const variant = seed % 4;
  const key = `${skinHex}-${variant}`;
  const hit = drawnCache.get(key);
  if (hit) return hit;
  const [c, ctx] = canvas();
  const ex = FACE.eyeDist / 2, ey = FACE.eyeY + 10;
  const skin = new THREE.Color(skinHex);
  const dark = skin.clone().multiplyScalar(0.55).getStyle();
  // sombra suave de la nariz
  ctx.fillStyle = dark;
  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  ctx.ellipse(FACE.cx, 300, 16, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  // mejillas
  for (const s of [-1, 1]) {
    const g = ctx.createRadialGradient(FACE.cx + s * 105, 320, 0, FACE.cx + s * 105, 320, 42);
    g.addColorStop(0, 'rgba(255,110,120,0.55)');
    g.addColorStop(1, 'rgba(255,110,120,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(FACE.cx + s * 105 - 45, 275, 90, 90);
  }
  ctx.globalAlpha = 1;
  // ojos
  const irisCols = ['#5b3a1e', '#2f6f9f', '#3d6b35', '#6b4a2b'];
  for (const s of [-1, 1]) {
    const x = FACE.cx + s * ex;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(x, ey, 38, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = irisCols[variant];
    ctx.beginPath();
    ctx.arc(x + s * 2, ey + 4, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(x + s * 2, ey + 4, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x + s * 2 - 8, ey - 5, 7, 0, Math.PI * 2);
    ctx.fill();
    // párpado/pestañas
    ctx.strokeStyle = '#2a1a12';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(x, ey, 39, 35, 0, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    // cejas
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#3a2418';
    ctx.beginPath();
    ctx.moveTo(x - 32, ey - 54 + (variant === 2 ? 4 : 0));
    ctx.quadraticCurveTo(x, ey - 72, x + 32, ey - 56);
    ctx.stroke();
  }
  // sonrisa
  ctx.fillStyle = '#8c1d2b';
  ctx.beginPath();
  ctx.moveTo(FACE.cx - 58, 352);
  ctx.quadraticCurveTo(FACE.cx, 352 + 18, FACE.cx + 58, 352);
  ctx.quadraticCurveTo(FACE.cx, 352 + 72, FACE.cx - 58, 352);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(FACE.cx - 50, 356);
  ctx.quadraticCurveTo(FACE.cx, 371, FACE.cx + 50, 356);
  ctx.lineTo(FACE.cx + 44, 366);
  ctx.quadraticCurveTo(FACE.cx, 378, FACE.cx - 44, 366);
  ctx.fill();
  ctx.fillStyle = '#e8687a';
  ctx.beginPath();
  ctx.ellipse(FACE.cx, 392, 22, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  const t = toTexture(c);
  drawnCache.set(key, t);
  return t;
}

/** Cartelito "Hola, soy X" para el pecho (cuando todavía no hay foto real). */
export function nameBadge(name: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d6336c';
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 152, 22);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HOLA, SOY', 128, 46);
  ctx.beginPath();
  ctx.roundRect(16, 60, 224, 86, 12);
  ctx.fill();
  ctx.fillStyle = '#1a1a1a';
  let size = 60;
  ctx.font = `bold ${size}px "Comic Sans MS", "Chalkboard SE", system-ui, sans-serif`;
  while (ctx.measureText(name).width > 210 && size > 20) ctx.font = `bold ${(size -= 4)}px "Comic Sans MS", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 104);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
