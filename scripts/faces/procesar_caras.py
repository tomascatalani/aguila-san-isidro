#!/usr/bin/env python3
"""Pipeline de caras: fotos-originales/<id>/*.jpg  ->  public/faces/<id>.png (512x512, óvalo con alfa).

Para cada personaje:
  1. detecta caras y puntos (MediaPipe FaceLandmarker; si no está instalado, Haar cascades de OpenCV),
  2. elige la mejor (grande, nítida, frontal, buena confianza),
  3. la alinea por los ojos (ojos horizontales y a distancia fija),
  4. corrige color y aplica un filtro caricatura suave,
  5. recorta la cara tipo "figurita" (de las cejas al mentón, sin pelo ni fondo) y guarda PNG RGBA.

Uso:  python3 scripts/faces/procesar_caras.py [--ids tom barbara] [--input fotos-originales] [--output public/faces]
Ver scripts/faces/README.md.
"""
from __future__ import annotations

import argparse
import os
import json
import math
import sys
import urllib.request
from pathlib import Path

os.environ.setdefault("GLOG_minloglevel", "2")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")

try:
    import cv2
    import numpy as np
except ImportError:  # pragma: no cover
    sys.exit("Faltan dependencias. Instalá con:  pip install -r scripts/faces/requirements.txt")

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
CACHE = HERE / ".cache"
LANDMARKER_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}

# Geometría de salida (el juego asume este layout: ver src/characters/face.ts)
SIZE = 512             # tamaño de trabajo (layout)
OUT_SIZE = 256          # tamaño del PNG final (el juego lo escala; liviano para la UI)
EYE_DIST = 150          # distancia entre centros de ojos, px (ojos en x=181 y 331)
EYE_Y = 190             # altura de la línea de ojos, px
MIN_SCORE = 0.35        # debajo de esto se avisa que la foto es mala


# ---------------------------------------------------------------- detección
def fetch(url: str, dest: Path) -> Path:
    if not dest.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print(f"Bajando {dest.name} (una sola vez)...")
        req = urllib.request.Request(url, headers={"User-Agent": "faces-pipeline/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as fh:
            fh.write(r.read())
    return dest


# índices de FaceMesh (478 puntos): contorno de cada ojo, punta de nariz, comisuras
EYE_A = [33, 133, 159, 145, 160, 144, 158, 153]      # ojo a la izquierda de la imagen
EYE_B = [362, 263, 386, 374, 385, 380, 387, 373]     # ojo a la derecha de la imagen
NOSE, MOUTH_L, MOUTH_R = 1, 61, 291
FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
             149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
BROWS = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 46, 53, 52, 65, 55, 285, 295, 282, 283, 276]


class Detector:
    """MediaPipe FaceLandmarker (preciso, da landmarks y orientación). Si no está, OpenCV Haar."""

    def __init__(self) -> None:
        self.mp = None
        try:
            import mediapipe as mp
            from mediapipe.tasks.python import BaseOptions, vision
            model = fetch(LANDMARKER_URL, CACHE / "face_landmarker.task")
            opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(model)),
                                                num_faces=4, min_face_detection_confidence=0.4,
                                                output_facial_transformation_matrixes=True)
            self.lm = vision.FaceLandmarker.create_from_options(opts)
            self.mp = mp
        except Exception as e:
            print(f"  (MediaPipe no disponible: {e}; uso Haar cascades, menos preciso)")
            hc = cv2.data.haarcascades
            self.face = cv2.CascadeClassifier(hc + "haarcascade_frontalface_default.xml")
            self.eyes = cv2.CascadeClassifier(hc + "haarcascade_eye.xml")

    def _mp_detect(self, img: np.ndarray) -> list[dict]:
        h, w = img.shape[:2]
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        res = self.lm.detect(self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
        out = []
        for i, lms in enumerate(res.face_landmarks):
            P = np.array([(l.x * w, l.y * h) for l in lms])
            P3 = np.array([(l.x * w, l.y * h, l.z * w) for l in lms])  # 3D (z con la escala de x), para cabezas_3d.py
            a, b = P[EYE_A].mean(0), P[EYE_B].mean(0)
            x0, y0 = P.min(0)
            x1, y1 = P.max(0)
            yaw = pitch = 0.0
            R = np.eye(3)
            if res.facial_transformation_matrixes:
                R = np.array(res.facial_transformation_matrixes[i])[:3, :3]
                yaw = math.degrees(math.atan2(R[0, 2], R[2, 2]))
                pitch = math.degrees(math.asin(-max(-1, min(1, R[1, 2]))))
            out.append(dict(lm=P, lm3=P3, R=R, box=(x0, y0, x1 - x0, y1 - y0), le=tuple(a), re=tuple(b), nose=tuple(P[NOSE]),
                            ml=tuple(P[MOUTH_L]), mr=tuple(P[MOUTH_R]), conf=0.95, yaw=yaw, pitch=pitch))
        return out

    def detect(self, img: np.ndarray) -> list[dict]:
        """Devuelve caras: {box:(x,y,w,h), le, re (ojos izq/der EN LA IMAGEN), nose, ml, mr, conf[, yaw, pitch]}."""
        if self.mp is not None:
            faces = self._mp_detect(img)
            if faces:
                return faces
            # caras chicas (foto de cuerpo entero): probar recortes ampliados
            h, w = img.shape[:2]
            for (cx, cy) in [(0.5, 0.35), (0.3, 0.35), (0.7, 0.35), (0.5, 0.6)]:
                cw, ch = int(w * 0.5), int(h * 0.5)
                x, y = int(max(0, min(w - cw, cx * w - cw / 2))), int(max(0, min(h - ch, cy * h - ch / 2)))
                crop = cv2.resize(img[y:y + ch, x:x + cw], None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
                faces = self._mp_detect(crop)
                if faces:
                    def tr(p):
                        return (p[0] / 2 + x, p[1] / 2 + y)
                    for f in faces:
                        bx, by, bw, bh = f["box"]
                        f["box"] = (bx / 2 + x, by / 2 + y, bw / 2, bh / 2)
                        for k in ("le", "re", "nose", "ml", "mr"):
                            f[k] = tr(f[k])
                        f["lm"] = f["lm"] / 2 + np.array([x, y])
                        f["lm3"] = f["lm3"] / 2 + np.array([x, y, 0])
                    return faces
            return []
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        out = []
        for (x, y, fw, fh) in self.face.detectMultiScale(gray, 1.1, 5, minSize=(60, 60)):
            roi = gray[y:y + fh // 2, x:x + fw]
            eyes = sorted(self.eyes.detectMultiScale(roi, 1.1, 5), key=lambda e: -e[2] * e[3])[:2]
            if len(eyes) == 2:
                le, re = sorted([(x + ex + ew / 2, y + ey + eh / 2) for ex, ey, ew, eh in eyes])
            else:
                le, re = (x + fw * 0.32, y + fh * 0.40), (x + fw * 0.68, y + fh * 0.40)
            out.append(dict(box=(x, y, fw, fh), le=le, re=re, nose=(x + fw / 2, y + fh * 0.6),
                            ml=(x + fw * 0.35, y + fh * 0.78), mr=(x + fw * 0.65, y + fh * 0.78), conf=0.7))
        return out


# ---------------------------------------------------------------- puntaje
def score_face(img: np.ndarray, f: dict) -> dict:
    x, y, w, h = [int(v) for v in f["box"]]
    H, W = img.shape[:2]
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    crop = cv2.cvtColor(img[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY)
    crop = cv2.resize(crop, (200, int(200 * crop.shape[0] / max(1, crop.shape[1]))))
    sharp = cv2.Laplacian(crop, cv2.CV_64F).var()
    le, re, nose = np.array(f["le"]), np.array(f["re"]), np.array(f["nose"])
    ed = np.linalg.norm(re - le)
    mid = (le + re) / 2
    # frontalidad: la nariz cae en el medio de los ojos (yaw) y los ojos están cerca de horizontales (roll da igual, se corrige)
    eye_vec = (re - le) / max(ed, 1e-6)
    off = float(np.dot(nose - mid, eye_vec)) / max(ed, 1e-6)  # 0 = frontal
    frontal = max(0.0, 1.0 - abs(off) * 3.0)
    if "yaw" in f:  # MediaPipe da la orientación 3D: más confiable
        frontal = max(0.0, 1.0 - abs(f["yaw"]) / 35.0) * max(0.0, 1.0 - max(0.0, abs(f["pitch"]) - 8) / 30.0)
    size = ed  # px entre ojos en la foto original
    s_size = min(1.0, size / 120.0)          # >=120 px entre ojos ya es suficiente
    s_sharp = min(1.0, sharp / 300.0)
    total = f["conf"] * (0.35 + 0.65 * frontal) * (0.3 + 0.7 * s_size) * (0.3 + 0.7 * s_sharp)
    # caras cortadas por el borde no sirven
    if x < 0 or y < 0 or x + w > W or y + h > H:
        total *= 0.5
    return dict(total=total, frontal=frontal, eye_px=size, sharp=sharp, conf=f["conf"])


# ---------------------------------------------------------------- alineación y color
def align_matrix(f: dict) -> np.ndarray:
    le, re = np.array(f["le"], float), np.array(f["re"], float)
    mid = (le + re) / 2
    ang = math.degrees(math.atan2(re[1] - le[1], re[0] - le[0]))
    scale = EYE_DIST / max(np.linalg.norm(re - le), 1e-6)
    M = cv2.getRotationMatrix2D((float(mid[0]), float(mid[1])), ang, scale)
    M[0, 2] += SIZE / 2 - mid[0]
    M[1, 2] += EYE_Y - mid[1]
    return M


def face_mask(f: dict, M: np.ndarray) -> np.ndarray:
    """Recorte tipo "figurita": contorno real de la cara, de las cejas al mentón (sin pelo, cuello ni fondo)."""
    m = np.zeros((SIZE, SIZE), np.float32)
    if "lm" in f:
        P = np.c_[f["lm"], np.ones(len(f["lm"]))] @ M.T
        oval = P[FACE_OVAL].astype(np.float32)
        # mentón: correr los puntos de abajo un poco hacia adentro para cortar justo en el contorno
        # (que no asome nada debajo: bombilla, cuello, mano)
        c = oval.mean(0)
        low = oval[:, 1] > EYE_Y + 0.9 * EYE_DIST
        oval[low] = c + (oval[low] - c) * 0.965
        cv2.fillPoly(m, [np.round(oval).astype(np.int32)], 1.0)
        chin = P[[152, 148, 377]][:, 1].max()
        m[int(chin) - 3:] = 0
        brow_top = P[BROWS][:, 1].min()
        cx = P[FACE_OVAL][:, 0].mean()
        hw = (P[FACE_OVAL][:, 0].max() - P[FACE_OVAL][:, 0].min()) / 2
        yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
        # corte superior en cúpula apenas por encima de las cejas
        cut = brow_top - 0.05 * EYE_DIST - 0.3 * EYE_DIST * np.clip(1 - ((xx - cx) / hw) ** 2, 0, 1)
        m[yy < cut] = 0
        # achicar un poco los costados (sienes con pelo, orejas)
        m = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    else:  # Haar: óvalo aproximado
        cv2.ellipse(m, (SIZE // 2, EYE_Y + 70), (150, 190), 0, 0, 360, 1.0, -1)
        m[: EYE_Y - 60] = 0
    # borde limpio: suavizar la forma y volver a umbralizar, después 1.5 px de antialias
    m = cv2.GaussianBlur(m, (0, 0), 6)
    m = (m > 0.5).astype(np.float32)
    return cv2.GaussianBlur(m, (0, 0), 1.2)


def paint_over_objects_below_mouth(face: np.ndarray, mask: np.ndarray, f: dict, M: np.ndarray) -> np.ndarray:
    """Debajo del labio inferior repinta con piel los objetos de color que no es piel (bombilla azul, etc.).
    Solo toca colores saturados fuera del rango piel/labios: barba, sombras y mentón quedan intactos."""
    if "lm" not in f:
        return face
    P = np.c_[f["lm"], np.ones(len(f["lm"]))] @ M.T
    y0 = int(P[17][1] + 6)  # borde inferior del labio de abajo
    hsv = cv2.cvtColor(face, cv2.COLOR_BGR2HSV)
    h, sat = hsv[..., 0].astype(int), hsv[..., 1].astype(int)
    skin_hue = (h <= 28) | (h >= 160)
    bad = np.zeros(mask.shape, np.uint8)
    bad[y0:] = ((~skin_hue) & (sat > 45))[y0:].astype(np.uint8)
    bad &= (mask > 0.01).astype(np.uint8)
    bad = cv2.morphologyEx(bad, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n = int(bad.sum())
    if n < 20:
        return face
    bad = cv2.dilate(bad, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
    print(f"  · repinté con piel {n} px de un objeto debajo de la boca")
    return cv2.inpaint(face, bad * 255, 9, cv2.INPAINT_TELEA)


TARGET_L = 172  # luminancia media de la cara (Lab de OpenCV, 0-255): todas las caras quedan parejas


def color_correct(face: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Balance de blancos suave + iluminación pareja: aclara sombras (CLAHE + curva en L) e iguala la luminancia
    media a TARGET_L. Solo toca la luz (canal L); el color (a, b) casi no cambia, para no lavarlo."""
    m = mask > 0.9
    f = face.astype(np.float32)
    means = np.array([f[..., c][m].mean() for c in range(3)])
    gain = means.mean() / np.maximum(means, 1)
    f = np.clip(f * (1 + (gain - 1) * 0.4), 0, 255).astype(np.uint8)
    lab = cv2.cvtColor(f, cv2.COLOR_BGR2LAB)
    L = lab[..., 0]
    # sombras locales (un lado de la cara más oscuro, ojeras): CLAHE suave
    L2 = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(4, 4)).apply(L).astype(np.float32)
    Lf = L.astype(np.float32) * 0.4 + L2 * 0.6
    # levantar sombras con una curva que no quema las luces
    lo = np.percentile(Lf[m], 2)
    x = np.clip((Lf - lo) / max(1.0, 255 - lo), 0, 1)
    Lf = lo * 0.6 + (255 - lo * 0.6) * (1 - (1 - x) ** 1.6)
    # igualar la media
    mean = Lf[m].mean()
    Lf = 255 - (255 - Lf) * (255 - TARGET_L) / max(1.0, 255 - mean) if mean < TARGET_L else Lf * TARGET_L / mean
    lab[..., 0] = np.clip(Lf, 0, 255).astype(np.uint8)
    # un poco menos de rojo en las caras muy rojizas (sombra cálida), sin desaturar
    A = lab[..., 1].astype(np.float32)
    a_mean = A[m].mean()
    if a_mean > 150:
        lab[..., 1] = np.clip(A - (a_mean - 150) * 0.6, 0, 255).astype(np.uint8)
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    print(f"  · luz: media L {mean:.0f} -> {TARGET_L}, a {a_mean:.0f}")
    return out


def cartoon(face: np.ndarray) -> np.ndarray:
    """Filtro caricatura suave: alisa la piel conservando bordes + posterizado leve + un poco más de color."""
    sm = cv2.bilateralFilter(face, 9, 40, 9)
    sm = cv2.bilateralFilter(sm, 9, 30, 9)
    q = (np.round(sm.astype(np.float32) / 20) * 20).clip(0, 255)
    out = sm.astype(np.float32) * 0.7 + q * 0.3
    hsv = cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] *= 1.12
    hsv[..., 2] = hsv[..., 2] * 1.04 + 4
    return cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR)


def skin_color(face: np.ndarray) -> list[int]:
    """Color de piel medio en mejillas (para debug / metadata)."""
    pts = [(176, 300), (336, 300), (211, 255), (301, 255)]  # en coordenadas de trabajo (512)
    px = np.concatenate([face[y - 15:y + 15, x - 15:x + 15].reshape(-1, 3) for x, y in pts])
    b, g, r = np.median(px, axis=0)
    return [int(r), int(g), int(b)]


# ---------------------------------------------------------------- main
def load(path: Path) -> np.ndarray | None:
    data = np.fromfile(str(path), dtype=np.uint8)
    img = cv2.imdecode(data, cv2.IMREAD_COLOR)  # respeta orientación EXIF
    if img is None:
        return None
    s = 1600 / max(img.shape[:2])
    if s < 1:
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    return img


def numbered_preview(img: np.ndarray, faces: list[dict], path: Path) -> None:
    vis = img.copy()
    for i, f in enumerate(faces, 1):
        x, y, w, h = [int(v) for v in f["box"]]
        cv2.rectangle(vis, (x, y), (x + w, y + h), (0, 220, 255), 3)
        cv2.putText(vis, str(i), (x, max(30, y - 8)), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 0, 0), 6)
        cv2.putText(vis, str(i), (x, max(30, y - 8)), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 220, 255), 3)
    cv2.imwrite(str(path), vis)


def process_id(det: Detector, folder: Path, out_dir: Path, preview: Path | None,
               only_photo: str | None = None, face_n: int | None = None) -> dict | None:
    cands = []
    for p in sorted(folder.iterdir()):
        if p.suffix.lower() not in EXTS:
            continue
        if only_photo and p.name != only_photo:
            continue
        img = load(p)
        if img is None:
            print(f"  ! no pude leer {p.name}")
            continue
        faces = det.detect(img)
        if not faces:
            print(f"  - {p.name}: sin cara")
            continue
        faces.sort(key=lambda f: f["box"][0])  # numeradas de izquierda a derecha
        if len(faces) > 1:
            msg = f"  - {p.name}: {len(faces)} caras"
            if preview:
                preview.mkdir(parents=True, exist_ok=True)
                pv = preview / f"{folder.name}-{p.stem}-caras.jpg"
                numbered_preview(img, faces, pv)
                msg += f" (ver números en {pv})"
            print(msg)
        if face_n is not None:
            if face_n < 1 or face_n > len(faces):
                print(f"  - {p.name}: no tiene cara {face_n} (tiene {len(faces)})")
                continue
            f = faces[face_n - 1]
        else:
            f = max(faces, key=lambda f: f["box"][2] * f["box"][3])  # la más grande
        if len(faces) > 1:
            print(f"    usando la cara {faces.index(f) + 1} de {len(faces)}" + ("" if face_n else " (la más grande; elegí otra con --cara N)"))
        if abs(f.get("yaw", 0)) > 20 or abs(f.get("pitch", 0)) > 20:
            print(f"    ojo: cabeza girada (giro {f.get('yaw', 0):.0f}°, inclinación {f.get('pitch', 0):.0f}°): va a quedar de costado")
        s = score_face(img, f)
        print(f"  - {p.name}: puntaje {s['total']:.3f} (frontal {s['frontal']:.2f}, ojos {s['eye_px']:.0f}px, nitidez {s['sharp']:.0f})")
        cands.append((s["total"], p, img, f, s))
    if not cands:
        stale = out_dir / f"{folder.name}.png"
        if face_n is not None and stale.exists():
            stale.unlink()
            print(f"  !! no se encontró la cara {face_n}: borré {stale.name} viejo para no confundir")
        return None
    cands.sort(key=lambda c: -c[0])
    _, p, img, f, s = cands[0]
    if s["total"] < MIN_SCORE:
        print(f"  !! ATENCIÓN: la mejor foto tiene calidad baja ({s['total']:.2f} < {MIN_SCORE}). "
              "Conviene agregar una foto de frente, con buena luz y la cara grande.")
    M = align_matrix(f)
    face = cv2.warpAffine(img, M, (SIZE, SIZE), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    mask = face_mask(f, M)
    face = cartoon(color_correct(face, mask))
    face = paint_over_objects_below_mouth(face, mask, f, M)
    hsv = cv2.cvtColor(face, cv2.COLOR_BGR2HSV)
    if hsv[..., 1][mask > 0.9].mean() < 30:
        print("  !! foto en blanco y negro / poco color: el juego usará la piel de src/characters/styles.ts")
    rgba = cv2.cvtColor(face, cv2.COLOR_BGR2BGRA)
    rgba[..., 3] = (mask * 255).astype(np.uint8)
    # fuera de la máscara: color de piel (evita halos oscuros al escalar) y alfa 0
    rgba[mask < 0.01, :3] = np.median(face[mask > 0.9], axis=0).astype(np.uint8)
    rgba = cv2.resize(rgba, (OUT_SIZE, OUT_SIZE), interpolation=cv2.INTER_AREA)
    out = out_dir / f"{folder.name}.png"
    cv2.imwrite(str(out), rgba, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    print(f"  => elegida {p.name} -> {out.relative_to(ROOT) if out.is_relative_to(ROOT) else out}")
    if preview:
        preview.mkdir(parents=True, exist_ok=True)
        bg = np.full((SIZE, SIZE, 3), 200, np.uint8)
        a = mask[..., None]
        comp = (face * a + bg * (1 - a)).astype(np.uint8)
        cv2.imwrite(str(preview / f"{folder.name}-preview.jpg"), comp)
    return dict(file=p.name, score=round(s["total"], 3), skin=skin_color(face))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", default=str(ROOT / "fotos-originales"))
    ap.add_argument("--output", default=str(ROOT / "public" / "faces"))
    ap.add_argument("--ids", nargs="*", help="solo estos personajes (default: todas las subcarpetas)")
    ap.add_argument("--preview", help="carpeta donde dejar previews JPG (opcional, no subir)")
    ap.add_argument("--foto", help="usar solo esta foto (nombre de archivo dentro de la carpeta del personaje)")
    ap.add_argument("--cara", type=int, help="en fotos con varias personas, usar la cara N (numeradas de izquierda a derecha; ver --preview)")
    a = ap.parse_args()
    inp, out = Path(a.input), Path(a.output)
    if not inp.is_dir():
        sys.exit(f"No existe {inp}. Creá {inp}/<id>/ con fotos (ids: nena, tom, barbara, giuli).")
    out.mkdir(parents=True, exist_ok=True)
    det = Detector()
    folders = [d for d in sorted(inp.iterdir()) if d.is_dir() and (not a.ids or d.name in a.ids)]
    summary = {}
    for d in folders:
        print(f"[{d.name}]")
        r = process_id(det, d, out, Path(a.preview) if a.preview else None, a.foto, a.cara)
        if r is None:
            print("  !! ninguna cara utilizable; el juego va a usar la cara dibujada")
        else:
            summary[d.name] = r
    print(json.dumps(summary))
    if det.mp is not None:
        det.lm.close()


if __name__ == "__main__":
    main()
