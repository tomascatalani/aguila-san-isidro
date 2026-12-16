# Pipeline de caras

Convierte fotos caseras en `public/faces/<id>.png` (256×256, óvalo con borde suave y alfa) que el juego
pega en la cabeza de cada personaje. Si falta el PNG, el juego usa una cara dibujada.

## Uso
```bash
pip install -r scripts/faces/requirements.txt          # mediapipe + opencv (una vez)
# en Linux sin escritorio puede hacer falta: apt-get install -y libegl1 libgles2
mkdir -p fotos-originales/tom fotos-originales/barbara fotos-originales/giuli fotos-originales/nena
# copiar varias fotos por persona (jpg/png/webp). La carpeta está en .gitignore: NUNCA se sube.
python3 scripts/faces/procesar_caras.py                  # procesa todas las carpetas
python3 scripts/faces/procesar_caras.py --ids tom --preview /tmp/prev   # una sola + preview JPG (revisala)
python3 scripts/faces/procesar_caras.py --ids tom --foto IMG_1533.jpg   # forzar una foto
python3 scripts/faces/procesar_caras.py --ids nena --foto grupo.jpg --cara 2 --preview /tmp/prev
#   fotos con varias personas: --preview deja <id>-<foto>-caras.jpg con las caras numeradas (izq. a der.);
#   el script dice qué cara usó, y si --cara N no existe borra el PNG viejo para no confundir
```
Conviene procesar de a un personaje (`--ids`) y mirar el preview. Si la mejor foto tiene puntaje < 0.35 o la cabeza está girada/inclinada > 20° el script avisa.
El id de la carpeta tiene que coincidir con `CHARACTERS` de `src/core/config.ts`.

## Qué hace
1. Detecta caras y 478 puntos con MediaPipe FaceLandmarker (el modelo, ~4 MB, se baja una vez a `scripts/faces/.cache/`).
   Si una foto es de cuerpo entero y no encuentra cara, reintenta con recortes ampliados. Sin MediaPipe usa Haar (OpenCV).
2. En cada foto toma la cara más grande y le da puntaje: frontalidad (giro de la cabeza), tamaño, nitidez y bordes.
   Elige la mejor foto de la carpeta (imprime el puntaje de cada una).
3. Alinea por los ojos (ojos horizontales en y=190, x=181 y 331).
4. Corrige color y luz: balance de blancos suave, aclara sombras (CLAHE + curva en la luminancia) e iguala la
   luminancia media de todas las caras (`TARGET_L`), sin tocar casi el color. Después, filtro caricatura suave.
5. Recorte tipo "figurita": contorno real de la cara de las cejas al mentón, cortado justo en el borde del mentón (puntos 152/148/377;
   sin pelo, cuello ni fondo). Los objetos de color no-piel bajo la boca (bombilla, sorbete) se repintan con piel.
   El juego le agrega un borde claro y la pega en el frente de la cabeza. Si la foto es B/N o de color raro, el juego
   usa la piel de `src/characters/styles.ts`.

## Consejos para las fotos
- Ideal: de frente, mirando a cámara, buena luz, sin anteojos de sol, la cara grande (selfie o retrato).
- Poner 3–10 fotos por persona; el script elige sola la mejor. Si elige mal, dejá solo la que te gusta.
- Después de generar, ajustar pelo (color/estilo), barba y piel en `src/characters/styles.ts` (`FAMILY`) para que combine.
