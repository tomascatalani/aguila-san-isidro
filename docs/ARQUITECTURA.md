# Águila de San Isidro — arquitectura

Juego web (Vite + TypeScript + three.js). Una nena corre por San Isidro (localidad), mira 360°, toca un botón y se transforma en águila para volar. Por la ciudad andan personajes con caras reales de la familia.

Requisitos: gratis (sin servicios pagos), funciona en navegador de PC y tablet, carga razonable.

## Módulos y dueños (cada agente toca SOLO su carpeta)
| Carpeta | Dueño | Exporta |
|---|---|---|
| `src/core/` | Director | contratos (`types.ts`), coordenadas (`geo.ts`), personajes (`config.ts`) |
| `src/world/` + `scripts/` (datos) + `public/data/` | Agente Mundo | `createWorld(): WorldApi` |
| `src/player/` | Agente Jugador | `createPlayer(): PlayerApi` |
| `src/characters/` + `public/faces/` | Agente Personajes | `createCharacters(): CharactersApi` y `buildHumanoid(def)` |
| `src/ui/` | Agente Interfaz | `createUi(): UiApi` |

`src/main.ts` es del Director. Si necesitás un cambio en `core/` o `main.ts`, describilo en tu reporte final; no lo hagas.

## Convenciones
- Metros. Origen = Catedral de San Isidro. +X este, -Z norte, +Y arriba. Usar `latLonToLocal` de `core/geo.ts`.
- Límite jugable `BOUNDS` en `core/geo.ts`.
- Assets externos: solo licencias libres (CC0, MIT, CC-BY con atribución en `docs/CREDITOS.md`). Nada que requiera cuenta paga.
- Datos de mapa: OpenStreetMap (ODbL, atribución visible en pantalla), imágenes satelitales ESRI World Imagery (atribución), elevación AWS Terrain Tiles (terrarium).
- Opcional: si `VITE_CESIUM_ION_TOKEN` está seteado, el mundo puede cargar Google Photorealistic 3D Tiles vía Cesium ion (gratis) con `3d-tiles-renderer`. Sin token todo debe funcionar igual.
- Fotos originales de personas: carpeta `fotos-originales/` (en .gitignore, nunca se suben). Al repo solo van caras recortadas en `public/faces/<id>.png`.
- `npm run build` tiene que pasar antes de terminar.
