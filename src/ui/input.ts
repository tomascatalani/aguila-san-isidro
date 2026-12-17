// Lectura de dispositivos (teclado, mouse, táctil) -> InputState.
import type { InputState } from '../core/types';

/** Radianes por píxel de mouse (con pointer lock o arrastrando). */
const MOUSE_SENS = 0.0026;
/** Radianes por píxel de dedo. Media pantalla de iPad ≈ media vuelta. */
const TOUCH_SENS = 0.0062;
const JOY_RADIUS = 60;

type Btn = 'jump' | 'sprint';

export class Controls {
  private on = false;
  /** false = menú o cartel de "girá el teléfono": no se lee nada y se sueltan los toques. */
  get enabled() { return this.on; }
  set enabled(v: boolean) {
    if (v === this.on) return;
    this.on = v;
    if (!v) { this.releaseAll(); if (document.pointerLockElement === this.layer) document.exitPointerLock(); }
  }
  touchMode: boolean;
  onTouchModeChange: (touch: boolean) => void = () => {};
  onTransform: () => void = () => {};
  onFirstLook: () => void = () => {};

  private keys = new Set<string>();
  private lookDx = 0;
  private lookDy = 0;
  private transformReq = false;
  private btn: Record<Btn, boolean> = { jump: false, sprint: false };
  private joyId = -1;
  private joyBase = { x: 0, y: 0 };
  private joyVec = { x: 0, y: 0 };
  private looks = new Map<number, { x: number; y: number }>();
  private mouseDrag: { id: number; x: number; y: number } | null = null;
  private looked = false;
  private lockSkip = 0;
  private holdResets: (() => void)[] = [];

  constructor(private layer: HTMLElement, private joy: HTMLElement, private knob: HTMLElement) {
    this.touchMode = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 && !matchMedia('(pointer: fine)').matches;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });

    layer.addEventListener('pointerdown', this.onDown);
    layer.addEventListener('pointermove', this.onMove);
    layer.addEventListener('pointerup', this.onUp);
    layer.addEventListener('pointercancel', this.onUp);
    layer.addEventListener('lostpointercapture', this.onUp);
    layer.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.layer || !this.enabled) return;
      // Chrome a veces manda saltos enormes justo al entrar/salir del lock: se descartan.
      if (this.lockSkip > 0) { this.lockSkip--; return; }
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.addLook(e.movementX * MOUSE_SENS, e.movementY * MOUSE_SENS);
    });
    document.addEventListener('pointerlockchange', () => {
      this.lockSkip = 2;
      this.layer.closest('.ag-ui')?.classList.toggle('ag-locked', document.pointerLockElement === this.layer);
    });
    // Evitar zoom por pellizco / doble toque y el rebote en iOS.
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.target as Element)?.closest?.('.ag-layer,.ag-btn')) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
    // Al girar la pantalla los toques en curso no son confiables: se sueltan todos.
    window.addEventListener('orientationchange', () => this.releaseAll());
  }

  /** Botón mantenido (saltar / correr). */
  bindHold(el: HTMLElement, which: Btn) {
    const ids = new Set<number>();
    const sync = () => { this.btn[which] = ids.size > 0; el.classList.toggle('ag-pressed', ids.size > 0); };
    this.holdResets.push(() => { ids.clear(); sync(); });
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      this.noteTouch(e);
      ids.add(e.pointerId);
      try { el.setPointerCapture(e.pointerId); } catch { /* */ }
      sync();
    });
    const up = (e: PointerEvent) => { ids.delete(e.pointerId); sync(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Botón de un toque (transformar). */
  bindTap(el: HTMLElement, fn: () => void) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      this.noteTouch(e);
      el.classList.add('ag-pressed');
      fn();
    });
    const up = () => el.classList.remove('ag-pressed');
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  requestTransform() { if (this.enabled) { this.transformReq = true; this.onTransform(); } }

  requestPointerLock() {
    if (this.touchMode || document.pointerLockElement === this.layer) return;
    try {
      const r = this.layer.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => {});
    } catch { /* sin pointer lock: queda arrastrar */ }
  }

  releaseAll() {
    this.keys.clear();
    this.btn.jump = this.btn.sprint = false;
    for (const f of this.holdResets) f();
    this.joyId = -1; this.joyVec = { x: 0, y: 0 }; this.showJoy(false);
    this.looks.clear(); this.mouseDrag = null;
  }

  /** Escribe el estado en ctx.input. Corre una vez por frame, antes del player. */
  write(input: InputState) {
    if (!this.enabled) {
      input.move.x = input.move.y = 0; input.jump = input.sprint = false;
      this.lookDx = this.lookDy = 0; this.transformReq = false;
      return;
    }
    const k = this.keys;
    // A/D = paso al costado. Las flechas ←/→ giran la vista: las lee el player directamente (no son movimiento)
    let kx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    let ky = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (kx && ky) { kx *= Math.SQRT1_2; ky *= Math.SQRT1_2; }
    let mx = kx + this.joyVec.x, my = ky + this.joyVec.y;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    input.move.x = mx; input.move.y = my;
    input.look.dx += this.lookDx; input.look.dy += this.lookDy;
    this.lookDx = this.lookDy = 0;
    input.jump = k.has('Space') || this.btn.jump;
    input.sprint = k.has('ShiftLeft') || k.has('ShiftRight') || this.btn.sprint;
    if (this.transformReq) { input.transform = true; this.transformReq = false; }
  }

  // ---------------------------------------------------------------------------
  private onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const game = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyF'];
    if (!game.includes(e.code)) return;
    if (!this.enabled) return;
    e.preventDefault();
    if (this.touchMode) { this.touchMode = false; this.onTouchModeChange(false); }
    if ((e.code === 'KeyE' || e.code === 'KeyF') && !e.repeat) this.requestTransform();
    this.keys.add(e.code);
  };

  private noteTouch(e: PointerEvent) {
    const touch = e.pointerType !== 'mouse';
    if (touch !== this.touchMode) { this.touchMode = touch; this.onTouchModeChange(touch); }
  }

  private addLook(dx: number, dy: number) {
    this.lookDx += dx; this.lookDy += dy;
    if (!this.looked && Math.hypot(dx, dy) > 0.05) { this.looked = true; this.onFirstLook(); }
  }

  private onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    e.preventDefault();
    this.noteTouch(e);
    try { this.layer.setPointerCapture(e.pointerId); } catch { /* */ }
    if (e.pointerType === 'mouse') {
      this.mouseDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.requestPointerLock();
      return;
    }
    const w = this.layer.clientWidth;
    if (e.clientX < w * 0.45 && this.joyId < 0) {
      this.joyId = e.pointerId;
      this.joyBase = { x: e.clientX, y: e.clientY };
      this.joyVec = { x: 0, y: 0 };
      this.joy.style.left = `${e.clientX}px`; this.joy.style.top = `${e.clientY}px`;
      this.knob.style.transform = '';
      this.showJoy(true);
    } else {
      this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      const d = this.mouseDrag;
      if (d && d.id === e.pointerId && document.pointerLockElement !== this.layer) {
        this.addLook((e.clientX - d.x) * MOUSE_SENS, (e.clientY - d.y) * MOUSE_SENS);
        d.x = e.clientX; d.y = e.clientY;
      }
      return;
    }
    if (e.pointerId === this.joyId) {
      let dx = e.clientX - this.joyBase.x, dy = e.clientY - this.joyBase.y;
      const l = Math.hypot(dx, dy);
      if (l > JOY_RADIUS) { dx *= JOY_RADIUS / l; dy *= JOY_RADIUS / l; }
      this.knob.style.transform = `translate(${dx}px,${dy}px)`;
      // zona muerta pequeña
      const n = Math.min(l, JOY_RADIUS) / JOY_RADIUS;
      const f = n < 0.12 ? 0 : (n - 0.12) / 0.88 / (n || 1);
      this.joyVec = { x: (dx / JOY_RADIUS) * f, y: (-dy / JOY_RADIUS) * f };
      return;
    }
    const p = this.looks.get(e.pointerId);
    if (p) {
      this.addLook((e.clientX - p.x) * TOUCH_SENS, (e.clientY - p.y) * TOUCH_SENS);
      p.x = e.clientX; p.y = e.clientY;
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerId === this.joyId) { this.joyId = -1; this.joyVec = { x: 0, y: 0 }; this.showJoy(false); }
    this.looks.delete(e.pointerId);
    if (this.mouseDrag?.id === e.pointerId) this.mouseDrag = null;
  };

  private showJoy(on: boolean) {
    this.joy.classList.toggle('ag-show', on);
    this.joy.classList.toggle('ag-ghost', !on);
    if (!on) { this.knob.style.transform = ''; this.joy.style.left = this.joy.style.top = ''; }
  }

  // El joystick "fantasma" (en reposo) se ubica por CSS, respetando la zona segura.
}
