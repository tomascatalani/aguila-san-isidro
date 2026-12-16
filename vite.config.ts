import { defineConfig } from 'vite';
// base relativo: el build anda servido desde cualquier carpeta (Pages, Netlify, artifact).
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 4000 } });
