// Voz en español con la Web Speech API (gratis, sin archivos). La jugadora tiene 4 años y no lee:
// todo lo importante se dice en voz alta. Cola corta, sin repetir de más; si no hay voces, no hace nada.

const PREF = ['es-AR', 'es-419', 'es-US', 'es-MX', 'es-ES'];

interface Item { text: string; prio: number }

export class Voice {
  /** Siempre arranca con voz: es la única guía de la nena. El silencio no se guarda. */
  enabled = true;
  private synth: SpeechSynthesis | null = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  private voice: SpeechSynthesisVoice | null = null;
  private queue: Item[] = [];
  private speaking = false;
  private last = new Map<string, number>();
  private unlocked = false;
  onChange: (on: boolean) => void = () => {};

  constructor() {
    if (!this.synth) return;
    const pick = () => {
      const vs = this.synth!.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('es'));
      const norm = (l: string) => l.replace('_', '-');
      for (const p of PREF) {
        const v = vs.find((v) => norm(v.lang).toLowerCase() === p.toLowerCase());
        if (v) { this.voice = v; return; }
      }
      this.voice = vs[0] ?? null;
    };
    pick();
    this.synth.addEventListener?.('voiceschanged', pick);
  }

  get available() { return !!this.synth; }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) this.stop();
    this.onChange(on);
  }

  /** Llamar dentro del toque de "Jugar": iOS sólo habla si la primera frase sale de un gesto. */
  unlock(first?: string) {
    this.unlocked = true;
    if (first) this.say(first, { prio: 2, force: true });
    else if (this.synth && this.enabled) { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; this.synth.speak(u); } catch { /* */ } }
  }

  /**
   * Dice una frase. prio: 0 = comentario (se descarta si hay algo hablando), 1 = normal, 2 = importante (pasa adelante).
   * No repite la misma frase antes de `repeatAfter` segundos salvo force.
   */
  say(text: string, o: { prio?: number; force?: boolean; repeatAfter?: number } = {}) {
    if (!this.synth || !this.enabled || !this.unlocked) return;
    const prio = o.prio ?? 1;
    const now = performance.now() / 1000;
    const t = this.last.get(text);
    if (!o.force && t !== undefined && now - t < (o.repeatAfter ?? 12)) return;
    if (this.queue.some((q) => q.text === text)) return;
    if (prio === 0 && (this.speaking || this.queue.length)) return;
    this.last.set(text, now);
    if (prio >= 2) this.queue = this.queue.filter((q) => q.prio >= 2);
    this.queue.push({ text, prio });
    // cola corta: si sobra, se descarta primero lo menos importante (la frase de la misión no se pisa)
    while (this.queue.length > 2) {
      const min = Math.min(...this.queue.map((q) => q.prio));
      this.queue.splice(this.queue.findIndex((q) => q.prio === min), 1);
    }
    this.pump();
  }

  stop() {
    this.queue = [];
    this.speaking = false;
    try { this.synth?.cancel(); } catch { /* */ }
  }

  private pump() {
    if (this.speaking || !this.queue.length || !this.synth) return;
    const it = this.queue.shift()!;
    try {
      const u = new SpeechSynthesisUtterance(it.text);
      if (this.voice) u.voice = this.voice;
      u.lang = this.voice?.lang ?? 'es-AR';
      u.rate = 0.95; u.pitch = 1.15;
      const done = () => { if (!this.speaking) return; this.speaking = false; clearTimeout(guard); this.pump(); };
      u.onend = done; u.onerror = done;
      // algunos navegadores nunca mandan onend: tope por largo de frase
      const guard = setTimeout(done, 1500 + it.text.length * 120);
      this.speaking = true;
      this.synth.speak(u);
    } catch { this.speaking = false; }
  }
}
