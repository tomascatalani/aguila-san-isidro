// Efectos: confeti en canvas y soniditos sintetizados con WebAudio (sin archivos).
import { el } from './hud';

interface Bit { xmin: number; xmax: number; x: number; y: number; vx: number; vy: number; r: number; vr: number; c: string; w: number; h: number; life: number }
const COLORS = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2', '#ff922b', '#ffffff'];

export class Confetti {
  root = el('canvas', 'ag-confetti');
  private g = this.root.getContext('2d')!;
  private bits: Bit[] = [];
  /** Confeti que cae desde arriba por los costados (nunca por el tercio central: ahí está lo que se logró). */
  burst(n = 160) {
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0;
      const x = left ? Math.random() * w * 0.3 : w - Math.random() * w * 0.3;
      this.bits.push({
        x, y: -20 - Math.random() * h * 0.5,
        vx: (left ? -1 : 1) * Math.random() * 40, vy: 60 + Math.random() * 140,
        r: Math.random() * 6, vr: (Math.random() - 0.5) * 10, c: COLORS[i % COLORS.length],
        w: 7 + Math.random() * 7, h: 4 + Math.random() * 5, life: 3.2 + Math.random() * 1.2,
        xmin: left ? 0 : w * 0.67, xmax: left ? w * 0.33 : w,
      });
    }
  }
  update(dt: number) {
    if (!this.bits.length) { if (this.root.width) { this.root.width = 0; } return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(window.innerWidth * dpr), H = Math.round(window.innerHeight * dpr);
    if (this.root.width !== W || this.root.height !== H) { this.root.width = W; this.root.height = H; }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.scale(dpr, dpr);
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    for (const b of this.bits) {
      // caída suave con bamboleo; se queda en su costado
      b.vy += 260 * dt; b.vy *= 1 - 1.1 * dt;
      b.x += (b.vx + Math.sin(b.r * 2) * 30) * dt; b.y += b.vy * dt; b.r += b.vr * dt;
      b.x = Math.max(b.xmin, Math.min(b.xmax, b.x));
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.scale(1, Math.cos(b.r * 1.7));
      g.globalAlpha = Math.min(1, b.life);
      g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
  }
}

let ac: AudioContext | null = null;
export function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ac ??= new AC();
    if (ac.state === 'suspended') void ac.resume();
    // un buffer vacío "despierta" el audio en iOS
    const b = ac.createBufferSource(); b.buffer = ac.createBuffer(1, 1, 22050); b.connect(ac.destination); b.start(0);
  } catch { /* sin audio */ }
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.15, slideTo?: number) {
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator(), gn = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gn.gain.setValueAtTime(0.0001, t);
  gn.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(gn).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  tap: () => tone(660, 0, 0.08, 'triangle', 0.08),
  toEagle: () => { tone(300, 0, 0.45, 'triangle', 0.12, 900); tone(1200, 0.25, 0.3, 'sine', 0.06, 1800); },
  toGirl: () => tone(900, 0, 0.4, 'triangle', 0.12, 300),
  /** campanita de estrella: sube con la racha (escala pentatónica) */
  chime: (step: number) => {
    const P = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const f = 784 * Math.pow(2, P[Math.min(step, P.length - 1)] / 12);
    tone(f, 0, 0.35, 'sine', 0.13); tone(f * 2, 0.05, 0.25, 'triangle', 0.04); tone(f * 1.5, 0.1, 0.3, 'sine', 0.05);
  },
  bigStar: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.08, 0.5, 'triangle', 0.1)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, 'triangle', 0.12)),
};
