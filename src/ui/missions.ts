// Misiones simples. Pensadas para una nena que apenas lee: ícono grande, flecha hacia
// el objetivo y una barrita que se llena al acercarse. Confeti y cartel al cumplir.
import type { GameContext, Landmark } from '../core/types';
import { CHARACTERS } from '../core/config';
import { HEADING_SIGN, bearing, el, type Target } from './hud';

/** Cómo llamar a cada NPC en la misión (p.ej. { tom: 'papá' }). Si falta, se usa su nombre. */
export const FAMILY_LABEL: Record<string, string> = {};

interface Mission {
  text: string;
  icon: string;
  done: boolean;
  li: HTMLLIElement;
  /** objetivo para brújula/minimapa/flecha */
  target(): { x: number; z: number } | null;
  check(c: GameContext, doneCount: number): boolean;
  /** progreso 0..1 cuando no hay lugar (p.ej. altura) */
  progress?(c: GameContext): number;
}

const near = (c: GameContext, x: number, z: number, r: number) => Math.hypot(c.player.position.x - x, c.player.position.z - z) < r;
const heightAboveGround = (g: GameContext) => {
  const p = g.player.position;
  let ground = 0;
  try { ground = g.world.groundHeight(p.x, p.z); } catch { /* */ }
  return p.y - ground;
};

const LANDMARK_MISSIONS: { re: RegExp; text: (l: Landmark) => string; icon: string; fly?: boolean; r: number }[] = [
  { re: /hip[oó]dromo/i, text: () => 'Volá hasta el Hipódromo', icon: '🐎', fly: true, r: 250 },
  { re: /\br[ií]o\b|costa|puerto|n[aá]utico|ribera/i, text: () => 'Volá hasta el río', icon: '🌊', fly: true, r: 250 },
  { re: /quinta|villa ocampo|plaza|parque|tren|estaci[oó]n/i, text: (l) => `Corré hasta ${l.name}`, icon: '🌳', r: 50 },
];

const ARROW_SVG = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 L35 33 L20 25 L5 33 Z" fill="#ff6b00" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>';

export class Missions {
  root = el('div', 'ag-missions');
  /** Lista completa: panel centrado con fondo; se cierra tocando afuera o con ✖. */
  sheet = el('div', 'ag-msheet');
  private toggle = el('button', 'ag-missions-toggle');
  private card = el('button', 'ag-mcard');
  private cardIcon = el('span', 'ag-mcard-icon');
  private cardText = el('span', 'ag-mcard-text');
  private arrow = el('span', 'ag-mcard-arrow', ARROW_SVG);
  private bar = el('span', 'ag-mcard-bar', '<i></i>');
  private list = el('ul');
  private items: Mission[] = [];
  private cur: Mission | null = null;
  private startD = 1;
  private acc = 1;
  private lastArrow = NaN;
  private lastBar = NaN;
  onComplete: (text: string, all: boolean) => void = () => {};

  constructor() {
    this.card.append(this.cardIcon, this.cardText, this.arrow, this.bar);
    this.card.setAttribute('type', 'button');
    this.toggle.setAttribute('type', 'button');
    this.toggle.setAttribute('aria-label', 'Ver misiones');
    this.root.append(this.toggle, this.card);
    const panel = el('div', 'ag-msheet-panel');
    const close = el('button', 'ag-msheet-close', '✖');
    close.setAttribute('aria-label', 'Cerrar');
    close.setAttribute('type', 'button');
    panel.append(el('h2', '', '⭐ Misiones'), close, this.list);
    this.sheet.append(panel);
    const stop = (e: Event) => e.stopPropagation();
    for (const b of [this.toggle, this.card]) {
      b.addEventListener('pointerdown', stop);
      b.addEventListener('click', () => this.open(true));
    }
    panel.addEventListener('pointerdown', stop);
    close.addEventListener('click', () => this.open(false));
    // tocar el fondo (afuera del panel) cierra
    this.sheet.addEventListener('pointerdown', (e) => { if (e.target === this.sheet) { e.preventDefault(); this.open(false); } });
  }

  get isOpen() { return this.sheet.classList.contains('ag-show'); }
  open(on: boolean) { this.sheet.classList.toggle('ag-show', on); }

  setup(ctx: GameContext) {
    const lms = ctx.world.landmarks ?? [];
    const add = (icon: string, text: string, check: Mission['check'], target: Mission['target'] = () => null, progress?: Mission['progress']) => {
      const li = el('li');
      li.append(el('span', 'ag-check'), el('span', 'ag-micon', icon), Object.assign(el('span'), { textContent: text }));
      this.items.push({ text, icon, done: false, li, check, target, progress });
      this.list.append(li);
    };

    add('🦅', '¡Convertite en águila!', (g) => g.player.mode === 'fly');
    const used = new Set<Landmark>();
    for (const m of LANDMARK_MISSIONS) {
      const l = lms.find((l) => !used.has(l) && (m.re.test(l.name) || m.re.test(l.id)));
      if (!l) continue;
      used.add(l);
      add(m.icon, m.text(l), (g) => near(g, l.x, l.z, m.r) && (!m.fly || g.player.mode === 'fly'), () => l);
    }
    add('☁️', 'Volá bien alto', (g) => g.player.mode === 'fly' && heightAboveGround(g) > 100, () => null,
      (g) => (g.player.mode === 'walk' ? 0 : Math.max(0, Math.min(1, heightAboveGround(g) / 100))));
    if (typeof ctx.npcPositions === 'function') {
      for (const ch of CHARACTERS.filter((d) => d.role === 'npc').slice(0, 2)) {
        const find = () => ctx.npcPositions!().find((n) => n.id === ch.id) ?? null;
        const who = FAMILY_LABEL[ch.id] ?? ch.name;
        add('🔎', `Encontrá a ${who}`, (g) => { const n = find(); return !!n && near(g, n.x, n.z, 6) && g.player.mode === 'walk'; }, find);
      }
    }
    const cat = lms.find((l) => /catedral/i.test(l.name));
    if (cat) add('⛪', 'Volvé a la Catedral', (g, done) => done >= 2 && near(g, cat.x, cat.z, 60), () => cat);
    this.refresh(ctx);
  }

  /** Objetivo actual (primera misión sin cumplir que tenga lugar). */
  currentTarget(): Target | null {
    for (const m of this.items) {
      if (m.done) continue;
      const t = m.target();
      if (t) return { x: t.x, z: t.z, icon: m.icon === '🔎' ? '⭐' : m.icon };
    }
    return null;
  }

  update(dt: number, ctx: GameContext) {
    this.acc += dt;
    if (this.acc >= 0.25) {
      this.acc = 0;
      let changed = false;
      let doneCount = this.items.filter((m) => m.done).length;
      for (const m of this.items) {
        if (m.done) continue;
        if (m.check(ctx, doneCount)) {
          m.done = true; doneCount++; changed = true;
          this.onComplete(`${m.icon} ${m.text}`, doneCount === this.items.length);
        }
      }
      if (changed) this.refresh(ctx);
    }
    this.updateCard(ctx);
  }

  /** Flecha (cada frame, barata) y barrita de "qué cerca estoy". */
  private updateCard(ctx: GameContext) {
    const m = this.cur;
    if (!m) return;
    const t = m.target();
    let fill = -1;
    if (t) {
      const p = ctx.player.position;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d > this.startD) this.startD = d;
      fill = 1 - d / this.startD;
      const rel = bearing(t.x - p.x, t.z - p.z) - ctx.player.heading * HEADING_SIGN;
      const deg = Math.round((Math.atan2(Math.sin(rel), Math.cos(rel)) * 180) / Math.PI);
      if (deg !== this.lastArrow) { this.arrow.style.transform = `rotate(${deg}deg)`; this.lastArrow = deg; }
    } else if (m.progress) fill = m.progress(ctx);
    const f = fill < 0 ? -1 : Math.round(Math.max(0.04, Math.min(1, fill)) * 50) / 50;
    if (f !== this.lastBar) {
      this.lastBar = f;
      this.bar.style.display = f < 0 ? 'none' : '';
      if (f >= 0) (this.bar.firstElementChild as HTMLElement).style.width = `${f * 100}%`;
    }
  }

  private refresh(ctx: GameContext) {
    const done = this.items.filter((m) => m.done).length;
    this.toggle.textContent = `⭐ ${done}/${this.items.length}`;
    const cur = this.items.find((m) => !m.done) ?? null;
    if (cur !== this.cur) {
      this.cur = cur;
      this.lastArrow = NaN; this.lastBar = NaN;
      const t = cur?.target();
      this.startD = t ? Math.max(60, Math.hypot(t.x - ctx.player.position.x, t.z - ctx.player.position.z)) : 1;
      this.cardIcon.textContent = cur?.icon ?? '🏆';
      this.cardText.textContent = cur?.text ?? '¡Todas listas!';
      this.arrow.style.display = t ? '' : 'none';
      this.card.setAttribute('aria-label', cur ? `Misión: ${cur.text}` : 'Todas las misiones listas');
      this.card.classList.remove('ag-new'); void this.card.offsetWidth; this.card.classList.add('ag-new');
    }
    for (const m of this.items) {
      m.li.classList.toggle('ag-done', m.done);
      m.li.classList.toggle('ag-current', m === cur);
      (m.li.firstChild as HTMLElement).textContent = m.done ? '✓' : '';
    }
  }
}
