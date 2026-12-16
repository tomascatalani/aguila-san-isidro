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

## Cabezas 3D (`cabezas_3d.py`)
Genera `public/faces/<id>.head.json` (malla de la cara: vértices, UV, triángulos, contorno) + `<id>.head.jpg` (textura 512 px).
```bash
python3 scripts/faces/cabezas_3d.py --ids tom --preview /tmp/prev      # una persona; mirar /tmp/prev/tom-head.jpg
python3 scripts/faces/cabezas_3d.py --ids nena --foto IMG_2972.jpg      # forzar la foto de la textura
python3 scripts/faces/cabezas_3d.py --ids giuli --z 0.85                # cara menos profunda (más suave)
```
- Usa TODAS las fotos de la carpeta: la geometría es el promedio de las frontales y nítidas (puntaje ≥ 0.3,
  frontal ≥ 0.45), llevadas a pose de frente; la textura sale de la mejor foto frontal (UV = posición de cada punto
  en esa foto). Más fotos de frente = relieve más limpio.
- Luz pareja entre personas y piel lisa alrededor del óvalo (el cráneo del juego se suelda ahí sin costura).
- Cráneo, orejas, pelo (forma por persona en `HAIR` de `src/characters/head3d.ts`) y barba se arman en el juego.
- Si falta el `.head.json`, el juego usa la figurita `<id>.png` (y si tampoco está, la cara dibujada).
- Retoques opcionales:
  - `--solo`: geometría solo de la foto de la textura (no el promedio de fotos con muecas distintas).
  - `--sim k`: simetriza la malla con su espejo (0.3–0.5 = leve; saca torceduras).
  - `--simtex k`: textura "de frente": la foto se lleva por triángulos a la malla simétrica (saca giro,
    perspectiva de selfie y ladeo) y se promedia con su espejo (0.5 = simétrica). Implica malla simétrica.
  - `--ojos f`: agranda la zona de los ojos (1.12 = +12 %; con `--simtex` la foto acompaña).
  - `--nene k`: deformación infantil 0..1 (frente alta, mentón corto, cachetes, ojos).
  - `--match [k]`: iguala luz y color de la textura a la figurita `public/faces/<id>.png` (Lab, 0..1).
  - `--sombras k`: levanta sombras locales (ojeras, surcos) sin tocar ojos, cejas ni labios.
  - `--ojeras k`, `--calido k`, `--luz L` (luminancia de piel, por defecto 148).
  - `--barba`: el borde de la mandíbula se funde con el color de la barba (el juego lo continúa en el cráneo).

Comandos con los que están generadas las cabezas actuales:
```bash
python3 scripts/faces/cabezas_3d.py --ids tom --foto IMG_1533.jpg --z 1.0 --barba --sim 0.4
python3 scripts/faces/cabezas_3d.py --ids barbara --foto IMG_1781.jpg --z 1.0 --sim 0.3 --ojeras 0.4 --sombras 0.3
python3 scripts/faces/cabezas_3d.py --ids giuli --foto IMG_0122.jpg --z 0.68 --sim 0.4 --simtex 0.2 --match 0.6 --sombras 0.4 --ojeras 1 --calido 0.6 --luz 160
python3 scripts/faces/cabezas_3d.py --ids nena --foto IMG_2972-solo-nena.jpg --solo --z 0.75 --nene 0.3 --ojos 1.12 --match 0.65 --sombras 0.6 --simtex 0.5 --calido 0.4
```
