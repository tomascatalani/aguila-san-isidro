// Misiones para Almendrita (4 años, no lee): UNA misión por vez, con ícono o CARA enorme,
// flecha con cola hacia el objetivo, barrita de cercanía y voz. El texto es secundario (para el adulto).
import type { GameContext, Landmark } from '../core/types';
import { CHARACTERS } from '../core/config';
import { HEADING_SIGN, bearing, el, type Target } from './hud';
import { faceEl } from './faces';
import { longPress } from './longpress';

interface Mission {
  /** texto chico, para el adulto */
  text: string;
  /** emoji grande */
  icon: string;
  /** id de personaje cuya cara se muestra (encontrar persona / su casa) */
  face?: string;
  /** color de la casita (el mundo pinta cada casa de la familia de un color) */
  color?: string;
  /** frase que se dice al empezar la misión */
  say: string;
  /** qué se logró (voz y cartel del festejo) */
  doneSay: string;
  /** al cumplirse (p.ej. encuadrar al personaje encontrado) */
  onDone?(c: GameContext): void;
  done: boolean;
  li: HTMLLIElement;
  target(): { x: number; z: number } | null;
  check(c: GameContext, doneCount: number): boolean;
  /** progreso 0..1 cuando no hay lugar (p.ej. altura) */
  progress?(c: GameContext): number;
}

const NAME = 'Almendrita';
const near = (c: GameContext, x: number, z: number, r: number) => Math.hypot(c.player.position.x - x, c.player.position.z - z) < r;
const heightAboveGround = (g: GameContext) => {
  const p = g.player.position;
  let ground = 0;
  try { ground = g.world.groundHeight(p.x, p.z); } catch { /* */ }
  return p.y - ground;
};
const PRAISE = ['¡Muy bien, Almen!', '¡Genial, Almendrita!', '¡Bravo, Almen!', '¡Qué bien, Almendrita!'];

// Flecha con cola (cuerpo + punta), con borde blanco para que se vea sobre cualquier fondo.
// Flecha curva de "date vuelta" (objetivo atrás). Se espeja para el lado izquierdo.
const UTURN_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 44 L12 22 A12 12 0 0 1 36 22 L36 26 L44 26 L31 41 L18 26 L26 26 L26 22 A2 2 0 0 0 22 22 L22 44 Z" fill="#ff6b00" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>';
export const houseSvg = (c: string) => `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3 L30 15 L26 15 L26 29 L6 29 L6 15 L2 15 Z" fill="${c.replace(/[^#\w(),.% ]/g, '')}" stroke="#1b2a4a" stroke-width="2.2" stroke-linejoin="round"/><rect x="13" y="19" width="6" height="10" fill="#fff" stroke="#1b2a4a" stroke-width="1.6"/></svg>`;
const ARROW_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3 L42 23 L31 23 L31 45 L17 45 L17 23 L6 23 Z" fill="#ff6b00" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>';

export class Missions {
  root = el('div', 'ag-missions');
  /** Lista completa (para el adulto): hoja centrada; ⭐ abre y cierra. */
  sheet = el('div', 'ag-msheet');
  /** botón 🔊/🔇 (lo configura index) */
  soundBtn = el('button', 'ag-sound');
  private toggle = el('button', 'ag-missions-toggle');
  private card = el('button', 'ag-mcard');
  private cardVisual = el('span', 'ag-mcard-visual');
  private cardText = el('span', 'ag-mcard-text');
  private arrow = el('span', 'ag-mcard-arrow', ARROW_SVG);
  private bar = el('span', 'ag-mcard-bar', '<i></i>');
  private list = el('ul');
  private items: Mission[] = [];
  private cur: Mission | null = null;
  private startD = 1;
  private acc = 1;
  private lastArrow = NaN;
  private arrowKind = 'S';
  private lastBar = NaN;
  private praise = 0;
  private announced = false;
  /** festejo grande: misión visible cumplida */
  onComplete: (text: string, all: boolean, m: { icon: string; face?: string; color?: string }) => void = () => {};
  /** volando cerca de la persona buscada: hay que bajar (una vez por misión) */
  onLandHint: (who: string) => void = () => {};
  private landHinted = new Set<string>();
  /** festejo chico: encontró a alguien sin que fuera la misión visible */
  onFound: (text: string, face: string) => void = () => {};
  /** personajes ya encontrados (para no festejar dos veces el hallazgo casual) */
  private found = new Set<string>();
  private findFns: { id: string; who: string; find: () => { x: number; z: number } | null }[] = [];
  /** se alejó al menos 300 m de la Catedral (para "Volvé a la Catedral") */
  private farFromCat = false;
  private cat: Landmark | undefined;
  /** frases para la voz */
  onSay: (text: string, important: boolean, force?: boolean) => void = () => {};

  constructor() {
    const row = el('div', 'ag-mrow');
    row.append(this.soundBtn, this.toggle);
    this.card.append(this.cardVisual, this.arrow, this.bar, this.cardText);
    for (const b of [this.card, this.toggle, this.soundBtn]) b.setAttribute('type', 'button');
    this.toggle.setAttribute('aria-label', 'Lista de misiones (para grandes: mantener apretado)');
    this.root.append(row, this.card);
    const panel = el('div', 'ag-msheet-panel');
    const close = el('button', 'ag-msheet-close', '✖');
    close.setAttribute('aria-label', 'Cerrar');
    close.setAttribute('type', 'button');
    panel.append(el('h2', '', '⭐ Misiones'), close, this.list);
    this.sheet.append(panel);
    const stop = (e: Event) => e.stopPropagation();
    for (const b of [this.toggle, this.card, this.soundBtn, panel]) b.addEventListener('pointerdown', stop);
    // ⭐ (para el adulto): toque largo abre la lista; con la lista abierta el fondo la tapa y cualquier toque afuera la cierra
    longPress(this.toggle, () => this.open(!this.isOpen));
    // tocar la tarjeta repite la misión en voz alta
    this.card.addEventListener('click', () => { if (this.cur) this.onSay(this.cur.say, true, true); });
    close.addEventListener('click', () => { if (this.armed) this.open(false); });
    // el fondo cierra con click (bajar y subir sobre el fondo), no en pointerdown: así nada se reabre
    this.sheet.addEventListener('pointerdown', (e) => { if (e.target === this.sheet) e.preventDefault(); });
    // (se ignora el click "fantasma" que llega al soltar el toque largo que la abrió)
    // sólo cierra (fondo o ✕) con un toque nuevo: no con el "click" que deja el toque largo de ⭐ al soltar
    this.sheet.addEventListener('pointerdown', () => { this.armed = true; }, true);
    this.sheet.addEventListener('click', (e) => { if (e.target === this.sheet && this.armed) this.open(false); });
  }

  get isOpen() { return this.sheet.classList.contains('ag-show'); }
  private armed = false;
  open(on: boolean) {
    if (on && !this.isOpen) this.armed = false;
    this.sheet.classList.toggle('ag-show', on);
    this.toggle.classList.toggle('ag-on', on);
    this.toggle.setAttribute('aria-expanded', String(on));
  }

  setup(ctx: GameContext) {
    const lms = ctx.world.landmarks ?? [];
    const findLm = (re: RegExp) => lms.find((l) => re.test(l.name) || re.test(l.id));
    const npcs = CHARACTERS.filter((d) => d.role === 'npc');
    const label = (id: string) => { const c = CHARACTERS.find((d) => d.id === id); return c?.label ?? c?.name ?? id; };

    type Spec = Omit<Mission, 'done' | 'li'>;
    const findPerson = (id: string): Spec | null => {
      if (typeof ctx.npcPositions !== 'function') return null;
      const who = label(id);
      const find = () => ctx.npcPositions!().find((n) => n.id === id) ?? null;
      this.findFns.push({ id, who, find });
      return { icon: '🔎', face: id, text: `Encontrá a ${who}`, say: `¡Buscá a ${who}!`, doneSay: `¡Encontraste a ${who}!`,
        check: (g) => {
          const n = find();
          if (!n) return false;
          // hay que estar caminando al lado (no vale sobrevolar)
          if (g.player.mode === 'walk') return near(g, n.x, n.z, 10);
          if (g.player.mode === 'fly' && near(g, n.x, n.z, 70) && !this.landHinted.has(id)) { this.landHinted.add(id); this.onLandHint(who); }
          return false;
        }, target: find,
        onDone: (g) => { this.found.add(id); const n = find(); if (n) g.focusOn?.(n.x, n.z, 4); } };
    };
    const home = (id: string): Spec | null => {
      const c = CHARACTERS.find((d) => d.id === id);
      const lm = c?.home ? lms.find((l) => l.id === c.home) : undefined;
      if (!lm) return null; // el mundo no publicó la casa: no hay misión
      const who = label(id);
      const color = (lm as Landmark & { color?: string }).color;
      return { icon: '🏠', face: id, color, text: `Volá a la casa de ${who}`, say: `¡Volá a la casa de ${who}!`, doneSay: `¡Llegaste a la casa de ${who}!`,
        check: (g) => near(g, lm.x, lm.z, 70), target: () => lm };
    };
    const place = (l: Landmark | undefined, icon: string, text: string, say: string, doneSay: string, r: number, extra?: (g: GameContext) => boolean): Spec | null => {
      if (!l) return null;
      return { icon, text, say, doneSay, check: (g) => near(g, l.x, l.z, r) && g.player.mode === 'fly' && (!extra || extra(g)), target: () => l };
    };
    const byId = (...ids: string[]) => ids.map((i) => lms.find((l) => l.id === i)).find(Boolean);
    const ids = npcs.map((n) => n.id);
    const dad = ids.find((i) => label(i) === 'papá');
    const mom = ids.find((i) => label(i) === 'mamá');
    const others = ids.filter((i) => i !== dad && i !== mom);
    this.cat = byId('catedral') ?? findLm(/catedral/i);
    // río: por id (no por nombre: "Tren de la Costa" no es el río)
    const rio = byId('rio', 'puerto') ?? lms.find((l) => /\br[ií]o de la plata\b|n[aá]utico/i.test(l.name));
    // Orden pensado para las distancias reales (inicio en Plaza Mitre): primero lo cercano.
    // A pie sólo se buscan personas, que están en (o cerca de) su casa, a la que ya se llegó volando.
    const order: (Spec | null)[] = [
      { icon: '🦅', text: '¡Convertite en águila!', say: `¡${NAME}, tocá el águila para volar!`, doneSay: '¡Sos un águila!', check: (g) => g.player.mode === 'fly', target: () => null },
      { icon: '☁️', text: 'Volá bien alto', say: '¡Subí bien alto, hasta las nubes!', doneSay: '¡Qué alto volaste!', check: (g) => g.player.mode === 'fly' && heightAboveGround(g) > 100, target: () => null,
        progress: (g) => (g.player.mode === 'walk' ? 0 : Math.max(0, Math.min(1, heightAboveGround(g) / 100))) },
      ...others.flatMap((o) => [home(o), findPerson(o)]),
      place(this.cat, '⛪', 'Volvé a la Catedral', '¡Volá de vuelta a la Catedral!', '¡Llegaste a la Catedral!', 80, () => this.farFromCat),
      place(rio, '🌊', 'Volá hasta el río', '¡Volá hasta el río!', '¡Llegaste al río!', 90),
      dad ? home(dad) : null,
      dad ? findPerson(dad) : null,
      place(byId('hipodromo') ?? findLm(/hip[oó]dromo/i), '🐎', 'Volá hasta el Hipódromo', '¡Volá hasta los caballos del Hipódromo!', '¡Llegaste al Hipódromo!', 250),
      mom ? home(mom) : null,
      mom ? findPerson(mom) : null,
    ];

    for (const s of order) {
      if (!s) continue;
      const li = el('li');
      li.append(el('span', 'ag-check'), this.visual(s, 'ag-micon'), Object.assign(el('span'), { textContent: s.text }));
      this.items.push({ ...s, done: false, li });
      this.list.append(li);
    }
    this.refresh(ctx);
  }

  /** Dice la misión actual (al empezar a jugar / al terminar el tutorial). */
  announce() {
    this.announced = true;
    if (this.cur) this.onSay(this.cur.say, true);
  }

  /** Desde ahora, al cumplir una misión se anuncia la siguiente (sin repetir la actual). */
  markAnnounced() { this.announced = true; }

  /** Objetivo actual (primera misión sin cumplir que tenga lugar). */
  /** Objetivo de la misión VISIBLE (si no tiene lugar, no hay objetivo en brújula/minimapa). */
  currentTarget(): Target | null {
    const m = this.cur;
    const t = m?.target();
    return m && t ? { x: t.x, z: t.z, icon: m.icon === '🔎' ? '⭐' : m.icon, face: m.face } : null;
  }

  get current() { return this.cur; }

  update(dt: number, ctx: GameContext) {
    this.acc += dt;
    if (this.acc >= 0.25) {
      this.acc = 0;
      let changed = false;
      const p = ctx.player.position;
      if (this.cat && !this.farFromCat && Math.hypot(p.x - this.cat.x, p.z - this.cat.z) >= 300) this.farFromCat = true;
      // SÓLO se cumple la misión visible
      const m = this.cur;
      if (m && !m.done && m.check(ctx, this.items.filter((x) => x.done).length)) {
        m.done = true; changed = true;
        const all = this.items.every((x) => x.done);
        m.onDone?.(ctx);
        this.onComplete(m.doneSay, all, m);
        this.onSay(all ? `${m.doneSay} ¡Lo lograste todo, Almen! ¡Sos una genia!` : `${m.doneSay} ${PRAISE[this.praise++ % PRAISE.length]}`, true, true);
      } else {
        // hallazgo casual de una persona (no es la misión visible): festejo chico aparte
        for (const f of this.findFns) {
          if (this.found.has(f.id) || (m?.face === f.id && m.icon === '🔎')) continue;
          const n = f.find();
          if (n && ctx.player.mode === 'walk' && near(ctx, n.x, n.z, 8)) {
            this.found.add(f.id);
            this.onFound(`¡Encontraste a ${f.who}!`, f.id);
            this.onSay(`¡Encontraste a ${f.who}!`, true);
            break;
          }
        }
      }
      if (changed) {
        this.refresh(ctx);
        if (this.cur && this.announced) this.onSay(this.cur.say, false, true);
      }
    }
    this.updateCard(ctx);
  }

  visual(m: { icon: string; face?: string; color?: string }, cls: string) {
    const v = el('span', cls);
    if (m.face) {
      const f = faceEl(m.face, m.icon === '🏠' ? '🏠' : '🙂');
      v.append(f);
      if (m.icon === '🏠') {
        // casita del mismo color que la casa en el mundo
        if (m.color) {
          f.style.borderColor = m.color;
          v.append(el('span', 'ag-badge ag-badge-house', houseSvg(m.color)));
        } else v.append(el('span', 'ag-badge', '🏠'));
      }
      v.classList.add('ag-has-face');
    } else v.textContent = m.icon;
    return v;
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
      if (deg !== this.lastArrow) {
        this.lastArrow = deg;
        // atrás (más de 125°): flecha curva "date vuelta" hacia el lado más corto
        const back = Math.abs(deg) > 125;
        const kind = back ? (deg > 0 ? 'R' : 'L') : 'S';
        if (kind !== this.arrowKind) { this.arrowKind = kind; this.arrow.innerHTML = back ? UTURN_SVG : ARROW_SVG; this.arrow.dataset.kind = kind; }
        this.arrow.style.transform = back ? (deg > 0 ? 'none' : 'scaleX(-1)') : `rotate(${deg}deg)`;
      }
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
      const v = this.visual(cur ?? { icon: '🏆' }, 'ag-mcard-visual');
      this.cardVisual.replaceWith(v);
      this.cardVisual = v;
      this.cardText.textContent = cur?.text ?? '¡Todas listas!';
      this.arrow.style.display = t ? '' : 'none';
      this.card.classList.toggle('ag-noarrow', !t);
      this.card.setAttribute('aria-label', cur ? `Misión: ${cur.text}. Tocá para escucharla` : 'Todas las misiones listas');
      this.card.classList.remove('ag-new'); void this.card.offsetWidth; this.card.classList.add('ag-new');
    }
    for (const m of this.items) {
      m.li.classList.toggle('ag-done', m.done);
      m.li.classList.toggle('ag-current', m === cur);
      (m.li.firstChild as HTMLElement).textContent = m.done ? '✓' : '';
    }
  }
}
