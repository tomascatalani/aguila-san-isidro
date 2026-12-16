# Pipeline de caras

Convierte fotos caseras en `public/faces/<id>.png` (512×512, óvalo con borde suave y alfa) que el juego
pega en la cabeza de cada personaje. Si falta el PNG, el juego usa una cara dibujada + cartelito "Hola, soy…".

## Uso
```bash
pip install -r scripts/faces/requirements.txt          # mediapipe + opencv (una vez)
# en Linux sin escritorio puede hacer falta: apt-get install -y libegl1 libgles2
mkdir -p fotos-originales/tom fotos-originales/barbara fotos-originales/almendrita fotos-originales/nena
# copiar varias fotos por persona (jpg/png/webp). La carpeta está en .gitignore: NUNCA se sube.
python3 scripts/faces/procesar_caras.py                  # procesa todas las carpetas
python3 scripts/faces/procesar_caras.py --ids tom --preview /tmp/prev   # una sola + preview JPG
```
El id de la carpeta tiene que coincidir con `CHARACTERS` de `src/core/config.ts`.

## Qué hace
1. Detecta caras y 478 puntos con MediaPipe FaceLandmarker (el modelo, ~4 MB, se baja una vez a `scripts/faces/.cache/`).
   Si una foto es de cuerpo entero y no encuentra cara, reintenta con recortes ampliados. Sin MediaPipe usa Haar (OpenCV).
2. En cada foto toma la cara más grande y le da puntaje: frontalidad (giro de la cabeza), tamaño, nitidez y bordes.
   Elige la mejor foto de la carpeta (imprime el puntaje de cada una).
3. Alinea por los ojos (ojos horizontales, a 140 px entre sí, línea de ojos en y=215).
4. Corrige color: balance de blancos suave, niveles y un poco de contraste local.
5. Recorta en óvalo (centro 256,256; semiejes 172×246) con borde suave y guarda PNG RGBA.

## Consejos para las fotos
- Ideal: de frente, mirando a cámara, buena luz, sin anteojos de sol, la cara grande (selfie o retrato).
- Poner 3–10 fotos por persona; el script elige sola la mejor. Si elige mal, dejá solo la que te gusta.
- Después de generar, ajustar color/peinado de pelo en `src/characters/styles.ts` (`FAMILY`) para que combine.
