// Misiones simples: lista corta con check, confeti y cartel al cumplir.
import type { GameContext, Landmark } from '../core/types';
import { CHARACTERS } from '../core/config';
import { el, type Target } from './hud';

/**
 * Fuente OPCIONAL de posiciones de NPCs (propuesta, no está en core todavía).
 * Si main/characters expone `ctx.npcPositions()`, aparecen misiones "Encontrá a …".
 */
export interface NpcPos { id: string; name?: string; x: number; z: number }
type CtxWithNpcs = GameContext & { npcPositions?: () => NpcPos[] };

/** Cómo llamar a cada NPC en la misión (p.ej. { tom: 'papá' }). Si falta, se usa su nombre. */
export const FAMILY_LABEL: Record<string, string> = {};

interface Mission {
  text: string;
  icon: string;
  done: boolean;
  li: HTMLLIElement;
  dist: HTMLSpanElement;
  /** objetivo para brújula/minimapa */
  target(): { x: number; z: number } | null;
  check(c: GameContext, doneCount: number): boolean;
}

const near = (c: GameContext, x: number, z: number, r: number) => Math.hypot(c.player.position.x - x, c.player.position.z - z) < r;

const LANDMARK_MISSIONS: { re: RegExp; text: (l: Landmark) => string; icon: string; fly?: boolean; r: number }[] = [
  { re: /hip[oó]dromo/i, text: () => 'Volá hasta el Hipódromo', icon: '🐎', fly: true, r: 250 },
  { re: /\br[ií]o\b|costa|puerto|n[aá]utico|ribera/i, text: () => 'Volá hasta el río', icon: '🌊', fly: true, r: 250 },
  { re: /quinta|villa ocampo|plaza|parque|tren|estaci[oó]n/i, text: (l) => `Corré hasta ${l.name}`, icon: '🌳', r: 50 },
];

export class Missions {
  root = el('div', 'ag-missions ag-closed');
  private toggle = el('button', 'ag-missions-toggle');
  private list = el('ul');
  private items: Mission[] = [];
  private acc = 0;
  onComplete: (text: string, all: boolean) => void = () => {};

  constructor() {
    this.root.append(this.toggle, this.list);
    this.toggle.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    this.toggle.addEventListener('click', () => { this.root.classList.toggle('ag-closed'); this.refresh(); });
    this.toggle.setAttribute('aria-label', 'Mostrar u ocultar misiones');
  }

  setup(ctx: GameContext) {
    const c = ctx as CtxWithNpcs;
    const lms = ctx.world.landmarks ?? [];
    const add = (icon: string, text: string, check: Mission['check'], target: Mission['target'] = () => null) => {
      const li = el('li');
      const dist = el('span', 'ag-dist');
      li.append(el('span', 'ag-check'), Object.assign(el('span'), { textContent: `${icon} ${text}` }), dist);
      this.items.push({ text, icon, done: false, li, dist, check, target });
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
    add('☁️', 'Volá bien alto (100 m)', (g) => {
      if (g.player.mode !== 'fly') return false;
      const p = g.player.position;
      let ground = 0;
      try { ground = g.world.groundHeight(p.x, p.z); } catch { /* */ }
      return p.y - ground > 100;
    });
    if (typeof c.npcPositions === 'function') {
      for (const ch of CHARACTERS.filter((d) => d.role === 'npc').slice(0, 2)) {
        const find = () => c.npcPositions!().find((n) => n.id === ch.id) ?? null;
        const who = FAMILY_LABEL[ch.id] ?? ch.name;
        add('🔎', `Encontrá a ${who}`, (g) => { const n = find(); return !!n && near(g, n.x, n.z, 6) && g.player.mode === 'walk'; }, find);
      }
    }
    const cat = lms.find((l) => /catedral/i.test(l.name));
    if (cat) add('⛪', 'Volvé a la Catedral', (g, done) => done >= 2 && near(g, cat.x, cat.z, 60), () => cat);
    this.refresh();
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
    if (this.acc < 0.25) return;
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
    if (changed) this.refresh();
    // distancia al objetivo actual
    const cur = this.items.find((m) => !m.done && m.target());
    for (const m of this.items) {
      if (m !== cur) { if (m.dist.textContent) m.dist.textContent = ''; continue; }
      const t = m.target()!;
      const d = Math.hypot(t.x - ctx.player.position.x, t.z - ctx.player.position.z);
      const s = d >= 1000 ? `${(d / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(d / 10) * 10} m`;
      if (m.dist.textContent !== s) m.dist.textContent = s;
    }
  }

  private refresh() {
    const done = this.items.filter((m) => m.done).length;
    const open = !this.root.classList.contains('ag-closed');
    this.toggle.textContent = `⭐ Misiones ${done}/${this.items.length} ${open ? '▴' : '▾'}`;
    this.root.classList.toggle('ag-alldone', done === this.items.length);
    const cur = this.items.find((m) => !m.done);
    for (const m of this.items) {
      m.li.classList.toggle('ag-done', m.done);
      m.li.classList.toggle('ag-current', m === cur);
      (m.li.firstChild as HTMLElement).textContent = m.done ? '✓' : '';
    }
  }
}
