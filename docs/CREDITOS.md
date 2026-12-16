# Créditos

## Personajes
- Modelo humanoide `public/models/characters/xbot.glb` (con animaciones idle/walk/run): "Xbot" de los ejemplos de
  three.js (https://github.com/mrdoob/three.js, `examples/models/gltf/Xbot.glb`), licencia MIT del repositorio
  (personaje/animaciones originales de Mixamo). Recoloreado por zonas, cabeza y pelo propios generados por código.
- Detección de caras (pipeline offline `scripts/faces/`): MediaPipe FaceLandmarker (Apache 2.0), OpenCV (Apache 2.0).
  El modelo se descarga al usarlo; no se incluye en el repo.
- Caras: fotos de la familia, procesadas localmente (originales nunca se suben).

# Créditos de assets

## Jugador
- `public/models/Stork.glb` — modelo "Stork" de los ejemplos de three.js (https://threejs.org/examples/models/gltf/Stork.glb), creado por mirada.com para "ro.me", distribuido con three.js bajo licencia MIT. Se recolorea y reproporciona en tiempo de ejecución como águila (src/player/eagle.ts).
- Sonidos del jugador: sintetizados con WebAudio en el navegador (sin archivos).
