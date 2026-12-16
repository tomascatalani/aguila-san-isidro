# El Águila de San Isidro

Juego web familiar: Almendrita corre por San Isidro, mira 360° y se transforma en águila para volar.

- Desarrollo: `npm install` y `npm run dev`.
- Build: `npm run build` (genera `dist/`).
- Publicación: Cloudflare Workers compila `main` con `npm run build` y publica con `npx wrangler deploy` (ver `wrangler.jsonc`). Variable de build opcional: `VITE_CESIUM_ION_TOKEN` (mapa 3D fotorrealista en vuelo).
- Arquitectura y módulos: `docs/ARQUITECTURA.md`. Créditos: `docs/CREDITOS.md`.
- Parámetros útiles: `?tiles=osm|hybrid|google`, `?q=low|high`, `?sat=0`, `?debug`.
