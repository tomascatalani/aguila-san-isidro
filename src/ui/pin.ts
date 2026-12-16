// Pin sobre la casa buscada: anclado a la posición 3D del landmark (proyectada con la cámara),
// para que una nena que no lee vea "¡ahí es!". Grande de lejos, más chico al acercarse.
import { Vector3 } from 'three';
import type { GameContext } from '../core/types';
import { el } from './hud';
import { faceEl } from './faces';
import { houseSvg } from './missions';

export class TargetPin {
  root = el('div', 'ag-pin');
  private key = '';
  private v = new Vector3();
  private shown = false;

  update(ctx: GameContext, m: { icon: string; face?: string; color?: string; target(): { x: number; z: number } | null } | null) {
    const t = m && m.icon === '🏠' ? m.target() : null;
    if (!t || !ctx.camera) return this.show(false);
    const key = `${m!.face}|${m!.color}`;
    if (key !== this.key) {
      this.key = key;
      this.root.innerHTML = '';
      const drop = el('div', 'ag-pin-drop');
      if (m!.color) drop.style.background = m!.color;
      if (m!.face) drop.append(faceEl(m!.face, '🏠', 'ag-face ag-pin-face'));
      drop.append(el('span', 'ag-pin-house', houseSvg(m!.color ?? '#ff922b')));
      this.root.append(drop);
    }
    let ground = 0;
    try { ground = ctx.world.groundHeight(t.x, t.z); } catch { /* */ }
    const cam = ctx.camera;
    const d = Math.hypot(t.x - cam.position.x, t.z - cam.position.z);
    if (d < 30) return this.show(false); // ya llegó: que se vea la casa
    this.v.set(t.x, ground + 14, t.z).project(cam);
    const W = window.innerWidth, H = window.innerHeight;
    const x = ((this.v.x + 1) / 2) * W, y = ((1 - this.v.y) / 2) * H;
    if (this.v.z > 1 || this.v.z < -1 || x < -20 || x > W + 20 || y < 0 || y > H + 40) return this.show(false);
    const s = Math.max(48, Math.min(104, 44 + d * 0.06));
    this.root.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    this.root.style.setProperty('--s', `${s.toFixed(0)}px`);
    this.show(true);
  }

  private show(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    this.root.classList.toggle('ag-show', on);
  }
}
