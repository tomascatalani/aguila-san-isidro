# Créditos y licencias de datos (mundo)

- **Mapa (calles, edificios, árboles, agua, vías, direcciones)**: © OpenStreetMap contributors, licencia ODbL 1.0 — https://www.openstreetmap.org/copyright. Datos horneados en `public/data/` con `scripts/fetch-osm.mjs` (API 0.6 de OSM). Las casas, piletas y árboles que completan manzanas sin datos son procedurales (inventados, no reales).
- **Imágenes satelitales**: Esri World Imagery (Esri, Maxar, Earthstar Geographics y la comunidad GIS). Cargadas en tiempo de ejecución, no se guardan en el repo. Atribución visible en pantalla.
- **Elevación**: AWS Terrain Tiles (formato terrarium, Mapzen/Amazon; fuentes SRTM, GMTED, ETOPO1 y otras). Horneada a `public/data/height.bin`.
- **Teselas fotorrealistas (opcional)**: Google Photorealistic 3D Tiles vía Cesium ion (asset 2275207), solo si hay `VITE_CESIUM_ION_TOKEN`. Atribuciones de Google y de los proveedores se muestran en pantalla mientras están visibles.
- **Decodificador Draco** (`public/data/draco/`): Google, licencia Apache 2.0 (copiado de `three/examples/jsm/libs/draco`).
- **Software**: three.js (MIT), 3d-tiles-renderer (Apache 2.0).
- Texturas de fachadas, techos, calles, agua y follaje: procedurales (canvas), sin assets externos.
