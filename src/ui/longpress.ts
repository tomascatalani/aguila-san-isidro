// Toque largo (~1 s) para controles de adulto: una nena que los toca sin querer no cambia nada.
// Mientras se mantiene, el elemento recibe la variable CSS --p (0..1) para dibujar el progreso.
export function longPress(el: HTMLElement, fn: () => void, ms = 1000, opts: { mouseClick?: boolean } = {}) {
  let id = -1, t0 = 0, raf = 0;
  const stop = () => {
    id = -1; cancelAnimationFrame(raf);
    el.style.setProperty('--p', '0');
    el.classList.remove('ag-holding');
  };
  const tick = () => {
    const p = Math.min(1, (performance.now() - t0) / ms);
    el.style.setProperty('--p', p.toFixed(3));
    if (p >= 1) { stop(); fn(); return; }
    raf = requestAnimationFrame(tick);
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    // en PC (mouse) puede bastar un clic: el adulto está con el mouse, la nena con el dedo
    if (opts.mouseClick && e.pointerType === 'mouse') { fn(); return; }
    if (id !== -1) return;
    id = e.pointerId; t0 = performance.now();
    try { el.setPointerCapture(e.pointerId); } catch { /* */ }
    el.classList.add('ag-holding');
    raf = requestAnimationFrame(tick);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(ev, (e) => { if ((e as PointerEvent).pointerId === id) stop(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // teclado (adulto en PC): Enter/Espacio sostenido no aplica; se permite activar directo
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
  el.addEventListener('click', (e) => e.preventDefault());
}
