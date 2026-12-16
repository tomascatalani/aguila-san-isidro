// Caras reales de la familia (public/faces/<id>.png). Si falta la foto, se usa un emoji.
const cache = new Map<string, HTMLImageElement>();

export const faceUrl = (id: string) => `${import.meta.env.BASE_URL}faces/${id}.png`;

/** Imagen compartida (para dibujar en canvas). `complete && naturalWidth` indica que cargó. */
export function faceImg(id: string): HTMLImageElement {
  let img = cache.get(id);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.src = faceUrl(id);
    cache.set(id, img);
  }
  return img;
}

export const faceOk = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;

/** Elemento DOM: foto redonda, o el emoji de respaldo si la foto no carga. */
export function faceEl(id: string, fallback: string, cls = 'ag-face'): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = cls;
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.src = faceUrl(id);
  img.onerror = () => { wrap.textContent = fallback; wrap.classList.add('ag-face-emoji'); };
  wrap.append(img);
  return wrap;
}
