# Créditos

## Personajes
- Cuerpos, pelo y animaciones de los personajes: generados por código (`src/characters/humanoid.ts`), sin assets externos.
- Detección de caras (pipeline offline `scripts/faces/`): MediaPipe FaceLandmarker (Apache 2.0), OpenCV (Apache 2.0).
  El modelo se descarga al usarlo; no se incluye en el repo.
- Caras: fotos de la familia, procesadas localmente (las originales nunca se suben).
- Cabezas 3D de la familia (`public/faces/<id>.head.json/.jpg`, `scripts/faces/cabezas_3d.py`): relieve de la cara con los
  puntos 3D de MediaPipe FaceLandmarker y la topología de triángulos del FaceMesh de MediaPipe (Apache 2.0); cráneo,
  orejas, pelo y barba generados por código (`src/characters/head3d.ts`).

## Jugador
- `public/models/Stork.glb` — modelo "Stork" de los ejemplos de three.js (https://threejs.org/examples/models/gltf/Stork.glb), creado por mirada.com para "ro.me", distribuido con three.js bajo licencia MIT. Se recolorea y reproporciona en tiempo de ejecución como águila (src/player/eagle.ts).
- Sonidos del jugador: sintetizados con WebAudio en el navegador (sin archivos).

## Mundo
- **Mapa (calles, edificios, árboles, agua, vías, direcciones)**: © OpenStreetMap contributors, licencia ODbL 1.0 — https://www.openstreetmap.org/copyright. Datos horneados en `public/data/` con `scripts/fetch-osm.mjs` (API 0.6 de OSM). Las casas, piletas y árboles que completan manzanas sin datos son procedurales (inventados, no reales).
- **Imágenes satelitales**: Esri World Imagery (Esri, Maxar, Earthstar Geographics y la comunidad GIS). Cargadas en tiempo de ejecución, no se guardan en el repo. Atribución visible en pantalla.
- **Elevación**: AWS Terrain Tiles (formato terrarium, Mapzen/Amazon; fuentes SRTM, GMTED, ETOPO1 y otras). Horneada a `public/data/height.bin`.
- **Teselas fotorrealistas (opcional)**: Google Photorealistic 3D Tiles vía Cesium ion (asset 2275207), solo si hay `VITE_CESIUM_ION_TOKEN`. Atribuciones de Google y de los proveedores se muestran en pantalla mientras están visibles.
- **Decodificador Draco** (`public/data/draco/`): Google, licencia Apache 2.0 (copiado de `three/examples/jsm/libs/draco`).
- **Software**: three.js (MIT), 3d-tiles-renderer (Apache 2.0).
- **Suelo "maqueta" sin red** (`public/data/ground/*.png`): pintado por `scripts/landcover.mjs` solo con datos OSM y la elevación horneada (sin imágenes de terceros). Se usa si el satélite no responde en 4 s, con `VITE_OFFLINE=1` o `?sat=0`; en ese modo no se hace ningún pedido externo y la atribución en pantalla es solo "© OpenStreetMap contributors" (la elevación horneada de AWS Terrain Tiles se acredita acá).
- Texturas de fachadas, techos, calles, agua y follaje: procedurales (canvas), sin assets externos.
