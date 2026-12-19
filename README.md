# El Águila de San Isidro

Juego web familiar: Almendrita (4 años) corre por San Isidro, mira 360° y se transforma en águila para volar sobre su barrio, juntar estrellas y encontrar a su familia.

Publicado en Cloudflare Workers: cada push a `main` compila (`npm run build`) y publica (`npx wrangler deploy`, ver `wrangler.jsonc`). Variable de build: `VITE_CESIUM_ION_TOKEN` (mapa real de Google vía Cesium ion; sin ella el juego usa el mapa dibujado).

## Desarrollo
- `npm install`, `npm run dev` (crear `.env.local` con `VITE_CESIUM_ION_TOKEN=...` para el mapa real), `npm run build`.
- Documentación: `docs/ARQUITECTURA.md` (módulos, contratos, cómo sumar personajes y misiones), `docs/CREDITOS.md`, `scripts/faces/README.md` (caras y cabezas 3D).

## Controles
- Celular (apaisado): joystick a la izquierda (a fondo corre / en vuelo acelera), botón naranja Águila / rosa Volver, Saltar/Aletear, Correr/Picada. Botones de sonido y de mapa: mantener apretado.
- PC: W/S avanzar y retroceder, A/D paso al costado, flechas ←/→ o mouse girar la vista, Espacio saltar/aletear, Shift correr/picada, E águila/volver, M cambiar el mapa a pie (real ↔ dibujado).

## Opciones por URL
- `?tiles=osm` mapa dibujado siempre · `?tiles=google` mapa real siempre · sin parámetro: real en PC, dibujado en celular (en vuelo siempre real cuando está disponible).
- `?q=low|high` fuerza la calidad · `?sat=0` sin foto satelital · `?debug` panel de diagnóstico y `window.__game` · `?uidebug` ganchos de prueba de la interfaz.

## Verificaciones
- `node scripts/check-solidos.cjs`: lo que bloquea se ve y lo que se ve bloquea (mapa dibujado).
- `node scripts/check-real.cjs`: en el mapa real la nena nunca queda bajo el suelo visible (usa `HTTPS_PROXY`).
