// Etiqueta con el nombre y globito de diálogo (sprites con canvas).
import * as THREE from 'three';

function spriteFrom(c: HTMLCanvasElement, heightM: number): THREE.Sprite {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false });
  const s = new THREE.Sprite(mat);
  s.scale.set((heightM * c.width) / c.height, heightM, 1);
  s.center.set(0.5, 0);
  s.renderOrder = 10;
  return s;
}

export function makeLabel(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = 'bold 44px system-ui, "Segoe UI", sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(name).width) + 48;
  c.width = w; c.height = 68;
  ctx.font = font;
  ctx.fillStyle = 'rgba(20,20,30,0.62)';
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, 64, 32);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(26, 34, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 42, 36);
  const s = spriteFrom(c, 0.26);
  s.name = 'label';
  return s;
}

/** Globito: emoji grande (para una nena que no lee) + texto corto. */
export function makeBubble(emoji: string, text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = 'bold 40px "Comic Sans MS", "Chalkboard SE", "Comic Neue", system-ui, sans-serif';
  const efont = '84px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.font = font;
  const tw = Math.min(420, ctx.measureText(text).width);
  const pad = 22, tail = 26, eW = 100;
  c.width = Math.ceil(pad * 2 + eW + 12 + tw);
  c.height = 130 + tail;
  const bw = c.width - 8, bh = c.height - tail - 4;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(4, 4, bw, bh, 34);
  ctx.moveTo(c.width / 2 - 18, bh + 2);
  ctx.lineTo(c.width / 2, c.height - 3);
  ctx.lineTo(c.width / 2 + 16, bh + 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(c.width / 2 - 15, bh - 4, 29, 9);
  ctx.textBaseline = 'middle';
  ctx.font = efont;
  ctx.textAlign = 'center';
  ctx.fillText(emoji, 4 + pad + eW / 2, 4 + bh / 2 + 4);
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1b1b1b';
  ctx.fillText(text, 4 + pad + eW + 8, 4 + bh / 2 + 2, 420);
  const s = spriteFrom(c, 0.0042 * c.height);
  s.name = 'bubble';
  return s;
}

export function disposeSprite(s: THREE.Sprite) {
  s.material.map?.dispose();
  s.material.dispose();
}

/**
 * Retrato redondo flotante (de lejos la cara 3D mide pocos píxeles): la figurita de public/faces/<id>.png
 * dentro de un aro del color de su casa. Se dibuja ya con el aro y se completa cuando carga la foto.
 */
export function makePortrait(id: string, ring: string): THREE.Sprite {
  const S = 128, R = S / 2;
  const c = document.createElement('canvas');
  c.width = S; c.height = S + 14;
  const ctx = c.getContext('2d')!;
  const draw = (img: HTMLImageElement | null) => {
    ctx.clearRect(0, 0, c.width, c.height);
    // puntita abajo (apunta a la persona)
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.moveTo(R - 14, S - 10); ctx.lineTo(R, S + 12); ctx.lineTo(R + 14, S - 10);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(R, R, R - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(R, R, R - 12, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.clip();
    if (img) {
      // la figurita trae aire alrededor: recorte al óvalo de la cara
      const k = 1.32, w = S * k;
      ctx.drawImage(img, R - w / 2, R - w * 0.47, w, w);
    }
    ctx.restore();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(R, R, R - 11, 0, Math.PI * 2);
    ctx.stroke();
  };
  draw(null);
  const s = spriteFrom(c, 1);
  s.name = 'portrait';
  const img = new Image();
  img.onload = () => { draw(img); s.material.map!.needsUpdate = true; };
  img.src = `${import.meta.env.BASE_URL}faces/${id}.png`;
  return s;
}
