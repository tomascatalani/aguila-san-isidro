// Pantalla de inicio + carga.
import { el } from './hud';
import { faceEl } from './faces';

export class StartScreen {
  root = el('div', 'ag-start');
  private play = el('button', 'ag-play') as HTMLButtonElement;
  private bar = el('div', 'ag-progress ag-indet');
  private fill = el('div');
  private status = el('div', 'ag-status');
  onPlay: () => void = () => {};

  constructor() {
    for (let i = 0; i < 4; i++) {
      const c = el('div', 'ag-cloud');
      const w = 120 + i * 50;
      Object.assign(c.style, { width: `${w}px`, height: `${w * 0.3}px`, top: `${8 + i * 17}%`, animationDuration: `${50 + i * 17}s`, animationDelay: `${-i * 13}s` });
      this.root.append(c);
    }
    const title = el('h1', 'ag-title', 'El <span class="ag-eagle">🦅</span> Águila<br>de San Isidro');
    const sub = el('p', 'ag-sub', '¡Corré por San Isidro y transformate en águila para volar!');
    this.bar.append(this.fill);
    this.play.disabled = true;
    // Botón ▶ gigante (no hace falta leer). Mientras carga, gira un relojito.
    this.play.innerHTML = '<span class="ag-play-ico">⏳</span>';
    this.play.setAttribute('aria-label', 'Jugar');
    this.status.textContent = 'Cargando el mapa…';
    const hero = el('div', 'ag-hero');
    hero.append(faceEl('nena', '👧', 'ag-face ag-face-hero'), this.play);
    this.play.addEventListener('click', () => { if (!this.play.disabled) this.onPlay(); });
    // PC sin mouse: Enter o Espacio también arrancan
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !this.play.disabled && !this.root.classList.contains('ag-hidden') && !e.repeat) {
        if (document.activeElement && document.activeElement !== this.play && (document.activeElement as HTMLElement).closest?.('.ag-howto')) return;
        e.preventDefault(); this.onPlay();
      }
    });
    const howto = el('details', 'ag-howto');
    howto.innerHTML = `<summary>👪 Para grandes: cómo se juega</summary><div class="ag-howto-cards">
      <div class="ag-card ag-card-pc"><h3>💻 En la compu</h3>
        <p><span class="ag-i">🏃</span><kbd>W</kbd><kbd>S</kbd> adelante / atrás · <kbd>A</kbd><kbd>D</kbd> paso al costado</p>
        <p><span class="ag-i">👀</span><kbd>←</kbd><kbd>→</kbd> o mouse: girar la vista</p>
        <p><span class="ag-i">⬆️</span><kbd>Espacio</kbd> saltar / aletear · <kbd>Enter</kbd> jugar</p>
        <p><span class="ag-i">💨</span><kbd>Shift</kbd> correr / bajar en picada</p>
        <p><span class="ag-i">🦅</span><kbd>E</kbd> ¡águila! / volver</p>
        <p><span class="ag-i">🌍</span><kbd>M</kbd> o botón 🌍: piso con mapa real / dibujado</p></div>
      <div class="ag-card ag-card-touch"><h3>📱 En el celular (acostado)</h3>
        <p><span class="ag-i">👈</span>Dedo a la izquierda: caminar</p>
        <p><span class="ag-i">👉</span>Deslizá a la derecha: mirar</p>
        <p><span class="ag-i">🦅</span>Botón naranja: ¡águila!</p>
        <p><span class="ag-i">⬆️</span>Botón azul: saltar / aletear</p>
        <p><span class="ag-i">💨</span>Botón verde: correr / picada</p>
        <p><span class="ag-i">⭐</span>Lista de misiones · 🔊 voz</p>
        <p><span class="ag-i">🌍</span>Mantener apretado 🌍: piso real / dibujado</p></div></div>`;
    const credit = el('div', 'ag-credit', 'Mapa © colaboradores de OpenStreetMap · Imágenes Esri World Imagery · Google · Cesium ion');
    // contenido en una columna con márgenes automáticos: centrado si entra, desplazable si no
    const col = el('div', 'ag-start-col');
    col.append(title, hero, this.bar, this.status, sub, howto, credit);
    this.root.append(col);
  }

  setProgress(text: string, frac?: number) {
    if (!this.play.disabled) return;
    this.status.textContent = text;
    this.bar.classList.toggle('ag-indet', frac === undefined);
    this.fill.style.width = frac === undefined ? '30%' : `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
  }

  setReady() {
    this.play.disabled = false;
    this.play.innerHTML = '<span class="ag-play-ico">▶</span>';
    this.status.textContent = '';
    this.root.classList.add('ag-ready');
  }

  show(on: boolean) { this.root.classList.toggle('ag-hidden', !on); }
}
