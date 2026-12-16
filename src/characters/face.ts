// Texturas de cara tipo "figurita": la foto recortada de cejas a mentón (public/faces/<id>.png, generada por
// scripts/faces) con borde limpio, o una carita dibujada si falta la foto.
// Layout común 512x512 (igual que el pipeline): ojos en y=190, x=181 y 331 (150 px entre sí).
import * as THREE from 'three';

export const FACE = { size: 512, eyeY: 190, eyeL: 181, eyeR: 331, eyeDist: 150, chinY: 440, browY: 128, halfW: 150 };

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
  return t;
}

/** Mediana del color en mejillas (solo píxeles opacos). null si la foto es B/N o de color raro. */
function sampleSkin(ctx: CanvasRenderingContext2D): THREE.Color | null {
  // toda la cara opaca; se descarta lo oscuro (barba, cejas, ojos, sombras) y los brillos:
  // la mediana de la franja 40–90 % de luminancia es el tono de piel "iluminado" de la foto
  const d = ctx.getImageData(0, 0, FACE.size, FACE.size).data;
  const px: [number, number, number, number][] = [];
  for (let i = 0; i < d.length; i += 16) {
    if (d[i + 3] < 240) continue;
    px.push([d[i], d[i + 1], d[i + 2], d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11]);
  }
  if (px.length < 200) return null;
  px.sort((p, q) => p[3] - q[3]);
  const band = px.slice(Math.floor(px.length * 0.4), Math.floor(px.length * 0.9));
  const med = (k: number) => band.map((p) => p[k]).sort((p, q) => p - q)[band.length >> 1];
  const c = new THREE.Color().setRGB(med(0) / 255, med(1) / 255, med(2) / 255, THREE.SRGBColorSpace);
  const hsl = c.getHSL({ h: 0, s: 0, l: 0 });
  if (hsl.s < 0.12 || hsl.h > 0.15) return null;
  return c;
}

/** Borde de "figurita": silueta dilatada en `color` detrás de la imagen. */
function withOutline(img: CanvasImageSource, px: number, color: string): HTMLCanvasElement {
  const [sil, sctx] = canvas();
  sctx.drawImage(img, 0, 0, FACE.size, FACE.size);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = color;
  sctx.fillRect(0, 0, FACE.size, FACE.size);
  const [out, octx] = canvas();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    octx.drawImage(sil, Math.cos(a) * px, Math.sin(a) * px);
  }
  octx.drawImage(sil, 0, 0);
  octx.drawImage(img, 0, 0, FACE.size, FACE.size);
  return out;
}

export async function loadFace(id: string, skinHex: string, usePhoto: boolean, seed = 0): Promise<FaceTex> {
  if (usePhoto) {
    const img = await loadImage(`${import.meta.env.BASE_URL}faces/${id}.png`);
    if (img) {
      const [c, ctx] = canvas();
      ctx.drawImage(img, 0, 0, FACE.size, FACE.size);
      const skin = sampleSkin(ctx);
      return { texture: toTexture(withOutline(c, 5, '#fff6e8')), skin, photo: true };
    }
  }
  return { texture: drawnFace(skinHex, seed), skin: null, photo: false };
}

const drawnCache = new Map<string, THREE.Texture>();

/** Carita dibujada simpática sobre fondo transparente (ojos, cejas, cachetes, sonrisa). Sin sombras oscuras. */
export function drawnFace(skinHex: string, seed = 0): THREE.Texture {
  const variant = seed % 4;
  const key = `${skinHex}-${variant}`;
  const hit = drawnCache.get(key);
  if (hit) return hit;
  const [c, ctx] = canvas();
  const ey = FACE.eyeY + 20;
  const browCol = new THREE.Color(skinHex).multiplyScalar(0.35).getStyle();
  for (const s of [-1, 1]) {
    const cx = 256 + s * 112, cy = 318;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 46);
    g.addColorStop(0, 'rgba(255,120,130,0.5)');
    g.addColorStop(1, 'rgba(255,120,130,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 50, cy - 50, 100, 100);
  }
  const irisCols = ['#5b3a1e', '#2f6f9f', '#3d6b35', '#6b4a2b'];
  for (const x of [FACE.eyeL, FACE.eyeR]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(x, ey, 40, 42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = irisCols[variant];
    ctx.beginPath(); ctx.arc(x, ey + 6, 28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#141414';
    ctx.beginPath(); ctx.arc(x, ey + 6, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x - 9, ey - 4, 8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 10, ey + 14, 4, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.strokeStyle = browCol;
    ctx.beginPath(); ctx.moveTo(x - 30, ey - 62); ctx.quadraticCurveTo(x, ey - 76, x + 30, ey - 62); ctx.stroke();
  }
  ctx.fillStyle = '#9b2335';
  ctx.beginPath();
  ctx.moveTo(256 - 56, 350);
  ctx.quadraticCurveTo(256, 362, 256 + 56, 350);
  ctx.quadraticCurveTo(256, 425, 256 - 56, 350);
  ctx.fill();
  ctx.fillStyle = '#ff8fa3';
  ctx.beginPath(); ctx.ellipse(256, 385, 24, 11, 0, 0, Math.PI * 2); ctx.fill();
  const t = toTexture(c);
  drawnCache.set(key, t);
  return t;
}
