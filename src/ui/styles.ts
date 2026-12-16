// Estilos de la interfaz (inyectados una sola vez). Prefijo "ag-" para no chocar con nada.
export const CSS = /* css */ `
.ag-ui{position:absolute;inset:0;pointer-events:none;color:#1b2a4a;
  font-family:ui-rounded,"SF Pro Rounded","Nunito","Varela Round","Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif;
  -webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;
  --sat:env(safe-area-inset-top,0px);--sar:env(safe-area-inset-right,0px);--sab:env(safe-area-inset-bottom,0px);--sal:env(safe-area-inset-left,0px);}
.ag-ui *{box-sizing:border-box}
.ag-layer{position:absolute;inset:0;pointer-events:auto;touch-action:none;cursor:grab}
.ag-ui.ag-locked .ag-layer{cursor:none}
.ag-hud{position:absolute;inset:0;pointer-events:none;transition:opacity .4s}
.ag-ui.ag-menu .ag-hud{opacity:0}
.ag-ui.ag-menu .ag-layer{pointer-events:none}

/* Variables de layout: --mm minimapa, --aw/--ah zona de botones, --cw brújula */
.ag-ui{--mm:170px;--aw:130px;--ah:130px;--cw:min(360px,46vw)}
.ag-ui.ag-touch{--mm:128px;--aw:250px;--ah:230px}
.ag-ui.ag-touch.ag-phone{--mm:96px;--aw:200px;--ah:190px;--cw:min(240px,38vw)}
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
.ag-compass-target{position:absolute;top:50%;left:50%;font-size:22px;transform:translate(-50%,-50%);transition:opacity .3s;filter:drop-shadow(0 1px 1px #fff)}

/* ---------- Lugar cercano (2 renglones: "Estás cerca de" + nombre) ---------- */
.ag-place{position:absolute;display:flex;justify-content:center;opacity:0;transition:opacity .8s,transform .8s;transform:translateY(-8px);
  left:calc(var(--sal) + min(300px,40vw) + 30px);right:calc(var(--sar) + min(300px,40vw) + 30px);top:calc(var(--sat) + 66px)}
.ag-place.ag-show{opacity:1;transform:none}
.ag-place-pill{display:flex;flex-direction:column;align-items:center;padding:6px 20px;border-radius:20px;background:rgba(27,42,74,.86);color:#fff;
  text-align:center;max-width:100%;line-height:1.15}
.ag-place small{display:block;font-size:14px;font-weight:700;opacity:.9}
.ag-place b{display:block;color:#ffd43b;font-size:clamp(17px,2.4vw,22px);font-weight:900;overflow-wrap:anywhere}
.ag-touch .ag-place{top:auto;bottom:calc(var(--sab) + 12px);left:calc(var(--sal) + 225px);right:calc(var(--sar) + var(--aw) + 26px);transform:translateY(8px)}
.ag-touch.ag-phone .ag-place{left:calc(var(--sal) + 180px)}
.ag-touch.ag-phone .ag-place b{font-size:15px}
.ag-touch.ag-phone .ag-place small{font-size:12px}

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

/* ---------- Misiones ---------- */
.ag-missions{position:absolute;right:calc(var(--sar) + 12px);top:calc(var(--sat) + 10px);pointer-events:none;
  display:flex;flex-direction:column;align-items:flex-end;gap:8px;width:min(300px,40vw)}
.ag-touch.ag-phone .ag-missions{width:min(230px,36vw);gap:6px}
.ag-missions-toggle{pointer-events:auto;border:3px solid #ffd43b;border-radius:999px;padding:6px 16px;font:inherit;font-weight:900;font-size:19px;color:#fff;
  background:#1b2a4a;box-shadow:0 4px 10px rgba(0,0,0,.25);cursor:pointer;touch-action:manipulation;min-height:46px;white-space:nowrap}
.ag-phone .ag-missions-toggle{font-size:16px;min-height:38px;padding:3px 12px}
.ag-mcard{pointer-events:auto;position:relative;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:4px 10px;width:100%;
  padding:8px 12px 10px;border:3px solid #fff;border-radius:18px;background:rgba(255,255,255,.94);box-shadow:0 3px 10px rgba(0,0,0,.25);
  font:inherit;color:#d9480f;text-align:left;cursor:pointer;touch-action:manipulation}
.ag-mcard.ag-new{animation:ag-pop .6s cubic-bezier(.2,1.8,.4,1)}
.ag-mcard-icon{font-size:34px;line-height:1}
.ag-mcard-text{font-size:16px;font-weight:900;line-height:1.15}
.ag-mcard-arrow{width:40px;height:40px;display:block;transition:transform .15s linear}
.ag-mcard-arrow svg{width:100%;height:100%;display:block}
.ag-mcard-bar{grid-column:1/-1;height:12px;border-radius:6px;background:#e7ecf7;overflow:hidden;box-shadow:inset 0 1px 2px rgba(0,0,0,.15)}
.ag-mcard-bar i{display:block;height:100%;width:4%;border-radius:6px;background:linear-gradient(90deg,#ffd43b,#2fb344);transition:width .3s}
.ag-phone .ag-mcard{padding:5px 8px 7px;gap:3px 6px;border-radius:14px}
.ag-phone .ag-mcard-icon{font-size:26px}
.ag-phone .ag-mcard-text{font-size:13px}
.ag-phone .ag-mcard-arrow{width:30px;height:30px}
.ag-phone .ag-mcard-bar{height:9px}
/* Lista completa: hoja centrada; se cierra tocando afuera */
.ag-msheet{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;touch-action:none;
  background:rgba(27,42,74,.45);padding:calc(var(--sat) + 12px) calc(var(--sar) + 12px) calc(var(--sab) + 12px) calc(var(--sal) + 12px)}
.ag-msheet.ag-show{display:flex}
.ag-msheet-panel{position:relative;width:min(460px,100%);max-height:100%;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;
  background:#fff;border-radius:22px;padding:12px 16px 14px;box-shadow:0 10px 30px rgba(0,0,0,.35);animation:ag-pop .4s cubic-bezier(.2,1.6,.4,1)}
.ag-msheet-panel h2{margin:2px 50px 8px 4px;font-size:24px;font-weight:900}
.ag-msheet-close{position:absolute;top:8px;right:8px;width:48px;height:48px;border-radius:50%;border:0;background:#e03131;color:#fff;font:inherit;font-size:22px;font-weight:900;cursor:pointer;touch-action:manipulation}
.ag-msheet ul{list-style:none;margin:0;padding:0}
.ag-msheet li{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:800;padding:7px 2px;line-height:1.2;border-top:1px solid #edf0f7}
.ag-msheet li .ag-micon{font-size:30px;flex:0 0 36px;text-align:center}
.ag-msheet li .ag-check{flex:0 0 32px;height:32px;border-radius:50%;border:3px solid #9aa7c2;display:flex;align-items:center;justify-content:center;
  font-size:18px;color:#fff;background:#fff}
.ag-msheet li.ag-done{color:#5c6b8a}
.ag-msheet li.ag-done .ag-check{background:#2fb344;border-color:#2fb344}
.ag-msheet li.ag-current{color:#d9480f}
.ag-msheet li.ag-current .ag-check{border-color:#ff922b}
.ag-phone .ag-msheet li{font-size:15px;padding:4px 2px}
.ag-phone .ag-msheet li .ag-micon{font-size:24px}

/* ---------- Cartel "girá el teléfono" ---------- */
.ag-rotate{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:24px;pointer-events:auto;touch-action:none;
  background:linear-gradient(#4fb3ff,#a5dcff);color:#fff;text-align:center;padding:24px}
.ag-blocked:not(.ag-menu) .ag-rotate{display:flex}
.ag-rotate-phone{font-size:110px;line-height:1;animation:ag-turn 2.2s ease-in-out infinite}
@keyframes ag-turn{0%,20%{transform:rotate(0)}50%,80%{transform:rotate(-90deg)}100%{transform:rotate(0)}}
.ag-rotate-txt{font-size:32px;font-weight:900;-webkit-text-stroke:1.5px #1b2a4a;paint-order:stroke fill;text-shadow:0 4px 0 #1b2a4a}

/* ---------- Banner de logro ---------- */
.ag-banner{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%) scale(.4);opacity:0;
  padding:16px 30px;border-radius:26px;background:linear-gradient(#fff6bf,#ffd43b);border:5px solid #fff;
  box-shadow:0 8px 30px rgba(0,0,0,.35);font-weight:900;font-size:clamp(22px,4vw,38px);text-align:center;color:#7a3b00;transition:all .45s cubic-bezier(.2,1.6,.4,1)}
.ag-banner.ag-show{opacity:1;transform:translate(-50%,-50%) scale(1)}
.ag-banner small{display:block;font-size:.55em;color:#1b2a4a;margin-top:4px}
.ag-confetti{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}

/* ---------- Botones de acción ---------- */
.ag-actions{position:absolute;right:calc(var(--sar) + 18px);bottom:calc(var(--sab) + 18px);width:250px;height:230px;pointer-events:none}
.ag-btn{position:absolute;pointer-events:auto;touch-action:none;border:0;padding:0;font:inherit;cursor:pointer;
  display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:50%;color:#fff;font-weight:900;
  text-shadow:0 2px 0 rgba(0,0,0,.25);transition:transform .08s,filter .08s;-webkit-tap-highlight-color:transparent}
.ag-btn .ag-ico{font-size:1.9em;line-height:1;text-shadow:none}
.ag-btn .ag-lbl{font-size:.8em;margin-top:2px;white-space:nowrap}
.ag-btn.ag-pressed{transform:scale(.9);filter:brightness(1.15)}
.ag-btn-main{right:0;bottom:0;width:150px;height:150px;font-size:22px;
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
.ag-btn-small{width:92px;height:92px;font-size:16px;border:4px solid #fff}
.ag-btn-jump{right:150px;bottom:0;background:radial-gradient(circle at 35% 30%,#74c0fc,#1c7ed6 65%);box-shadow:0 5px 0 #0b4f94,0 6px 14px rgba(0,0,0,.3)}
.ag-btn-sprint{right:28px;bottom:160px;background:radial-gradient(circle at 35% 30%,#8ce99a,#2fb344 65%);box-shadow:0 5px 0 #1b7a2c,0 6px 14px rgba(0,0,0,.3)}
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
.ag-sub{position:relative;margin:0;font-size:clamp(17px,2.6vw,24px);font-weight:800;color:#1b2a4a;text-align:center}
.ag-play{position:relative;border:6px solid #fff;border-radius:999px;padding:14px 60px;font:inherit;font-weight:900;font-size:clamp(28px,5vw,44px);color:#fff;cursor:pointer;
  background:linear-gradient(#69db7c,#2fb344);box-shadow:0 8px 0 #1b7a2c,0 12px 26px rgba(0,0,0,.3);text-shadow:0 3px 0 #1b7a2c;touch-action:manipulation;
  animation:ag-breath 1.8s ease-in-out infinite}
.ag-play:active{transform:translateY(5px);box-shadow:0 3px 0 #1b7a2c,0 6px 14px rgba(0,0,0,.3)}
.ag-play:disabled{animation:none;background:linear-gradient(#c5d0e6,#9aa7c2);box-shadow:0 8px 0 #6b7a99;text-shadow:none;cursor:wait;font-size:clamp(20px,3.4vw,28px);padding:16px 36px}
@keyframes ag-breath{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.ag-progress{position:relative;width:min(360px,70vw);height:14px;border-radius:7px;background:rgba(255,255,255,.6);overflow:hidden;border:2px solid #fff}
.ag-progress div{height:100%;width:30%;background:linear-gradient(90deg,#ffd43b,#ff922b);border-radius:7px;transition:width .4s}
.ag-progress.ag-indet div{animation:ag-indet 1.3s ease-in-out infinite}
@keyframes ag-indet{from{margin-left:-30%}to{margin-left:100%}}
.ag-ready .ag-progress{visibility:hidden}
.ag-howto{position:relative;display:flex;gap:14px;flex-wrap:wrap;justify-content:center}
.ag-card{background:rgba(255,255,255,.92);border-radius:20px;padding:12px 18px;box-shadow:0 4px 14px rgba(0,0,0,.18);min-width:250px}
.ag-card h3{margin:0 0 6px;font-size:19px;font-weight:900}
.ag-card p{margin:5px 0;font-size:16px;font-weight:700;display:flex;align-items:center;gap:8px}
.ag-card kbd{display:inline-block;min-width:26px;padding:2px 6px;border-radius:7px;background:#edf2ff;border:2px solid #9aa7c2;font:inherit;font-weight:900;text-align:center}
.ag-card .ag-i{font-size:22px;width:30px;text-align:center}
.ag-credit{position:relative;font-size:12px;color:#33415c;opacity:.85;text-align:center}
@media (max-height:520px){.ag-howto{display:none}}
/* Celular (lado corto < 520px, clase puesta por JS) */
.ag-phone .ag-actions{width:200px;height:190px;right:calc(var(--sar) + 10px);bottom:calc(var(--sab) + 10px)}
.ag-phone .ag-btn-main{width:116px;height:116px;font-size:18px;border-width:4px}
.ag-phone .ag-btn-small{width:74px;height:74px;font-size:13px;border-width:3px}
.ag-phone .ag-btn-jump{right:118px}
.ag-phone .ag-btn-sprint{right:20px;bottom:124px}
.ag-phone .ag-joy{transform:scale(.82)}
.ag-phone .ag-banner{top:45%}
.ag-phone .ag-look-hint{font-size:16px}
.ag-desktop.ag-phone .ag-btn-main{width:100px;height:100px;font-size:16px}
@media (prefers-reduced-motion:reduce){.ag-ui *{animation:none!important;transition:none!important}}
`;
