// Estilos de la interfaz (inyectados una sola vez). Prefijo "ag-" para no chocar con nada.
export const CSS = /* css */ `
.ag-ui{position:absolute;inset:0;pointer-events:none;color:#1b2a4a;
  font-family:ui-rounded,"SF Pro Rounded","Nunito","Varela Round","Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif;
  -webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;
  --sat:env(safe-area-inset-top,0px);--sar:env(safe-area-inset-right,0px);--sab:env(safe-area-inset-bottom,0px);--sal:env(safe-area-inset-left,0px);}
.ag-ui *{box-sizing:border-box}
.ag-layer{position:absolute;inset:0;pointer-events:auto;touch-action:none;cursor:grab}
.ag-ui.ag-locked .ag-layer{cursor:none}
.ag-hud{position:absolute;inset:0;pointer-events:none;transition:opacity .4s;z-index:0;isolation:isolate}
.ag-ui.ag-menu .ag-hud{opacity:0}
.ag-ui.ag-menu .ag-layer{pointer-events:none}

/* Variables de layout: --mm minimapa, --aw/--ah zona de botones, --cw brújula */
.ag-ui{--mm:170px;--aw:130px;--ah:130px;--cw:min(360px,46vw)}
.ag-ui.ag-touch{--mm:128px;--aw:290px;--ah:270px}
.ag-ui.ag-touch.ag-phone{--mm:96px;--aw:210px;--ah:200px;--cw:min(240px,38vw)}
.ag-ui.ag-desktop.ag-phone{--mm:120px}

/* ---------- Brújula ---------- */
.ag-compass{position:absolute;top:calc(var(--sat) + 10px);left:50%;transform:translateX(-50%);
  width:var(--cw);height:46px;border-radius:23px;overflow:hidden;
  background:rgba(255,255,255,.9);box-shadow:0 3px 10px rgba(0,0,0,.25);border:3px solid #fff}
.ag-phone .ag-compass{height:38px}
.ag-compass-strip{position:absolute;top:0;left:50%;height:100%;will-change:transform}
.ag-compass-strip span{position:absolute;top:50%;transform:translate(-50%,-50%);font-weight:900;font-size:20px;color:#2c3e66}
.ag-compass-strip span.ag-n{color:#e03131;font-size:26px}
.ag-compass-strip span.ag-minor{font-size:14px;color:#6b7a99}
.ag-phone .ag-compass-strip span{font-size:16px}.ag-phone .ag-compass-strip span.ag-n{font-size:21px}
.ag-compass-strip i{position:absolute;top:4px;width:2px;height:7px;background:#9aa7c2;transform:translateX(-1px)}
.ag-compass-center{position:absolute;left:50%;top:-2px;transform:translateX(-50%);width:0;height:0;
  border-left:9px solid transparent;border-right:9px solid transparent;border-top:12px solid #ff6b00}
.ag-cmark{position:absolute;top:50%;left:50%;width:22px;height:22px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.45);
  display:flex;align-items:center;justify-content:center;font:900 13px/1 system-ui,sans-serif;transform:translate(-50%,-50%);z-index:1}
.ag-phone .ag-cmark{width:20px;height:20px;font-size:12px}
.ag-compass-target{z-index:2;position:absolute;top:50%;left:50%;font-size:22px;transform:translate(-50%,-50%);transition:opacity .3s;filter:drop-shadow(0 1px 1px #fff)}

/* ---------- Lugar cercano (2 renglones: "Estás cerca de" + nombre) ---------- */
.ag-place{position:absolute;display:flex;justify-content:center;opacity:0;transition:opacity .8s,transform .8s,bottom .6s;transform:translateY(8px);
  left:calc(var(--sal) + var(--mm) + 30px);right:calc(var(--sar) + var(--aw) + 40px);bottom:calc(var(--sab) + 14px + var(--hh, 0px));pointer-events:none}
.ag-place.ag-show{opacity:1;transform:none}
.ag-celebrating .ag-place.ag-show{opacity:0}
/* la banda de festejo ocupa el lugar de la brújula mientras dura */
.ag-compass{transition:opacity .3s}
.ag-celebrating .ag-compass{opacity:0}
/* chico, abajo y en una sola línea por renglón: nunca más angosto que ~220 px ni corta palabras (la voz ya dice el lugar) */
.ag-place-pill{display:flex;align-items:center;gap:8px;padding:5px 16px 5px 8px;border-radius:22px;background:rgba(27,42,74,.86);color:#fff;
  min-width:min(220px,100%);max-width:100%;line-height:1.15;box-sizing:border-box;white-space:nowrap}
.ag-place-txt{display:flex;flex-direction:column;align-items:center;text-align:center;min-width:0;flex:1 1 auto;padding-left:6px}
.ag-place small{display:block;font-size:12px;font-weight:700;opacity:.85}
.ag-place b{display:block;max-width:100%;color:#ffd43b;font-size:clamp(15px,2vw,19px);font-weight:900;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ag-face-place{width:48px;height:48px;flex:0 0 48px;border-width:3px}
.ag-touch .ag-place{top:auto;bottom:calc(var(--sab) + 12px);left:calc(var(--sal) + 225px);right:calc(var(--sar) + var(--aw) + 26px);transform:translateY(8px)}
.ag-touch.ag-phone .ag-place{left:calc(var(--sal) + 175px)}
.ag-touch.ag-phone .ag-place b{font-size:14px}
/* celular: chico, una línea, sólo el nombre (la voz dice el resto) */
/* celular apaisado caminando: arriba, debajo de la brújula, fuera del centro */
.ag-touch.ag-phone:not(.ag-portrait) .ag-place{top:calc(var(--sat) + 54px);bottom:auto;left:calc(var(--sal) + var(--mm) + 24px);right:calc(var(--sar) + min(168px,26vw) + 24px);transform:translateY(-6px)}
/* volando en el celular, sólo voz: arriba están el horizonte y los objetivos lejanos; abajo, el águila */
.ag-touch.ag-phone.ag-flying .ag-place{display:none}
.ag-phone .ag-place small{display:none}
.ag-phone .ag-place-pill{min-width:0;padding:3px 12px 3px 4px;gap:4px}
.ag-phone .ag-face-place{width:28px;height:28px;flex-basis:28px;border-width:2px}
.ag-touch.ag-phone .ag-place small{font-size:11px}
.ag-touch.ag-phone .ag-face-place{width:28px;height:28px;flex-basis:28px}
/* vertical: arriba de la fila de botones, todo el ancho (nunca queda angosto) */
.ag-touch.ag-portrait .ag-place{left:calc(var(--sal) + 12px);right:calc(var(--sar) + 12px);bottom:calc(var(--sab) + max(var(--ah), 200px) + 24px)}

/* ---------- Minimapa ---------- */
.ag-minimap{position:absolute;width:var(--mm);height:var(--mm);border-radius:50%;overflow:hidden;
  border:4px solid #fff;box-shadow:0 3px 12px rgba(0,0,0,.35);background:#a9d98c;
  left:calc(var(--sal) + 14px);bottom:calc(var(--sab) + 14px)}
.ag-phone .ag-minimap{border-width:3px}
.ag-minimap canvas{width:100%;height:100%;display:block}
.ag-touch .ag-minimap{left:calc(var(--sal) + 12px);top:calc(var(--sat) + 12px);bottom:auto}

/* ---------- Velocímetro / altímetro ---------- */
.ag-gauges{position:absolute;display:flex;flex-direction:column;align-items:flex-start;gap:6px;opacity:0;transition:opacity .5s;
  left:calc(var(--sal) + 14px);top:calc(var(--sat) + 14px)}
.ag-gauges.ag-show{opacity:1}
.ag-gauges div{background:rgba(255,255,255,.9);border-radius:14px;padding:4px 12px;font-weight:800;font-size:18px;box-shadow:0 2px 6px rgba(0,0,0,.2);white-space:nowrap}
.ag-gauges small{font-size:12px;color:#5c6b8a;margin-left:2px}
.ag-touch .ag-gauges{flex-direction:row;left:calc(var(--sal) + 12px);top:calc(var(--sat) + 12px + var(--mm) + 10px)}
.ag-touch .ag-gauges div{font-size:16px;padding:3px 10px}
.ag-touch.ag-phone .ag-gauges div{font-size:14px;padding:2px 8px}

/* ---------- Misiones: UNA por vez, ícono/cara enorme, flecha con cola, barrita ---------- */
.ag-missions{position:absolute;z-index:6;right:calc(var(--sar) + 12px);top:calc(var(--sat) + 10px);pointer-events:none;
  display:flex;flex-direction:column;align-items:flex-end;gap:8px;width:min(270px,40vw)}
.ag-touch.ag-phone .ag-missions{width:min(200px,34vw);gap:5px}
.ag-mrow{display:flex;gap:8px;align-items:center}
.ag-sound,.ag-mapbtn{pointer-events:auto;width:40px;height:40px;border-radius:50%;border:2px solid #fff;background:rgba(27,42,74,.6);font-size:18px;line-height:1;cursor:pointer;touch-action:manipulation;padding:0}
.ag-missions-toggle{pointer-events:auto;border:3px solid #ffd43b;border-radius:999px;padding:4px 14px;font:inherit;font-weight:900;font-size:18px;color:#fff;
  background:#1b2a4a;box-shadow:0 4px 10px rgba(0,0,0,.25);cursor:pointer;touch-action:manipulation;min-height:44px;white-space:nowrap}
.ag-missions-toggle.ag-on{background:#ffd43b;color:#1b2a4a}
/* contador de estrellas (grande) + misiones como puntitos */
.ag-missions-toggle{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}
.ag-starcount{font-size:1.25em;font-weight:900;display:block;color:#ffe066;text-shadow:0 1px 0 #7a5200}
.ag-starcount.ag-bump{animation:ag-bump .4s cubic-bezier(.2,1.8,.4,1)}
@keyframes ag-bump{0%{transform:scale(1)}40%{transform:scale(1.45)}100%{transform:scale(1)}}
.ag-dots{display:flex;gap:2px;margin-top:3px}
.ag-dots i{width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,.35)}
.ag-dots i.ag-on{background:#69db7c}
.ag-missions-toggle.ag-on .ag-starcount{color:#1b2a4a;text-shadow:none}
.ag-phone .ag-missions-toggle{font-size:15px;min-height:36px;padding:2px 10px}
.ag-phone .ag-sound,.ag-phone .ag-mapbtn{width:34px;height:34px;font-size:15px}
.ag-mcard{pointer-events:auto;position:relative;display:grid;grid-template-columns:1fr auto;align-items:center;justify-items:center;gap:6px 8px;width:100%;
  padding:10px 12px 8px;border:4px solid #fff;border-radius:24px;background:rgba(255,255,255,.95);box-shadow:0 4px 14px rgba(0,0,0,.3);
  font:inherit;color:#5c6b8a;cursor:pointer;touch-action:manipulation}
.ag-mcard.ag-noarrow{grid-template-columns:1fr}
.ag-mcard.ag-new{animation:ag-pop .6s cubic-bezier(.2,1.8,.4,1)}
.ag-mcard-visual{position:relative;font-size:72px;line-height:1;display:flex;align-items:center;justify-content:center;width:96px;height:96px}
.ag-mcard-visual .ag-face{width:96px;height:96px}
.ag-mcard-text{grid-column:1/-1;font-size:13px;font-weight:700;line-height:1.15;text-align:center}
.ag-mcard-arrow{width:72px;height:72px;display:block;transition:transform .15s linear;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
.ag-mcard-arrow svg{width:100%;height:100%;display:block}
.ag-mcard-bar{grid-column:1/-1;justify-self:stretch;height:14px;border-radius:7px;background:#e7ecf7;overflow:hidden;box-shadow:inset 0 1px 2px rgba(0,0,0,.15)}
.ag-mcard-bar i{display:block;height:100%;width:4%;border-radius:7px;background:linear-gradient(90deg,#ffd43b,#2fb344);transition:width .3s}
.ag-phone .ag-mcard{padding:6px 8px 5px;gap:3px 4px;border-radius:18px;border-width:3px}
.ag-phone .ag-mcard-visual{font-size:44px;width:58px;height:58px}
.ag-phone .ag-mcard-visual .ag-face{width:58px;height:58px}
.ag-phone .ag-mcard-arrow{width:48px;height:48px}
.ag-phone .ag-mcard-text{font-size:11px}
.ag-phone .ag-mcard-bar{height:10px}
.ag-badge-house svg{width:80%;height:80%}
.ag-badge{position:absolute;right:-8px;bottom:-6px;font-size:.42em;background:#fff;border-radius:50%;width:1.5em;height:1.5em;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.ag-has-face{font-size:72px}
.ag-phone .ag-has-face{font-size:44px}
/* Caras de la familia */
.ag-face{display:inline-flex;align-items:center;justify-content:center;border-radius:50%;overflow:hidden;background:#fff;border:4px solid #ff922b;box-shadow:0 2px 6px rgba(0,0,0,.25);vertical-align:middle}
.ag-face img{width:100%;height:100%;object-fit:cover;display:block}
.ag-face.ag-face-emoji{border-color:transparent;background:none;box-shadow:none;font-size:.8em}
.ag-face-sm{width:30px;height:30px;border-width:2px}
/* Lista completa: hoja centrada; se cierra tocando afuera */
.ag-msheet{position:absolute;inset:0;z-index:7;display:none;align-items:center;justify-content:center;pointer-events:auto;touch-action:none;
  background:rgba(27,42,74,.45);padding:calc(var(--sat) + 12px) calc(var(--sar) + 12px) calc(var(--sab) + 12px) calc(var(--sal) + 12px)}
.ag-msheet.ag-show{display:flex}
.ag-msheet-panel{position:relative;width:min(460px,100%);max-height:100%;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;
  background:#fff;border-radius:22px;padding:12px 16px 14px;box-shadow:0 10px 30px rgba(0,0,0,.35);animation:ag-pop .4s cubic-bezier(.2,1.6,.4,1)}
.ag-msheet-panel h2{margin:2px 50px 8px 4px;font-size:24px;font-weight:900}
.ag-msheet-close{position:absolute;top:8px;right:8px;width:48px;height:48px;border-radius:50%;border:0;background:#e03131;color:#fff;font:inherit;font-size:22px;font-weight:900;cursor:pointer;touch-action:manipulation}
.ag-msheet ul{list-style:none;margin:0;padding:0}
.ag-msheet li{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:800;padding:7px 2px;line-height:1.2;border-top:1px solid #edf0f7}
.ag-msheet li .ag-micon{position:relative;font-size:30px;flex:0 0 44px;height:44px;display:flex;align-items:center;justify-content:center}
.ag-msheet li .ag-micon .ag-face{width:44px;height:44px;border-width:3px}
.ag-msheet li .ag-check{flex:0 0 32px;height:32px;border-radius:50%;border:3px solid #9aa7c2;display:flex;align-items:center;justify-content:center;
  font-size:18px;color:#fff;background:#fff}
.ag-msheet li.ag-done{color:#5c6b8a}
.ag-msheet li.ag-done .ag-check{background:#2fb344;border-color:#2fb344}
.ag-msheet li.ag-current{color:#d9480f}
.ag-msheet li.ag-current .ag-check{border-color:#ff922b}
.ag-phone .ag-msheet li{font-size:15px;padding:4px 2px}
.ag-phone .ag-msheet li .ag-micon{font-size:24px}

/* ---------- Cartel "girá el teléfono" ---------- */
.ag-rotate{position:absolute;inset:0;z-index:20;display:none;flex-direction:column;align-items:center;justify-content:center;gap:24px;pointer-events:auto;touch-action:none;
  background:linear-gradient(#4fb3ff,#a5dcff);color:#fff;text-align:center;padding:24px}
.ag-blocked:not(.ag-menu) .ag-rotate{display:flex}
.ag-rotate-phone{font-size:110px;line-height:1;animation:ag-turn 2.2s ease-in-out infinite}
@keyframes ag-turn{0%,20%{transform:rotate(0)}50%,80%{transform:rotate(-90deg)}100%{transform:rotate(0)}}
.ag-rotate-txt{font-size:32px;font-weight:900;-webkit-text-stroke:1.5px #1b2a4a;paint-order:stroke fill;text-shadow:0 4px 0 #1b2a4a}

/* ---------- Banner de logro ---------- */
.ag-banner{position:absolute;left:50%;top:calc(var(--sat) + 6px);z-index:8;transform:translate(-50%,-130%);opacity:0;pointer-events:none;
  display:flex;align-items:center;gap:8px;height:68px;box-sizing:border-box;padding:4px 20px;border-radius:34px;white-space:nowrap;
  max-width:calc(100% - 2 * (max(var(--mm), 200px) + 20px));overflow:hidden;
  background:linear-gradient(#fff6bf,#ffd43b);border:4px solid #fff;box-shadow:0 6px 18px rgba(0,0,0,.3);font-weight:900;color:#7a3b00;
  transition:transform .45s cubic-bezier(.2,1.5,.4,1),opacity .3s}
.ag-banner.ag-show{opacity:1;transform:translate(-50%,0)}
.ag-banner .ag-bstar{font-size:30px;line-height:1;flex:none}
.ag-banner .ag-bico{font-size:40px;line-height:1;flex:none;position:relative}
.ag-banner .ag-bico .ag-face{width:50px;height:50px;border-width:3px}
.ag-banner .ag-bico .ag-badge{font-size:18px}
.ag-banner small{font-size:18px;color:#1b2a4a;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ag-phone .ag-banner{height:54px;padding:3px 14px;gap:6px;max-width:calc(100% - 2 * (max(var(--mm), 175px) + 12px))}
.ag-phone .ag-banner .ag-bstar{font-size:22px}
.ag-phone .ag-banner .ag-bico{font-size:32px}
.ag-phone .ag-banner .ag-bico .ag-face{width:40px;height:40px}
.ag-phone .ag-banner small{font-size:14px}
.ag-pin{position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .4s;z-index:4;--s:80px}
.ag-pin.ag-show{opacity:1}
.ag-pin-drop{position:absolute;left:calc(var(--s) / -2);bottom:calc(var(--s) * .207);width:var(--s);height:var(--s);box-sizing:border-box;border-radius:50% 50% 50% 0;transform:rotate(-45deg);
  transform-origin:50% 50%;background:#ff922b;border:4px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;animation:ag-bob 1.4s ease-in-out infinite}
.ag-pin-face{width:72%;height:72%;transform:rotate(45deg);border-width:3px;border-color:#fff}
.ag-pin-house{position:absolute;right:-12%;top:-12%;width:42%;height:42%;transform:rotate(45deg);background:#fff;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.ag-pin-house svg{width:80%;height:80%}
@keyframes ag-bob{0%,100%{margin-bottom:0}50%{margin-bottom:8px}}
.ag-star-arrow{position:absolute;left:-24px;top:-24px;width:48px;height:48px;pointer-events:none;opacity:0;transition:opacity .3s;z-index:3;filter:drop-shadow(0 2px 4px rgba(0,0,0,.45))}
.ag-star-arrow.ag-show{opacity:1}
.ag-star-arrow svg{width:100%;height:100%;display:block;animation:ag-arrowpulse .9s ease-in-out infinite}
@keyframes ag-arrowpulse{50%{transform:translateX(7px) scale(1.15)}}
.ag-joy-up{position:absolute;left:50%;top:0;font-size:44px;opacity:0;pointer-events:none;transform:translate(-50%,10px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.4))}
.ag-joy-up.ag-show{animation:ag-joyup 1s ease-in-out 4}
@keyframes ag-joyup{0%{opacity:0;transform:translate(-50%,30px)}40%{opacity:1}100%{opacity:0;transform:translate(-50%,-40px)}}
.ag-mapbtn.ag-dim{opacity:.45}
/* mapa real pedido y todavía cargando: anillo girando */
.ag-mapbtn.ag-loading::before{content:"";position:absolute;inset:-5px;border-radius:50%;border:3px solid rgba(255,255,255,.25);border-top-color:#ffd43b;animation:ag-spin .9s linear infinite;pointer-events:none}
@keyframes ag-spin{to{transform:rotate(360deg)}}
.ag-confetti{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}

/* ---------- Botones de acción ---------- */
.ag-actions{position:absolute;right:calc(var(--sar) + 18px);bottom:calc(var(--sab) + 18px);width:var(--aw);height:var(--ah);pointer-events:none}
.ag-btn{position:absolute;pointer-events:auto;touch-action:none;border:0;padding:0;font:inherit;cursor:pointer;
  display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:50%;color:#fff;font-weight:900;
  text-shadow:0 2px 0 rgba(0,0,0,.25);transition:transform .08s,filter .08s;-webkit-tap-highlight-color:transparent}
.ag-btn .ag-ico{font-size:1.9em;line-height:1;text-shadow:none}
.ag-btn .ag-lbl{font-size:.72em;margin-top:2px;white-space:nowrap;opacity:.95}
.ag-btn .ag-ico-face{width:1.9em;height:1.9em;border-radius:50%;overflow:hidden;border:3px solid #fff;background:#fff;display:block}
.ag-btn .ag-ico-face img{width:100%;height:100%;object-fit:cover;display:block}
.ag-btn-main .ag-ico{font-size:2.4em}
.ag-btn.ag-pressed{transform:scale(.9);filter:brightness(1.15)}
.ag-btn-main{right:0;bottom:0;width:176px;height:176px;font-size:24px;
  background:radial-gradient(circle at 35% 30%,#ffb347,#ff6b00 60%,#d9480f);box-shadow:0 6px 0 #a63600,0 8px 18px rgba(0,0,0,.35);border:5px solid #fff}
.ag-btn-main.ag-fly{background:radial-gradient(circle at 35% 30%,#ff9ec7,#f06595 60%,#c2255c);box-shadow:0 6px 0 #8f1d45,0 8px 18px rgba(0,0,0,.35)}
.ag-btn-main.ag-busy{filter:saturate(.4) brightness(1.1);pointer-events:none}
.ag-btn-main.ag-pop{animation:ag-pop .55s cubic-bezier(.2,1.8,.4,1)}
.ag-btn-main .ag-key{position:absolute;top:-6px;left:-6px;width:32px;height:32px;border-radius:9px;background:#fff;color:#1b2a4a;font-size:17px;line-height:32px;text-shadow:none;box-shadow:0 2px 0 #9aa7c2}
.ag-touch .ag-btn-main .ag-key{display:none}
@keyframes ag-pop{0%{transform:scale(.8) rotate(-8deg)}50%{transform:scale(1.18) rotate(6deg)}100%{transform:scale(1) rotate(0)}}
@keyframes ag-pulse{0%,100%{box-shadow:0 6px 0 #a63600,0 8px 18px rgba(0,0,0,.35),0 0 0 0 rgba(255,146,43,.7)}60%{box-shadow:0 6px 0 #a63600,0 8px 18px rgba(0,0,0,.35),0 0 0 18px rgba(255,146,43,0)}}
.ag-btn-main.ag-hint{animation:ag-pulse 1.6s infinite}
.ag-spark{position:absolute;left:50%;top:50%;font-size:22px;pointer-events:none;animation:ag-spark .7s ease-out forwards}
@keyframes ag-spark{from{transform:translate(-50%,-50%) scale(.5);opacity:1}to{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(1.2);opacity:0}}
.ag-btn-small{width:104px;height:104px;font-size:16px;border:4px solid #fff}
.ag-btn-jump{right:184px;bottom:0;background:radial-gradient(circle at 35% 30%,#74c0fc,#1c7ed6 65%);box-shadow:0 5px 0 #0b4f94,0 6px 14px rgba(0,0,0,.3)}
.ag-btn-sprint{right:36px;bottom:186px;background:radial-gradient(circle at 35% 30%,#8ce99a,#2fb344 65%);box-shadow:0 5px 0 #1b7a2c,0 6px 14px rgba(0,0,0,.3)}
.ag-desktop .ag-btn-small{display:none}
.ag-desktop .ag-btn-main{width:120px;height:120px;font-size:18px}

/* ---------- Joystick ---------- */
.ag-joy{position:absolute;width:150px;height:150px;margin:-75px 0 0 -75px;border-radius:50%;pointer-events:none;
  background:radial-gradient(circle,rgba(255,255,255,.18),rgba(255,255,255,.38));border:4px solid rgba(255,255,255,.85);
  box-shadow:0 2px 12px rgba(0,0,0,.25);opacity:0;transition:opacity .2s}
.ag-joy.ag-ghost{opacity:.5;left:calc(var(--sal) + 130px);top:calc(100% - var(--sab) - 140px)}
.ag-phone .ag-joy.ag-ghost{left:calc(var(--sal) + 100px);top:calc(100% - var(--sab) - 110px)}
.ag-joy.ag-show{opacity:1}
.ag-joy-knob{position:absolute;left:50%;top:50%;width:68px;height:68px;margin:-34px 0 0 -34px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#fff,#dbe4ff);box-shadow:0 3px 8px rgba(0,0,0,.35);will-change:transform}
.ag-joy-hint{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:8px;color:#fff;font-weight:800;font-size:15px;
  text-shadow:0 1px 3px #000;white-space:nowrap}
.ag-joy.ag-show .ag-joy-hint{display:none}
.ag-desktop .ag-joy{display:none}
.ag-look-hint{position:absolute;right:calc(var(--sar) + var(--aw) + 40px);bottom:45%;color:#fff;font-weight:800;font-size:19px;
  text-shadow:0 1px 3px #000;transition:opacity 1s;text-align:center}
.ag-desktop .ag-look-hint{display:none}

/* ---------- Ayuda PC ---------- */
.ag-help{position:absolute;left:50%;bottom:calc(var(--sab) + 14px);transform:translateX(-50%);padding:8px 16px;border-radius:14px;
  background:rgba(27,42,74,.75);color:#fff;font-size:15px;font-weight:700;transition:opacity 1s;width:max-content;max-width:calc(100% - 2 * (var(--mm) + 40px));text-align:center;line-height:1.9}
.ag-help kbd{display:inline-block;min-width:24px;padding:1px 6px;border-radius:6px;background:#fff;color:#1b2a4a;font:inherit;font-weight:900;text-align:center;box-shadow:0 2px 0 #9aa7c2;margin:0 1px}
.ag-touch .ag-help{display:none}
@media (max-width:1000px){.ag-help .ag-hl{display:none}.ag-help{font-size:13px;line-height:1.8;padding:5px 10px;max-width:calc(100% - var(--mm) - var(--aw) - 90px)}.ag-help kbd{min-width:18px;padding:0 4px}}

/* ---------- Pantalla de inicio / carga ---------- */
.ag-start{position:absolute;inset:0;pointer-events:auto;touch-action:manipulation;overflow:auto;
  display:block;
  padding:calc(var(--sat) + 16px) calc(var(--sar) + 16px) calc(var(--sab) + 16px) calc(var(--sal) + 16px);
  background:radial-gradient(ellipse at 50% 120%,#9be15d 0 28%,transparent 28.5%),linear-gradient(#4fb3ff,#a5dcff 55%,#fff1c1);
  transition:opacity .6s,visibility .6s}
.ag-start.ag-hidden{opacity:0;visibility:hidden;pointer-events:none}
.ag-start-col{position:relative;min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(10px,2.5vh,24px)}
.ag-touch .ag-card-pc{display:none}
.ag-cloud{position:absolute;background:#fff;border-radius:999px;opacity:.85;animation:ag-cloud linear infinite}
.ag-cloud::before,.ag-cloud::after{content:"";position:absolute;background:#fff;border-radius:50%}
.ag-cloud::before{width:55%;height:160%;left:15%;bottom:20%}
.ag-cloud::after{width:40%;height:120%;right:12%;bottom:30%}
@keyframes ag-cloud{from{transform:translateX(-30vw)}to{transform:translateX(130vw)}}
.ag-title{position:relative;margin:0;text-align:center;font-weight:900;line-height:1.05;font-size:clamp(34px,7.5vw,76px);color:#fff;
  -webkit-text-stroke:2px #1b2a4a;paint-order:stroke fill;text-shadow:0 5px 0 #1b2a4a,0 8px 20px rgba(0,0,0,.3)}
.ag-title .ag-eagle{display:inline-block;animation:ag-soar 3s ease-in-out infinite}
@keyframes ag-soar{0%,100%{transform:translateY(0) rotate(-6deg)}50%{transform:translateY(-12px) rotate(6deg)}}
.ag-sub{position:relative;margin:0;font-size:clamp(14px,2vw,18px);font-weight:800;color:#1b2a4a;text-align:center}
.ag-hero{position:relative;display:flex;align-items:center;justify-content:center;gap:clamp(12px,3vw,32px)}
.ag-face-hero{width:clamp(80px,16vmin,130px);height:clamp(80px,16vmin,130px);border-width:6px;border-color:#fff;animation:ag-soar 3s ease-in-out infinite}
.ag-play{position:relative;width:clamp(130px,30vmin,210px);height:clamp(130px,30vmin,210px);border:8px solid #fff;border-radius:50%;padding:0;font:inherit;font-weight:900;color:#fff;cursor:pointer;
  display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 35% 30%,#8ce99a,#2fb344 65%);box-shadow:0 10px 0 #1b7a2c,0 14px 30px rgba(0,0,0,.3);touch-action:manipulation;
  animation:ag-breath 1.8s ease-in-out infinite}
.ag-play-ico{font-size:clamp(60px,14vmin,100px);line-height:1;margin-left:.12em;text-shadow:0 4px 0 #1b7a2c}
.ag-play:active{transform:translateY(6px);box-shadow:0 4px 0 #1b7a2c,0 6px 14px rgba(0,0,0,.3)}
.ag-play:disabled{animation:none;background:radial-gradient(circle at 35% 30%,#dbe4ff,#9aa7c2 70%);box-shadow:0 10px 0 #6b7a99;cursor:wait}
.ag-play:disabled .ag-play-ico{margin:0;text-shadow:none;animation:ag-spin 2s linear infinite}
@keyframes ag-spin{to{transform:rotate(360deg)}}
.ag-status{position:relative;font-size:14px;font-weight:700;color:#33415c;min-height:1.2em}
@keyframes ag-breath{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.ag-progress{position:relative;width:min(360px,70vw);height:14px;border-radius:7px;background:rgba(255,255,255,.6);overflow:hidden;border:2px solid #fff}
.ag-progress div{height:100%;width:30%;background:linear-gradient(90deg,#ffd43b,#ff922b);border-radius:7px;transition:width .4s}
.ag-progress.ag-indet div{animation:ag-indet 1.3s ease-in-out infinite}
@keyframes ag-indet{from{margin-left:-30%}to{margin-left:100%}}
.ag-ready .ag-progress{visibility:hidden}
.ag-howto{position:relative;max-width:min(640px,94vw);text-align:center}
.ag-howto summary{display:inline-block;cursor:pointer;font-size:14px;font-weight:800;color:#1b2a4a;background:rgba(255,255,255,.7);padding:6px 14px;border-radius:999px;list-style:none}
.ag-howto summary::-webkit-details-marker{display:none}
.ag-howto-cards{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;margin-top:10px;text-align:left}
.ag-card{background:rgba(255,255,255,.92);border-radius:20px;padding:10px 16px;box-shadow:0 4px 14px rgba(0,0,0,.18);min-width:230px}
.ag-card h3{margin:0 0 6px;font-size:16px;font-weight:900}
.ag-card p{margin:4px 0;font-size:14px;font-weight:700;display:flex;align-items:center;gap:8px}
.ag-card kbd{display:inline-block;min-width:24px;padding:1px 5px;border-radius:7px;background:#edf2ff;border:2px solid #9aa7c2;font:inherit;font-weight:900;text-align:center}
.ag-card .ag-i{font-size:20px;width:28px;text-align:center}
.ag-credit{position:relative;font-size:12px;color:#33415c;opacity:.85;text-align:center}
@media (max-height:420px){.ag-sub{display:none}.ag-title{font-size:clamp(26px,6vw,44px)}}
/* Celular (lado corto < 520px, clase puesta por JS) */
.ag-phone .ag-actions{right:calc(var(--sar) + 10px);bottom:calc(var(--sab) + 10px)}
.ag-phone .ag-btn-main{width:124px;height:124px;font-size:18px;border-width:4px}
.ag-phone .ag-btn-small{width:74px;height:74px;font-size:13px;border-width:3px}
.ag-phone .ag-btn-jump{right:130px}
.ag-phone .ag-btn-sprint{right:24px;bottom:132px}
.ag-phone .ag-joy{transform:scale(.82)}
.ag-phone .ag-look-hint{font-size:16px}
.ag-desktop.ag-phone .ag-btn-main{width:100px;height:100px;font-size:16px}
/* Pantallas muy bajas (apaisado < 330 px de alto): todo más compacto */
.ag-ui.ag-short{--mm:76px;--aw:170px;--ah:132px;--cw:min(200px,32vw)}
.ag-short .ag-compass{height:34px}
.ag-short .ag-btn-main{width:96px;height:96px;font-size:15px}
.ag-short .ag-btn-small{width:62px;height:62px;font-size:11px}
.ag-short .ag-btn-jump{right:102px;bottom:0}
.ag-short .ag-btn-sprint{right:102px;bottom:68px}
.ag-short .ag-btn-small .ag-lbl{display:none}
.ag-short .ag-joy{transform:scale(.7)}
.ag-short .ag-joy.ag-ghost{left:calc(var(--sal) + 90px);top:calc(100% - var(--sab) - 80px)}
.ag-short .ag-joy-hint{display:none}
.ag-touch.ag-short .ag-gauges{top:calc(var(--sat) + 8px + var(--mm) + 8px)}
.ag-touch.ag-short .ag-gauges div{font-size:12px;padding:1px 7px}
.ag-touch.ag-short .ag-minimap{top:calc(var(--sat) + 8px)}
.ag-touch.ag-short .ag-missions{top:calc(var(--sat) + 6px);width:min(150px,26vw);gap:4px}
.ag-short .ag-mcard{grid-template-columns:auto auto;padding:4px 6px;gap:2px 4px}
.ag-short .ag-mcard-visual{font-size:34px;width:42px;height:42px}
.ag-short .ag-mcard-visual .ag-face{width:42px;height:42px}
.ag-short .ag-has-face{font-size:34px}
.ag-short .ag-mcard-arrow{width:36px;height:36px}
.ag-short .ag-mcard-text{display:none}
.ag-short .ag-mcard-bar{height:7px}
.ag-short .ag-missions-toggle{font-size:13px;min-height:32px}
.ag-short .ag-sound,.ag-short .ag-mapbtn{width:30px;height:30px;font-size:13px}
.ag-touch.ag-short .ag-place{left:calc(var(--sal) + 150px)}
.ag-short .ag-look-hint{display:none}

/* Celular en vertical, si el adulto eligió "Jugar así igual": joystick + águila + aletear + mirar */
.ag-ui.ag-touch.ag-phone.ag-portrait{--mm:84px;--aw:140px;--ah:210px}
.ag-touch.ag-phone.ag-portrait .ag-compass{display:none}
.ag-touch.ag-phone.ag-portrait .ag-btn-sprint{display:none}
.ag-touch.ag-phone.ag-portrait .ag-btn-main{right:0;bottom:0}
.ag-touch.ag-phone.ag-portrait .ag-btn-jump{right:27px;bottom:134px;width:72px;height:72px}
.ag-touch.ag-phone.ag-portrait .ag-missions{width:min(170px,46vw)}
.ag-touch.ag-phone.ag-portrait .ag-joy.ag-ghost{left:calc(var(--sal) + 95px);top:calc(100% - var(--sab) - 125px)}
.ag-touch.ag-phone.ag-portrait .ag-look-hint{right:calc(var(--sar) + 16px);bottom:auto;top:45%}

.ag-phone:not(.ag-portrait) .ag-mcard-text{display:none}
/* celular apaisado (el dispositivo principal): tarjeta compacta para dejar ver la escena */
.ag-touch.ag-phone:not(.ag-portrait):not(.ag-short) .ag-missions{width:min(168px,26vw)}
.ag-touch.ag-phone:not(.ag-portrait):not(.ag-short) .ag-mcard-visual{font-size:40px;width:50px;height:50px}
.ag-touch.ag-phone:not(.ag-portrait):not(.ag-short) .ag-mcard-visual .ag-face{width:50px;height:50px}
.ag-touch.ag-phone:not(.ag-portrait):not(.ag-short) .ag-mcard-arrow{width:44px;height:44px}
.ag-touch.ag-phone:not(.ag-portrait):not(.ag-short) .ag-btn-sprint{right:130px;bottom:84px}
.ag-touch.ag-portrait .ag-look-hint{bottom:auto;top:38%}
.ag-ui.ag-touch.ag-portrait{--cw:max(150px,min(300px,calc(100vw - 2 * (var(--mm) + 70px))))}
/* Cartel "girá el teléfono": botón de salida */
.ag-rotate-stay{position:absolute;left:50%;bottom:calc(var(--sab) + 18px);transform:translateX(-50%);overflow:hidden;
  border:1px solid rgba(255,255,255,.5);border-radius:999px;padding:6px 14px;background:rgba(27,42,74,.25);color:rgba(255,255,255,.85);
  font:inherit;font-size:12px;font-weight:700;cursor:pointer;touch-action:none;-webkit-user-select:none;user-select:none}
.ag-rotate-stay::before{content:"";position:absolute;inset:0;background:rgba(255,255,255,.35);transform-origin:left;transform:scaleX(var(--p,0))}
.ag-rotate-stay span{position:relative}
/* Toque largo: anillo de progreso alrededor de ⭐ y 🔊 */
.ag-sound,.ag-mapbtn,.ag-missions-toggle{position:relative}
.ag-sound.ag-holding::after,.ag-mapbtn.ag-holding::after,.ag-missions-toggle.ag-holding::after{content:"";position:absolute;inset:-7px;border-radius:999px;pointer-events:none;
  background:conic-gradient(#ffd43b calc(var(--p,0) * 1turn),rgba(255,255,255,.25) 0);
  -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 5px),#000 calc(100% - 4px));mask:radial-gradient(farthest-side,transparent calc(100% - 5px),#000 calc(100% - 4px))}
.ag-missions-toggle.ag-holding::after{border-radius:999px;-webkit-mask:none;mask:none;inset:auto 6px -7px 6px;height:5px;
  background:linear-gradient(90deg,#ffd43b calc(var(--p,0) * 100%),rgba(255,255,255,.4) 0)}

/* Tutorial sin texto: mano animada */
.ag-tuto{position:absolute;z-index:4;width:0;height:0;pointer-events:none;display:none}
.ag-tuto.ag-show{display:block}
.ag-tuto-hand{position:absolute;left:-14px;top:-6px;font-size:84px;line-height:1;filter:drop-shadow(0 0 4px #fff) drop-shadow(0 0 4px #fff) drop-shadow(0 5px 6px rgba(0,0,0,.5))}
.ag-phone .ag-tuto-hand{font-size:56px}
.ag-tuto-move .ag-tuto-hand{animation:ag-drag 1.6s ease-in-out infinite}
.ag-tuto-eagle .ag-tuto-hand{animation:ag-tap 1s ease-in-out infinite}
@keyframes ag-drag{0%{transform:translate(0,10px);opacity:0}15%{opacity:1}60%{transform:translate(0,-55px);opacity:1}85%,100%{transform:translate(0,-55px);opacity:0}}
@keyframes ag-tap{0%,100%{transform:translate(0,14px) scale(1)}50%{transform:translate(0,0) scale(.85)}}
@media (prefers-reduced-motion:reduce){.ag-ui *{animation:none!important;transition:none!important}}
`;
