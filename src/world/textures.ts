// Texturas procedurales (canvas). Nada externo: livianas y sin licencias.
import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}
let s = 99;
const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amp: number, size = 1, alpha = 1) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
    const n = (rnd() - 0.5) * amp;
    for (let yy = y; yy < Math.min(h, y + size); yy++) for (let xx = x; xx < Math.min(w, x + size); xx++) {
      const i = (yy * w + xx) * 4;
      d[i] += n * alpha; d[i + 1] += n * alpha; d[i + 2] += n * alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function tex(c: HTMLCanvasElement, srgb = true, aniso = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Fachada: el tile cubre FACADE_U m de ancho × FACADE_V m de alto (pisos de 3 m). */
export const FACADE_U = 6, FACADE_V = 6;
export function facadeTexture(kind: 'house' | 'building'): THREE.CanvasTexture {
  const W = 256, H = 256; // 6 m -> 256 px  (≈ 4.3 cm/px)
  const [c, g] = canvas(W, H);
  const px = W / FACADE_U;
  g.fillStyle = '#e8e4dc'; g.fillRect(0, 0, W, H);
  noise(g, W, H, 18, 2);
  noise(g, W, H, 10, 8);
  // y del canvas: 0 = arriba del tile. El tile va de 6 m (arriba) a 0 m (abajo).
  const floorY = (m: number) => H - m * px;
  for (let f = 0; f < 2; f++) {
    const base = f * 3;
    // moldura/losa entre pisos
    g.fillStyle = 'rgba(0,0,0,0.10)';
    g.fillRect(0, floorY(base + 3) , W, px * 0.18);
    const bays = kind === 'house' ? [1.5, 4.5] : [0.75, 2.25, 3.75, 5.25];
    const ww = kind === 'house' ? 1.4 : 1.05, wb = 0.95, wt = kind === 'house' ? 2.25 : 2.45;
    for (const cx of bays) {
      const x0 = (cx - ww / 2) * px, x1 = (cx + ww / 2) * px, y0 = floorY(base + wt), y1 = floorY(base + wb);
      // marco
      g.fillStyle = kind === 'house' ? '#f5f3ee' : '#9a9a98';
      g.fillRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
      // vidrio con reflejo de cielo
      const gr = g.createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, '#5f7a94'); gr.addColorStop(0.5, '#2c3a48'); gr.addColorStop(1, '#1d252e');
      g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      // persiana (típica en casas) medio baja, algunas
      if (kind === 'house' && rnd() < 0.6) {
        const ph = (y1 - y0) * (0.25 + rnd() * 0.6);
        g.fillStyle = rnd() < 0.5 ? '#6b4a32' : '#e9e6df';
        g.fillRect(x0, y0, x1 - x0, ph);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (let yy = y0 + 3; yy < y0 + ph; yy += 4) g.fillRect(x0, yy, x1 - x0, 1);
      } else {
        g.fillStyle = kind === 'house' ? '#f5f3ee' : '#8c8c8a';
        g.fillRect((x0 + x1) / 2 - 1.5, y0, 3, y1 - y0);
      }
      // alféizar
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(x0 - 5, y1 + 2, x1 - x0 + 10, 4);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x0 - 5, y1 + 6, x1 - x0 + 10, 3);
    }
  }
  // zócalo oscuro en planta baja (se repite cada 6 m; leve)
  g.fillStyle = 'rgba(60,50,40,0.18)'; g.fillRect(0, floorY(0.45), W, 0.45 * px);
  // suciedad vertical
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(40,35,30,${0.03 + rnd() * 0.04})`; g.fillRect(rnd() * W, rnd() * H * 0.5, 2 + rnd() * 6, H * (0.2 + rnd() * 0.6)); }
  return tex(c);
}

export function roofFlatTexture(): THREE.CanvasTexture {
  const W = 256; const [c, g] = canvas(W, W);
  g.fillStyle = '#b8b4ac'; g.fillRect(0, 0, W, W);
  noise(g, W, W, 26, 2); noise(g, W, W, 20, 16);
  g.strokeStyle = 'rgba(60,60,60,0.25)'; g.lineWidth = 2;
  for (let i = 0; i < W; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, W); g.stroke(); }
  return tex(c);
}

export function roofTileTexture(): THREE.CanvasTexture {
  const W = 256; const [c, g] = canvas(W, W);
  g.fillStyle = '#a5523a'; g.fillRect(0, 0, W, W);
  const rows = 16, cols = 12;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = (k + (r % 2) * 0.5) * (W / cols), y = r * (W / rows);
    const l = 0.85 + rnd() * 0.3;
    g.fillStyle = `rgb(${165 * l | 0},${80 * l | 0},${55 * l | 0})`;
    g.beginPath(); g.ellipse(x, y + W / rows * 0.6, W / cols * 0.48, W / rows * 0.6, 0, 0, Math.PI); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - W / cols * 0.5, y + W / rows - 2, W / cols, 2);
  }
  noise(g, W, W, 14, 2);
  return tex(c);
}

/** Asfalto. marked=true: línea central discontinua y bordes. u cruza el ancho (0..1), v a lo largo (1 = 12 m). */
export function asphaltTexture(marked: boolean): THREE.CanvasTexture {
  const W = 128, H = 512; const [c, g] = canvas(W, H);
  g.fillStyle = marked ? '#4a4b4d' : '#56575a'; g.fillRect(0, 0, W, H);
  noise(g, W, H, 22, 1); noise(g, W, H, 14, 8);
  // manchas
  for (let i = 0; i < 25; i++) { g.fillStyle = `rgba(20,20,20,${0.05 + rnd() * 0.08})`; g.beginPath(); g.ellipse(rnd() * W, rnd() * H, 4 + rnd() * 14, 6 + rnd() * 30, 0, 0, 7); g.fill(); }
  // cordón (borde) claro
  g.fillStyle = 'rgba(200,200,195,0.85)'; g.fillRect(0, 0, 3, H); g.fillRect(W - 3, 0, 3, H);
  if (marked) {
    g.fillStyle = 'rgba(235,235,225,0.9)';
    g.fillRect(8, 0, 2, H); g.fillRect(W - 10, 0, 2, H);
    g.fillStyle = 'rgba(240,200,60,0.95)';
    for (let y = 0; y < H; y += 128) g.fillRect(W / 2 - 2, y + 16, 4, 64);
  }
  return tex(c, true, 16);
}

export function sidewalkTexture(): THREE.CanvasTexture {
  const W = 128; const [c, g] = canvas(W, W);
  g.fillStyle = '#b9b3a8'; g.fillRect(0, 0, W, W);
  noise(g, W, W, 18, 1);
  g.fillStyle = 'rgba(80,75,70,0.35)';
  for (let i = 0; i < W; i += 16) { g.fillRect(i, 0, 1, W); g.fillRect(0, i, W, 1); }
  // vainillas (puntitos de baldosa)
  g.fillStyle = 'rgba(90,85,80,0.25)';
  for (let y = 4; y < W; y += 8) for (let x = 4; x < W; x += 8) g.fillRect(x, y, 2, 2);
  return tex(c, true, 16);
}

export function ballastTexture(): THREE.CanvasTexture {
  const W = 128, H = 256; const [c, g] = canvas(W, H);
  g.fillStyle = '#6e665c'; g.fillRect(0, 0, W, H);
  noise(g, W, H, 60, 2);
  // durmientes
  g.fillStyle = '#4a3c30';
  for (let y = 0; y < H; y += 16) g.fillRect(W * 0.18, y, W * 0.64, 7);
  // rieles
  g.fillStyle = '#8c8c90'; g.fillRect(W * 0.3, 0, 4, H); g.fillRect(W * 0.7 - 4, 0, 4, H);
  return tex(c, true, 16);
}

export function waterNormalTexture(): THREE.CanvasTexture {
  const W = 256; const [c, g] = canvas(W, W);
  // altura = suma de ondas periódicas -> normal
  const hgt = new Float32Array(W * W);
  const waves: number[][] = [];
  for (let i = 0; i < 18; i++) waves.push([1 + Math.floor(rnd() * 6), Math.floor(rnd() * 9) - 4, rnd() * 6.28, 0.3 + rnd()]);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (const [a, b, p, amp] of waves) v += Math.sin(((a * x + b * y) / W) * 6.283 + p) * amp / (a + Math.abs(b));
    hgt[y * W + x] = v;
  }
  const img = g.createImageData(W, W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const dx = hgt[y * W + ((x + 1) % W)] - hgt[y * W + ((x - 1 + W) % W)];
    const dy = hgt[((y + 1) % W) * W + x] - hgt[((y - 1 + W) % W) * W + x];
    const n = new THREE.Vector3(-dx * 6, -dy * 6, 1).normalize();
    const i = (y * W + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, false);
}

export function leafTexture(): THREE.CanvasTexture {
  // ruido de follaje (gris) para modular el color de copas
  const W = 128; const [c, g] = canvas(W, W);
  g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 900; i++) {
    const l = 120 + rnd() * 135 | 0;
    g.fillStyle = `rgb(${l},${l},${l})`;
    g.beginPath(); g.ellipse(rnd() * W, rnd() * W, 2 + rnd() * 3, 1 + rnd() * 2, rnd() * 3, 0, 7); g.fill();
  }
  return tex(c);
}

export function rosetteTexture(): THREE.CanvasTexture {
  const W = 256; const [c, g] = canvas(W, W);
  g.fillStyle = '#d9c2b0'; g.fillRect(0, 0, W, W);
  g.translate(W / 2, W / 2);
  g.fillStyle = '#2a3550'; g.beginPath(); g.arc(0, 0, 100, 0, 7); g.fill();
  g.strokeStyle = '#d9c2b0'; g.lineWidth = 6;
  for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 100); g.stroke(); g.beginPath(); g.arc(0, 62, 22, 0, 7); g.stroke(); }
  g.beginPath(); g.arc(0, 0, 30, 0, 7); g.stroke();
  g.setTransform(1, 0, 0, 1, 0, 0);
  return tex(c);
}

export function grassTexture(): THREE.CanvasTexture {
  const W = 128; const [c, g] = canvas(W, W);
  g.fillStyle = '#6e9a44'; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 2500; i++) {
    const l = rnd();
    g.fillStyle = l < 0.5 ? `rgba(60,100,35,${0.3 + rnd() * 0.4})` : `rgba(150,190,90,${0.2 + rnd() * 0.3})`;
    g.fillRect(rnd() * W, rnd() * W, 1, 2 + rnd() * 3);
  }
  noise(g, W, W, 12, 8);
  return tex(c, true, 16);
}

/**
 * Fachada de departamentos (blanca: el color lo pone el vértice). Tile de 6×6 m = 2 pisos × 2 módulos de 3 m:
 * ventanal con persiana, balcón con losa y baranda. La franja u∈[0, 0.05] es pared lisa en todo el alto
 * (las casas usan ahí una UV constante = revoque liso, así todo comparte un material).
 */
export const PLAIN_WALL_UV: [number, number] = [0.025, 0.25];
export function apartmentFacadeTexture(): THREE.CanvasTexture {
  const W = 256, H = 256; const px = W / 6;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#f2f0ec'; g.fillRect(0, 0, W, H);
  noise(g, W, H, 10, 2);
  const Y = (m: number) => H - m * px;
  for (let f = 0; f < 2; f++) {
    const b = f * 3;
    for (const cx of [1.5, 4.5]) {
      const ww = 1.5, x0 = (cx - ww / 2) * px, x1 = (cx + ww / 2) * px;
      // ventanal (puerta-ventana) con persiana de enrollar
      const y0 = Y(b + 2.35), y1 = Y(b + 0.05);
      g.fillStyle = '#e9e6e0'; g.fillRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 3);
      const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#6d8296'); gr.addColorStop(1, '#27313b');
      g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      const ph = (y1 - y0) * (0.15 + rnd() * 0.45);
      g.fillStyle = rnd() < 0.5 ? '#d9d4ca' : '#8a6a4e'; g.fillRect(x0, y0, x1 - x0, ph);
      g.fillStyle = 'rgba(0,0,0,0.2)'; for (let yy = y0 + 3; yy < y0 + ph; yy += 4) g.fillRect(x0, yy, x1 - x0, 1);
      // balcón: losa + baranda (no toca la franja lisa del borde)
      const bx0 = (cx - 1.2) * px, bx1 = (cx + 1.2) * px;
      g.fillStyle = 'rgba(60,60,60,0.25)'; g.fillRect(bx0, Y(b + 0.05), bx1 - bx0, 0.25 * px); // sombra de la losa
      g.fillStyle = '#d8d6d2'; g.fillRect(bx0, Y(b + 0.12), bx1 - bx0, 0.14 * px);
      g.fillStyle = '#3a3d40'; g.fillRect(bx0, Y(b + 1.05), bx1 - bx0, 3);
      for (let x = bx0; x <= bx1; x += 6) g.fillRect(x, Y(b + 1.05), 1.5, 0.93 * px);
    }
  }
  return tex(c);
}

/** Tejas claras en escala de grises (el color de cada techo va por vértice). La zona v∈[0.9,1] u∈[0,0.1] es lisa. */
export const PLAIN_ROOF_UV: [number, number] = [0.04, 0.96];
export function roofTileGreyTexture(): THREE.CanvasTexture {
  const W = 256; const [c, g] = canvas(W, W);
  g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, W, W);
  const rows = 16, cols = 12;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = (k + (r % 2) * 0.5) * (W / cols), y = r * (W / rows);
    const l = 0.86 + rnd() * 0.2;
    g.fillStyle = `rgb(${232 * l | 0},${232 * l | 0},${232 * l | 0})`;
    g.beginPath(); g.ellipse(x, y + W / rows * 0.6, W / cols * 0.48, W / rows * 0.6, 0, 0, Math.PI); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x - W / cols * 0.5, y + W / rows - 2, W / cols, 2);
  }
  noise(g, W, W, 10, 2);
  g.fillStyle = '#e0e0e0'; g.fillRect(0, 0, W * 0.1, W * 0.1); // zona lisa (techos planos y chimeneas)
  return tex(c);
}

/** Sillería de la Catedral (revoque símil piedra rosado-grisáceo). Tile = 4×4 m, hiladas de 0.5 m. */
export function cathedralStoneTexture(): THREE.CanvasTexture {
  const W = 256; const [c, g] = canvas(W, W);
  g.fillStyle = '#b89a8c'; g.fillRect(0, 0, W, W);
  const rowH = W / 8;
  for (let r = 0; r < 8; r++) {
    let x = -rnd() * 40;
    while (x < W) {
      const bw = 50 + rnd() * 50;
      const k = 0.9 + rnd() * 0.16;
      g.fillStyle = `rgb(${Math.round(206 * k)},${Math.round(170 * k)},${Math.round(152 * k)})`;
      g.fillRect(x + 1, r * rowH + 1, bw - 2, rowH - 2);
      if (x + bw > W) g.fillRect(x + 1 - W, r * rowH + 1, bw - 2, rowH - 2);
      x += bw;
    }
  }
  noise(g, W, W, 16, 1); noise(g, W, W, 10, 4);
  // manchas de humedad/hollín suaves
  for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(90,80,75,${0.03 + rnd() * 0.05})`; g.beginPath(); g.ellipse(rnd() * W, rnd() * W, 10 + rnd() * 30, 20 + rnd() * 50, 0, 0, 7); g.fill(); }
  return tex(c, true, 8);
}

/** Pizarra/cobre verdoso de los techos de la Catedral. Tile = 4×4 m. */
export function cathedralSlateTexture(): THREE.CanvasTexture {
  const W = 128; const [c, g] = canvas(W, W);
  g.fillStyle = '#465f56'; g.fillRect(0, 0, W, W);
  const rh = 8;
  for (let r = 0; r < W / rh; r++) for (let x = (r % 2) * 5 - 5; x < W; x += 10) {
    const k = 0.85 + rnd() * 0.25;
    g.fillStyle = `rgb(${Math.round(74 * k)},${Math.round(100 * k)},${Math.round(90 * k)})`;
    g.fillRect(x + 0.5, r * rh + 0.5, 9, rh - 1);
  }
  noise(g, W, W, 12, 2);
  return tex(c, true, 8);
}

/** Vitral visto desde afuera: mosaico de colores apagados con plomos. Tile = 2×2 m. */
export function stainedGlassTexture(): THREE.CanvasTexture {
  const W = 128; const [c, g] = canvas(W, W);
  g.fillStyle = '#1b1f2c'; g.fillRect(0, 0, W, W);
  const cols = ['#2d4f8f', '#8f2d34', '#c79a2e', '#2f7552', '#5d3a86', '#3a6fa8', '#a8462e'];
  const cs = 16;
  for (let y = 0; y < W; y += cs) for (let x = 0; x < W; x += cs) {
    g.fillStyle = cols[Math.floor(rnd() * cols.length)];
    g.globalAlpha = 0.55 + rnd() * 0.4;
    g.fillRect(x + 1.5, y + 1.5, cs - 3, cs - 3);
  }
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(20,20,24,0.9)'; g.lineWidth = 2;
  for (let i = 0; i <= W; i += 32) { g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i, W); g.stroke(); }
  return tex(c, true, 4);
}
