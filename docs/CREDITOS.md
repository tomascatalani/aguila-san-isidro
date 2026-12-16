# Créditos

## Personajes
- Cuerpos, pelo y animaciones de los personajes: generados por código (`src/characters/humanoid.ts`), sin assets externos.
- Detección de caras (pipeline offline `scripts/faces/`): MediaPipe FaceLandmarker (Apache 2.0), OpenCV (Apache 2.0).
  El modelo se descarga al usarlo; no se incluye en el repo.
- Caras: fotos de la familia, procesadas localmente (las originales nunca se suben).

## Jugador
- `public/models/Stork.glb` — modelo "Stork" de los ejemplos de three.js (https://threejs.org/examples/models/gltf/Stork.glb), creado por mirada.com para "ro.me", distribuido con three.js bajo licencia MIT. Se recolorea y reproporciona en tiempo de ejecución como águila (src/player/eagle.ts).
- Sonidos del jugador: sintetizados con WebAudio en el navegador (sin archivos).
