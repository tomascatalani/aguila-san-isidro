// Pantalla de inicio + carga.
import { el } from './hud';

export class StartScreen {
  root = el('div', 'ag-start');
  private play = el('button', 'ag-play') as HTMLButtonElement;
  private bar = el('div', 'ag-progress ag-indet');
  private fill = el('div');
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
    this.play.textContent = 'Cargando el mapa…';
    this.play.addEventListener('click', () => { if (!this.play.disabled) this.onPlay(); });
    const howto = el('div', 'ag-howto', `
      <div class="ag-card ag-card-pc"><h3>💻 En la compu</h3>
        <p><span class="ag-i">🏃</span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> o flechas: moverte</p>
        <p><span class="ag-i">🖱️</span>Mouse: mirar para todos lados</p>
        <p><span class="ag-i">⬆️</span><kbd>Espacio</kbd> saltar / aletear</p>
        <p><span class="ag-i">💨</span><kbd>Shift</kbd> correr / bajar en picada</p>
        <p><span class="ag-i">🦅</span><kbd>E</kbd> ¡convertirte en águila!</p></div>
      <div class="ag-card ag-card-touch"><h3>📱 En la tablet</h3>
        <p><span class="ag-i">👈</span>Dedo a la izquierda: caminar</p>
        <p><span class="ag-i">👉</span>Deslizá a la derecha: mirar</p>
        <p><span class="ag-i">🦅</span>Botón naranja: ¡águila!</p>
        <p><span class="ag-i">⬆️</span>Botón azul: saltar / aletear</p>
        <p><span class="ag-i">💨</span>Botón verde: correr / picada</p></div>`);
    const credit = el('div', 'ag-credit', 'Mapa © colaboradores de OpenStreetMap · Imágenes Esri World Imagery');
    // contenido en una columna con márgenes automáticos: centrado si entra, desplazable si no
    const col = el('div', 'ag-start-col');
    col.append(title, sub, this.play, this.bar, howto, credit);
    this.root.append(col);
  }

  setProgress(text: string, frac?: number) {
    if (!this.play.disabled) return;
    this.play.textContent = text;
    this.bar.classList.toggle('ag-indet', frac === undefined);
    this.fill.style.width = frac === undefined ? '30%' : `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
  }

  setReady() {
    this.play.disabled = false;
    this.play.textContent = '▶ ¡Jugar!';
    this.root.classList.add('ag-ready');
  }

  show(on: boolean) { this.root.classList.toggle('ag-hidden', !on); }
}
