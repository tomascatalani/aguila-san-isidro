import * as THREE from 'three';
import type { GameContext, InputState } from './core/types';
import { createWorld } from './world';
import { createPlayer } from './player';
import { createCharacters, buildHumanoid, getNpcPositions } from './characters';
import { createUi } from './ui';

async function main() {
  const app = document.getElementById('app')!;
  const uiRoot = document.getElementById('ui')!;
  // iPadOS se presenta como Macintosh: detectar táctil por maxTouchPoints. ?q=high|low fuerza la calidad.
  const qParam = new URLSearchParams(location.search).get('q');
  const isTouchDevice = /Mobi|Android|iPad|iPhone|Tablet/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  const quality: 'low' | 'high' = qParam === 'high' || qParam === 'low' ? qParam : isTouchDevice ? 'low' : 'high';

  const renderer = new THREE.WebGLRenderer({ antialias: quality === 'high', logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 2 : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = quality === 'high';
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 20000);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const input: InputState = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, jump: false, sprint: false, transform: false };
  const ctx = { scene, camera, renderer, input, uiRoot, quality } as GameContext;
  ctx.buildHumanoid = buildHumanoid;
  ctx.npcPositions = getNpcPositions;
  ctx.world = createWorld();
  ctx.player = createPlayer();
  const characters = createCharacters();
  const ui = createUi();

  await ctx.world.init(ctx);
  await ctx.player.init(ctx);
  await characters.init(ctx);
  await ui.init(ctx);

  // Gancho de depuración para pruebas automáticas: solo con ?debug en la URL.
  if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __game: GameContext }).__game = ctx;

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    ui.update(dt);           // lee dispositivos -> input
    ctx.player.update(dt);   // consume input, mueve jugador y cámara
    ctx.world.update(dt, ctx.player.position);
    characters.update(dt);
    renderer.render(scene, camera);
  });
}

main().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;top:0;left:0;color:#fff;background:#000a;padding:1em">${String(e)}</pre>`);
});
