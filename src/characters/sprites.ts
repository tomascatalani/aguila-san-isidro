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

/** Globito de texto. Devuelve un sprite nuevo (se descarta al ocultarse). */
export function makeBubble(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = 'bold 40px "Comic Sans MS", "Chalkboard SE", "Comic Neue", system-ui, sans-serif';
  ctx.font = font;
  // cortar en hasta 2 líneas
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const wd of words) {
    const tryL = cur ? cur + ' ' + wd : wd;
    if (ctx.measureText(tryL).width > 460 && cur) { lines.push(cur); cur = wd; } else cur = tryL;
  }
  lines.push(cur);
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const pad = 26, lh = 48, tail = 26;
  c.width = Math.ceil(tw + pad * 2 + 8);
  c.height = lines.length * lh + pad * 2 - 10 + tail;
  ctx.font = font;
  const bw = c.width - 8, bh = c.height - tail - 4;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(4, 4, bw, bh, 28);
  ctx.moveTo(c.width / 2 - 18, bh + 2);
  ctx.lineTo(c.width / 2, c.height - 3);
  ctx.lineTo(c.width / 2 + 16, bh + 2);
  ctx.fill();
  ctx.stroke();
  // tapar el trazo entre globo y colita
  ctx.fillRect(c.width / 2 - 15, bh - 4, 29, 9);
  ctx.fillStyle = '#1b1b1b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, 4 + pad - 4 + lh / 2 + i * lh));
  const s = spriteFrom(c, 0.0042 * c.height);
  s.name = 'bubble';
  return s;
}

export function disposeSprite(s: THREE.Sprite) {
  s.material.map?.dispose();
  s.material.dispose();
}
