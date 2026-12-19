// Sonido sintetizado con WebAudio (sin archivos): viento, grito de águila, brillo mágico, aleteo.
export class PlayerAudio {
  private ac: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  constructor() {
    const unlock = () => {
      this.ensure();
      if (this.ac && this.ac.state === 'suspended') void this.ac.resume();
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchstart', unlock, true);
  }

  private ensure() {
    if (this.ac) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try { this.ac = new AC(); } catch { return; }
    const ac = this.ac;
    this.master = ac.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(ac.destination);
    // ruido rosado aproximado para viento
    const len = ac.sampleRate * 2;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    this.noise = buf;
    const src = ac.createBufferSource();
    src.buffer = buf; src.loop = true;
    this.windFilter = ac.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.7;
    this.windFilter.frequency.value = 400;
    this.windGain = ac.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master);
    src.start();
  }

  /** speed en m/s; flying = más viento */
  wind(speed: number, flying: boolean) {
    if (!this.ac || !this.windGain || !this.windFilter) return;
    if (!Number.isFinite(speed)) return;
    const t = this.ac.currentTime;
    const x = Math.min(1, Math.max(0, (speed - (flying ? 5 : 3)) / (flying ? 50 : 10)));
    const g = flying ? 0.05 + 0.55 * x * x : 0.08 * x;
    this.windGain.gain.setTargetAtTime(g, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(250 + speed * 30, t, 0.2);
  }

  /** Grito de águila (estilo halcón de cola roja: "kiii-arr") */
  scream() {
    this.ensure();
    const ac = this.ac, out = this.master;
    if (!ac || !out) return;
    const t0 = ac.currentTime + 0.05;
    for (let k = 0; k < 2; k++) {
      const t = t0 + k * 0.42;
      const dur = k === 0 ? 0.55 : 0.4;
      const osc = ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(2300, t);
      osc.frequency.linearRampToValueAtTime(2900, t + 0.08);
      osc.frequency.exponentialRampToValueAtTime(1500, t + dur);
      const vib = ac.createOscillator();
      vib.frequency.value = 38;
      const vg = ac.createGain(); vg.gain.value = 90;
      vib.connect(vg).connect(osc.frequency);
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 3;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.35, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(bp).connect(g).connect(out);
      osc.start(t); vib.start(t); osc.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
    }
  }

  /** Brillo mágico de la transformación */
  sparkle(up: boolean) {
    this.ensure();
    const ac = this.ac, out = this.master;
    if (!ac || !out) return;
    const notes = [0, 4, 7, 12, 16, 19];
    const base = 784;
    notes.forEach((n, i) => {
      const t = ac.currentTime + 0.02 + i * 0.07;
      const f = base * Math.pow(2, (up ? n : 19 - n) / 12);
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.55);
    });
  }

  /** Golpe de ala */
  flap(strength = 1) {
    const ac = this.ac, out = this.master;
    if (!ac || !out || !this.noise) return;
    const t = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = this.noise;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25 * strength, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random()); s.stop(t + 0.25);
  }
}
