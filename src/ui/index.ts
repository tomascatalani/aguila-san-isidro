// Interfaz: controles (teclado/mouse/táctil) -> ctx.input, HUD, pantalla de inicio y misiones.
import type { GameContext, PlayerMode, UiApi } from '../core/types';
import { CSS } from './styles';
import { Controls } from './input';
import { Compass, Gauges, Minimap, PlaceToast, el, familyMarks, watchSize } from './hud';
import { Missions } from './missions';
import { StartScreen } from './start';
import { Confetti, sfx, unlockAudio } from './fx';
import { Voice } from './voice';
import { faceEl, faceUrl } from './faces';
import { longPress } from './longpress';
import { TargetPin } from './pin';
import { Stars } from './stars';

export interface UiExtras {
  /** Opcional: main puede informar el progreso de carga ("Cargando edificios…", 0..1). */
  setLoading(text: string, progress?: number): void;
}

export function createUi(): UiApi & UiExtras {
  if (!document.getElementById('ag-ui-css')) {
    const st = document.createElement('style');
    st.id = 'ag-ui-css';
    st.textContent = CSS;
    document.head.append(st);
  }

  const root = el('div', 'ag-ui ag-menu');
  const layer = el('div', 'ag-layer');
  const hud = el('div', 'ag-hud');
  const joy = el('div', 'ag-joy ag-ghost', '<div class="ag-joy-knob"></div><div class="ag-joy-hint">👆 Tocá y mové</div>');
  const knob = joy.firstElementChild as HTMLElement;
  // flechita que sube sobre el joystick: "empujá para adelante"
  const joyHint = el('div', 'ag-joy-up', '⬆️');
  joy.append(joyHint);
  const lookHint = el('div', 'ag-look-hint', '👉 Deslizá acá<br>para mirar');
  const help = el('div', 'ag-help', '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> mover · <kbd>←</kbd><kbd>→</kbd><span class="ag-hl"> o mouse</span> girar · <kbd>Espacio</kbd> saltar · <kbd>Shift</kbd> correr · <kbd>E</kbd> águila<span class="ag-hl"> · <kbd>M</kbd> mapa · <kbd>Esc</kbd> soltar mouse</span>');

  const compass = new Compass();
  const minimap = new Minimap();
  const gauges = new Gauges();
  const place = new PlaceToast();
  const missions = new Missions();
  const confetti = new Confetti();
  const banner = el('div', 'ag-banner');
  const start = new StartScreen();

  const actions = el('div', 'ag-actions');
  const mainBtn = el('button', 'ag-btn ag-btn-main ag-hint');
  const jumpBtn = el('button', 'ag-btn ag-btn-small ag-btn-jump');
  const sprintBtn = el('button', 'ag-btn ag-btn-small ag-btn-sprint');
  for (const b of [mainBtn, jumpBtn, sprintBtn]) b.setAttribute('type', 'button');
  actions.append(jumpBtn, sprintBtn, mainBtn);

  const rotate = el('div', 'ag-rotate', '<div class="ag-rotate-phone">📱</div><div class="ag-rotate-txt">¡Girá el teléfono! 🔄</div>');
  rotate.setAttribute('role', 'alert');
  // salida para teléfonos con la rotación bloqueada: layout vertical mínimo (se recuerda)
  // Es para el adulto: chico, gris, con toque largo, y NO se recuerda entre sesiones.
  const stayBtn = el('button', 'ag-rotate-stay', '<span>Mantener apretado para jugar en vertical</span>');
  stayBtn.setAttribute('type', 'button');
  stayBtn.setAttribute('aria-label', 'Mantener apretado para jugar en vertical (para grandes)');
  rotate.append(stayBtn);
  let verticalOk = false;
  longPress(stayBtn, () => { verticalOk = true; relayout(); });

  // Tutorial sin texto: una mano que muestra qué hacer y se va cuando lo hace
  const tuto = el('div', 'ag-tuto', '<span class="ag-tuto-hand">👆</span>');
  let tutoStep: '' | 'move' | 'eagle' = '';
  let moved = 0;
  let tutoAcc = 0;
  const voice = new Voice();

  const pin = new TargetPin();
  const stars = new Stars();
  hud.append(pin.root, stars.arrowEl, joy, lookHint, minimap.root, gauges.root, compass.root, place.root, missions.root, help, actions, tuto, banner, missions.sheet);
  root.append(layer, hud, confetti.root, start.root, rotate);

  const controls = new Controls(layer, joy, knob);
  let playing = false;
  /** Celular en vertical: se muestra "girá el teléfono" y no se lee input. */
  const relayout = () => {
    const w = window.innerWidth, h = window.innerHeight;
    const phone = Math.min(w, h) < 520;
    const portrait = h > w;
    root.classList.toggle('ag-phone', phone);
    place.duration = phone ? 3 : 5;
    root.classList.toggle('ag-portrait', portrait);
    root.classList.toggle('ag-short', !portrait && h < 330);
    const blocked = controls.touchMode && phone && portrait && !verticalOk;
    if (blocked && !root.classList.contains('ag-blocked') && playing) voice.say('¡Girá el teléfono, Almen!', { prio: 2, repeatAfter: 20 });
    root.classList.toggle('ag-blocked', blocked);
    controls.enabled = playing && !blocked;
    if (playing && !blocked) beginGame();
  };
  /** Tutorial y voz de juego: recién cuando se puede jugar (no detrás del cartel de girar). */
  let begun = false;
  function beginGame() {
    if (begun || !ctx) return;
    begun = true;
    if (ctx.player.mode === 'walk') startTuto(controls.touchMode ? 'move' : 'eagle');
    else missions.announce();
  }
  const setTouch = (t: boolean) => { root.classList.toggle('ag-touch', t); root.classList.toggle('ag-desktop', !t); relayout(); };
  setTouch(controls.touchMode);
  window.addEventListener('resize', relayout);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') missions.open(false); });
  window.addEventListener('orientationchange', () => setTimeout(relayout, 50));
  controls.onTouchModeChange = setTouch;
  controls.bindHold(jumpBtn, 'jump');
  controls.bindHold(sprintBtn, 'sprint');
  controls.bindTap(mainBtn, () => controls.requestTransform());

  let ctx: GameContext | null = null;
  let lastMode: PlayerMode | '' = '';
  let taughtFast = false, fastT = 0;

  controls.onTransform = () => {
    if (!ctx) return;
    mainBtn.classList.remove('ag-pop', 'ag-hint');
    void mainBtn.offsetWidth; // reinicia la animación
    mainBtn.classList.add('ag-pop');
    sparkles(actions, mainBtn);
    if (ctx.player.mode === 'walk') sfx.toEagle(); else sfx.toGirl();
    // si toca el águila durante el tutorial, ya aprendió: se termina todo
    if (tutoStep) { tutoStep = ''; tuto.className = 'ag-tuto'; missions.markAnnounced(); }
  };
  // el cartel de "deslizá para mirar" se va solo (la cámara sigue a la nena; casi nunca mira con el dedo)
  let lookHintT = 8;
  const hideLookHint = () => { lookHintT = 0; lookHint.style.opacity = '0'; };
  controls.onFirstLook = hideLookHint;

  // Cartel de logro
  let bannerT = 0;
  // Festejo: banda chica ARRIBA (ícono/cara + estrellas) y confeti por los costados.
  // El centro de la pantalla queda libre: ahí está lo que se logró (el familiar, el águila).
  const showBanner = (visual: HTMLElement, text: string, secs: number, small: boolean) => {
    banner.innerHTML = '';
    visual.className = 'ag-bico';
    banner.append(el('span', 'ag-bstar', '⭐'), visual, Object.assign(el('small'), { textContent: text }), el('span', 'ag-bstar', '⭐'));
    banner.classList.toggle('ag-banner-small', small);
    banner.classList.add('ag-show');
    root.classList.add('ag-celebrating');
    bannerT = secs;
  };
  missions.onComplete = (text, all, m) => {
    showBanner(all ? el('span', '', '🏆') : missions.visual(m, ''), all ? '¡Todas las misiones!' : text, all ? 4.5 : 3, false);
    confetti.burst(all ? 320 : 180);
    setTimeout(() => confetti.burst(all ? 220 : 90), 700);
    sfx.win();
  };
  // festejo chico: encontró a alguien que no era la misión visible
  missions.onFound = (text, face) => {
    showBanner(missions.visual({ icon: '🔎', face }, ''), text, 2.5, true);
    confetti.burst(80);
  };
  // volando encima de la persona buscada: que baje (voz una vez + el botón Volver late)
  missions.onLandHint = (who) => {
    voice.say(`¡Ahí está ${who}! ¡Tocá para bajar!`, { prio: 2, force: true });
    mainBtn.classList.remove('ag-hint'); void mainBtn.offsetWidth; mainBtn.classList.add('ag-hint');
  };
  // Estrellas para juntar
  const NUM = ['', 'Diez', 'Veinte', 'Treinta', 'Cuarenta', 'Cincuenta', 'Sesenta', 'Setenta', 'Ochenta', 'Noventa', 'Cien'];
  let lastTens = 0;
  const starCount = (n: number) => {
    missions.setStars(n);
    const tens = Math.floor(n / 10);
    if (tens > lastTens) {
      lastTens = tens;
      const word = NUM[tens] ?? String(tens * 10);
      showBanner(el('span', '', '🌟'), `¡${tens * 10} estrellas!`, 2.5, true);
      confetti.burst(70);
      voice.say(`¡${word} estrellas, Almen!`, { prio: 1, force: true });
    }
  };
  stars.onCollect = (n, streak) => { sfx.chime(streak); starCount(n); };
  stars.onGiant = (id) => {
    sfx.bigStar();
    if (id === 'goal') missions.giantCollected();
    else { missions.bonusCollected(id); voice.say('¡Diez estrellas de una! ¡Bravo, Almen!', { prio: 1, force: true }); confetti.burst(120); }
    starCount(stars.count);
  };
  stars.onGiantSeen = () => voice.say('¡Mirá la estrella gigante!', { prio: 1, force: true });
  missions.onSay = (text, important, force) => voice.say(text, { prio: important ? 2 : 1, force });
  place.onPlace = (l, owner) => voice.say(owner ? `¡Mirá! La casa de ${owner}` : `¡Mirá! ${l.name}`, { prio: 0, repeatAfter: 90 });

  // botón 🔊/🔇 (para el adulto)
  const syncSound = () => {
    missions.soundBtn.textContent = voice.enabled ? '🔊' : '🔇';
    missions.soundBtn.setAttribute('aria-label', voice.enabled ? 'Silenciar la voz' : 'Activar la voz');
    missions.soundBtn.style.display = voice.available ? '' : 'none';
  };
  syncSound();
  // toque largo; el silencio dura sólo esta sesión
  // Mapa real / dibujado a pie (para el adulto). En vuelo siempre real: el botón se ve atenuado.
  const mapBtn = missions.mapBtn;
  mapBtn.style.display = 'none';
  let mapAcc = 1;
  const mapOk = () => !!ctx && ctx.world.realAvailable === true && typeof ctx.world.setMapStyle === 'function';
  let mapPending = 0, mapFailedAt = -Infinity; // pedido de mapa real que todavía carga / falló
  const syncMap = () => {
    const real = mapPending ? true : (ctx?.world.mapStyle ?? 'real') === 'real';
    mapBtn.classList.toggle('ag-loading', !!mapPending);
    mapBtn.textContent = real ? '🌍' : '🗺️';
    mapBtn.setAttribute('aria-label', real ? 'Mapa real (cambiar a dibujado)' : 'Mapa dibujado (cambiar a real)');
    mapBtn.title = real ? 'Mapa real · M cambia a dibujado' : 'Mapa dibujado · M cambia a real';
  };
  const toggleMap = () => {
    if (!mapOk()) return;
    const real = (ctx!.world.mapStyle ?? 'real') === 'real';
    try { ctx!.world.setMapStyle!(real ? 'dibujado' : 'real'); } catch { /* */ }
    // pasar a real puede tardar (en celular el mapa real se carga recién cuando se pide): anillo girando hasta que llegue
    mapPending = !real && ctx!.world.mapStyle !== 'real' ? performance.now() : 0;
    sfx.tap(); syncMap();
  };
  longPress(mapBtn, toggleMap, 600, { mouseClick: true });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !playing || !controls.enabled) return;
    toggleMap();
  });
  longPress(missions.soundBtn, () => { voice.setEnabled(!voice.enabled); if (voice.enabled) voice.say('¡Hola!', { prio: 2, force: true }); syncSound(); });

  function placeHand() {
    const target = tutoStep === 'move' ? joy : mainBtn;
    const r = target.getBoundingClientRect(), rr = root.getBoundingClientRect();
    // la mano mide ~70 px a la derecha de su punto: que no se salga de la pantalla
    tuto.style.left = `${Math.min(r.left - rr.left + r.width / 2, rr.width - 100)}px`;
    tuto.style.top = `${Math.min(r.top - rr.top + r.height / 2, rr.height - 104)}px`;
  }
  function startTuto(step: 'move' | 'eagle') {
    tutoStep = step;
    tuto.className = `ag-tuto ag-show ag-tuto-${step}`;
    placeHand();
    if (step === 'move') voice.say('¡Poné el dedito acá y movelo para caminar!', { prio: 2 });
    else missions.announce();
  }
  function endTuto() {
    if (tutoStep === 'move') { startTuto('eagle'); return; }
    tutoStep = '';
    tuto.className = 'ag-tuto';
  }

  start.onPlay = () => {
    unlockAudio();
    sfx.tap();
    voice.unlock(root.classList.contains('ag-blocked') ? '¡Girá el teléfono, Almen!' : '¡Hola, Almendrita!');
    if (controls.touchMode) goFullscreen();
    start.show(false);
    root.classList.remove('ag-menu');
    playing = true;
    relayout();
    if (controls.enabled) controls.requestPointerLock();
    // el cartel del lugar va arriba de la ayuda mientras se ve; después baja
    let helpOn = true;
    const syncHelp = () => root.style.setProperty('--hh', helpOn && controls.enabled && !root.classList.contains('ag-touch') ? `${help.offsetHeight + 10}px` : '0px');
    watchSize(help, syncHelp);
    syncHelp();
    setTimeout(() => { help.style.opacity = '0'; helpOn = false; syncHelp(); }, 14000);
  };

  // Montar ya (antes de init) para mostrar la pantalla de carga mientras el mundo inicializa.
  const early = document.getElementById('ui');
  if (early) early.append(root);

  let stable: PlayerMode = 'walk'; // último modo "real" (durante la transformación los botones no cambian)
  function setMainBtn(mode: PlayerMode) {
    if (mode !== 'transforming') stable = mode;
    mainBtn.classList.toggle('ag-fly', mode === 'fly');
    mainBtn.classList.toggle('ag-busy', mode === 'transforming');
    const key = '<span class="ag-key">E</span>';
    if (mode === 'walk') mainBtn.innerHTML = `${key}<span class="ag-ico">🦅</span><span class="ag-lbl">¡Águila!</span>`;
    else if (mode === 'fly') mainBtn.innerHTML = `${key}<span class="ag-ico ag-ico-face"><img src="${faceUrl('nena')}" alt="" onerror="this.replaceWith('👧')"></span><span class="ag-lbl">Volver</span>`;
    else mainBtn.innerHTML = '<span class="ag-ico">✨</span><span class="ag-lbl">¡Magia!</span>';
    mainBtn.setAttribute('aria-label', mode === 'transforming' ? 'Transformándose' : mode === 'walk' ? 'Transformarse en águila' : 'Volver a ser nena');
    jumpBtn.innerHTML = stable === 'walk' ? '<span class="ag-ico">⬆️</span><span class="ag-lbl">Saltar</span>' : '<span class="ag-ico">🪶</span><span class="ag-lbl">Aletear</span>';
    sprintBtn.innerHTML = stable === 'walk' ? '<span class="ag-ico">💨</span><span class="ag-lbl">Correr</span>' : '<span class="ag-ico">⚡</span><span class="ag-lbl">Picada</span>';
    jumpBtn.setAttribute('aria-label', stable === 'walk' ? 'Saltar' : 'Aletear');
    sprintBtn.setAttribute('aria-label', stable === 'walk' ? 'Correr' : 'Picada');
  }
  setMainBtn('walk');

  return {
    setLoading(text, progress) { start.setProgress(text, progress); },

    async init(c) {
      ctx = c;
      if (root.parentElement !== c.uiRoot) c.uiRoot.append(root);
      missions.setup(c);
      if (c.scene && c.camera) stars.init(c);
      // pruebas automáticas (?uidebug): acceso al contexto desde la consola
      if (new URLSearchParams(location.search).has('uidebug')) Object.assign(window, { __agctx: c, __agstars: stars, __agmissions: missions });
      // voz para el resto del juego: prioridad normal, no corta la frase de la misión y no repite de más
      c.say = (text: string) => voice.say(text, { prio: 1, repeatAfter: 8 });
      start.setReady();
    },

    update(dt) {
      if (!ctx) return;
      controls.write(ctx.input);
      const p = ctx.player;
      if (p.mode !== lastMode) {
        if (p.mode === 'fly' && lastMode) voice.say('¡A volar!', { prio: 0, repeatAfter: 40 });
        lastMode = p.mode; setMainBtn(p.mode);
        root.classList.toggle('ag-flying', p.mode !== 'walk');
        if (p.mode === 'fly' && tutoStep === 'eagle') endTuto();
      }
      if (tutoStep) {
        if (tutoStep === 'move') {
          if (Math.hypot(ctx.input.move.x, ctx.input.move.y) > 0.4) moved += dt;
          if (moved > 0.6) endTuto();
        }
        if ((tutoAcc += dt) > 0.5) { tutoAcc = 0; placeHand(); }
      }
      if (bannerT > 0 && (bannerT -= dt) <= 0) { banner.classList.remove('ag-show'); root.classList.remove('ag-celebrating'); }
      confetti.update(dt);
      if ((mapAcc += dt) >= 1) {
        mapAcc = 0;
        if (mapPending) {
          const w = ctx.world;
          if (w.mapStyle === 'real') mapPending = 0; // llegó
          else if (performance.now() - mapPending > 60000 || w.realAvailable === false) {
            // no llegó: el botón vuelve a 🗺️ y no se rompe nada
            mapPending = 0; mapFailedAt = performance.now();
            try { if (w.mapStyle !== 'dibujado') w.setMapStyle?.('dibujado'); } catch { /* */ }
          }
        }
        const okMap = mapOk() || (typeof ctx.world.setMapStyle === 'function' && (mapPending > 0 || performance.now() - mapFailedAt < 5000));
        mapBtn.style.display = okMap ? '' : 'none';
        if (okMap) syncMap();
      }
      mapBtn.classList.toggle('ag-dim', p.mode !== 'walk');
      if (!controls.enabled) return;
      if (lookHintT > 0 && ((lookHintT -= dt) <= 0 || p.mode !== 'walk')) hideLookHint();
      const lms = ctx.world.landmarks ?? [];
      missions.update(dt, ctx);
      const target = missions.currentTarget();
      pin.update(ctx, missions.current);
      // una vez: en el primer tramo largo, enseñar que empujando hacia adelante vuela más rápido
      if (!taughtFast && p.mode === 'fly' && missions.current?.kind === 'fly' && missions.current.target() && (fastT += dt) > 4) {
        taughtFast = true;
        voice.say(controls.touchMode ? '¡Empujá el dedito para adelante y volás más rápido!' : '¡Apretá la W y volás más rápido!', { prio: 1, force: true });
        if (controls.touchMode) { joyHint.classList.remove('ag-show'); void joyHint.offsetWidth; joyHint.classList.add('ag-show'); setTimeout(() => joyHint.classList.remove('ag-show'), 4000); }
      }
      stars.update(dt, missions.starGoal());
      compass.update(p.heading, p.position.x, p.position.z, target, familyMarks(lms));
      minimap.update(dt, ctx, lms, target);
      gauges.update(dt, ctx);
      place.update(dt, ctx, lms);
    },
  };
}

function sparkles(host: HTMLElement, btn: HTMLElement) {
  const icons = ['✨', '⭐', '🪶', '💫'];
  const cx = btn.offsetLeft + btn.offsetWidth / 2, cy = btn.offsetTop + btn.offsetHeight / 2;
  for (let i = 0; i < 8; i++) {
    const s = el('span', 'ag-spark', icons[i % icons.length]);
    const a = (i / 8) * Math.PI * 2;
    s.style.left = `${cx}px`; s.style.top = `${cy}px`;
    s.style.setProperty('--dx', `${Math.cos(a) * 110}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * 110}px`);
    host.append(s);
    setTimeout(() => s.remove(), 750);
  }
}

function goFullscreen() {
  const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (document.fullscreenElement) return;
    const r = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen?.();
    Promise.resolve(r)
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {});
  } catch { /* iPhone no soporta pantalla completa: no pasa nada */ }
}
