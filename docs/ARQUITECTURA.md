# Águila de San Isidro — arquitectura

Juego web (Vite + TypeScript + three.js). Una nena corre por San Isidro (localidad), mira 360°, toca un botón y se transforma en águila para volar. Por la ciudad andan personajes con caras reales de la familia.

Requisitos: gratis (sin servicios pagos), funciona en navegador de PC (teclado) y celular apaisado (táctil), carga razonable. La jugadora tiene 4 años y no lee: todo lo necesario para jugar va con íconos, caras, colores y voz.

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
- Metros. El origen local NO es la Catedral (queda cerca de la estación): ubicar todo por `world.landmarks`. Alturas relativas (y=0 en Plaza Mitre; río ≈ -23). +X este, -Z norte, +Y arriba. Usar `latLonToLocal` de `core/geo.ts`.
- Límite jugable `BOUNDS` en `core/geo.ts`.
- Assets externos: solo licencias libres (CC0, MIT, CC-BY con atribución en `docs/CREDITOS.md`). Nada que requiera cuenta paga.
- Datos de mapa: OpenStreetMap (ODbL, atribución visible en pantalla), imágenes satelitales ESRI World Imagery (atribución), elevación AWS Terrain Tiles (terrarium).
- Opcional: si `VITE_CESIUM_ION_TOKEN` está seteado, el mundo puede cargar Google Photorealistic 3D Tiles vía Cesium ion (gratis) con `3d-tiles-renderer`. Sin token todo debe funcionar igual.
- Fotos originales de personas: carpeta `fotos-originales/` (en .gitignore, nunca se suben). Al repo solo van caras recortadas en `public/faces/<id>.png`.
- `npm run build` tiene que pasar antes de terminar.

## Estado actual (prototipo)
- **Mapa**: dos estilos. *Dibujado* (propio: OSM horneado en `public/data`, casas procedurales, Catedral, plaza, río, trenes, globos) y *real* (Google Photorealistic 3D Tiles vía Cesium ion). En vuelo siempre real si está disponible; a pie real por defecto en PC y dibujado en celular; `world.setMapStyle('real'|'dibujado')` lo cambia en caliente (botón 🌍/🗺️, tecla M). En real, suelo y choques salen de la malla de Google (`src/world/gcollide.ts`, BVH + caché + red de seguridad).
- **Consultas del mundo** (`WorldApi`): `groundHeight`, `surfaceHeight`, `isBlocked`, y opcionales `lowObstacleHeight`, `isWater`, `waterLevel`, `mapStyle`, `realAvailable`, `setMapStyle`. Regla: lo visible y lo sólido coinciden siempre.
- **Contexto compartido** (`GameContext`): `buildHumanoid`, `npcPositions`, `focusOn(x,z,seg)` (cámara encuadra un punto), `say(texto)` (voz).
- **Personajes**: cuerpo procedural estilizado + cabeza 3D por persona generada desde fotos (`scripts/faces/cabezas_3d.py` → `public/faces/<id>.head.json|.head.jpg`; retrato redondo `public/faces/<id>.png` para la interfaz).
- **Misiones** (`src/ui/missions.ts`): águila → volar alto → casa de mamá → mamá → Hipódromo → casa de papá → papá → río → Catedral → casa de Barbara → Barbara; después modo libre infinito. Estrellas para juntar en `src/ui/stars.ts`.

## Cómo sumar un personaje de la familia
1. Fotos (5–10, de frente, buena luz) en `fotos-originales/<id>/` (carpeta ignorada por git; nunca se suben).
2. `python3 scripts/faces/procesar_caras.py --ids <id>` (retrato) y `python3 scripts/faces/cabezas_3d.py --input fotos-originales --ids <id> --preview <carpeta>` (cabeza 3D). Mirar el resultado; elegir foto con `--foto`.
3. Agregarlo a `CHARACTERS` en `src/core/config.ts` (id, nombre, `label`, altura, ropa, `home` si tiene casa) y su pelo/estilo en `src/characters/styles.ts` y `HAIR` de `src/characters/head3d.ts`.
4. Si tiene casa: sumar la dirección a `HOMES` (solo se usa al hornear; no viaja en el bundle), fijar sus coordenadas y volumen en el horneado (`scripts/fetch-osm.mjs`, `HOME_SPECS` en `src/world/landmarks.ts`) y rehornear con `node scripts/fetch-osm.mjs --offline`.
5. Misiones: agregarlas en `src/ui/missions.ts` (buscar persona / ir a su casa) y su letra y color para el minimapa.

## Privacidad
- El sitio es público para quien tenga el link (sin indexar: `robots.txt` y `noindex`). Se puede restringir por mail con Cloudflare Access.
- El bundle no contiene calles ni números de las casas, solo coordenadas. Las fotos originales no salen de la máquina donde se procesan.
