#!/usr/bin/env python3
"""Pipeline de caras: fotos-originales/<id>/*.jpg  ->  public/faces/<id>.png (512x512, óvalo con alfa).

Para cada personaje:
  1. detecta caras y puntos (MediaPipe FaceLandmarker; si no está instalado, Haar cascades de OpenCV),
  2. elige la mejor (grande, nítida, frontal, buena confianza),
  3. la alinea por los ojos (ojos horizontales y a distancia fija),
  4. corrige color (balance de blancos suave + niveles + contraste local suave),
  5. recorta en óvalo con borde suave y guarda PNG RGBA.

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
SIZE = 512
EYE_DIST = 140          # distancia entre centros de ojos, px
EYE_Y = 215             # altura de la línea de ojos, px
OVAL_CX, OVAL_CY = 256, 256
OVAL_A, OVAL_B = 172, 246  # semiejes del óvalo
FEATHER = 14            # px de borde suave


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
            a, b = P[EYE_A].mean(0), P[EYE_B].mean(0)
            x0, y0 = P.min(0)
            x1, y1 = P.max(0)
            yaw = pitch = 0.0
            if res.facial_transformation_matrixes:
                R = np.array(res.facial_transformation_matrixes[i])[:3, :3]
                yaw = math.degrees(math.atan2(R[0, 2], R[2, 2]))
                pitch = math.degrees(math.asin(-max(-1, min(1, R[1, 2]))))
            out.append(dict(box=(x0, y0, x1 - x0, y1 - y0), le=tuple(a), re=tuple(b), nose=tuple(P[NOSE]),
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
def align(img: np.ndarray, f: dict) -> np.ndarray:
    le, re = np.array(f["le"], float), np.array(f["re"], float)
    mid = (le + re) / 2
    ang = math.degrees(math.atan2(re[1] - le[1], re[0] - le[0]))
    scale = EYE_DIST / max(np.linalg.norm(re - le), 1e-6)
    M = cv2.getRotationMatrix2D((float(mid[0]), float(mid[1])), ang, scale)
    M[0, 2] += SIZE / 2 - mid[0]
    M[1, 2] += EYE_Y - mid[1]
    return cv2.warpAffine(img, M, (SIZE, SIZE), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def oval_mask() -> np.ndarray:
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    # distancia normalizada al borde del óvalo, en px aprox.
    r = np.sqrt(((xx - OVAL_CX) / OVAL_A) ** 2 + ((yy - OVAL_CY) / OVAL_B) ** 2)
    d = (1.0 - r) * min(OVAL_A, OVAL_B)
    return np.clip(d / FEATHER, 0, 1)


def color_correct(face: np.ndarray, mask: np.ndarray) -> np.ndarray:
    m = mask > 0.9
    f = face.astype(np.float32)
    # 1) balance de blancos gray-world, al 50% (la piel no es gris: solo corregimos dominantes fuertes)
    means = np.array([f[..., c][m].mean() for c in range(3)])
    gain = means.mean() / np.maximum(means, 1)
    gain = 1 + (gain - 1) * 0.5
    f = f * gain
    # 2) niveles por percentiles dentro de la cara
    lo, hi = np.percentile(f[m], 1), np.percentile(f[m], 99.5)
    if hi - lo > 40:
        f = (f - lo) * (245.0 / (hi - lo)) + 5
    f = np.clip(f, 0, 255).astype(np.uint8)
    # 3) contraste local suave (CLAHE en L) mezclado al 40%
    lab = cv2.cvtColor(f, cv2.COLOR_BGR2LAB)
    L = lab[..., 0]
    L2 = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(4, 4)).apply(L)
    lab[..., 0] = cv2.addWeighted(L, 0.75, L2, 0.25, 0)
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)


def skin_color(face: np.ndarray) -> list[int]:
    """Color de piel medio en mejillas (para debug / metadata)."""
    pts = [(256 - 85, 300), (256 + 85, 300), (256, 170)]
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


def process_id(det: Detector, folder: Path, out_dir: Path, preview: Path | None) -> dict | None:
    cands = []
    for p in sorted(folder.iterdir()):
        if p.suffix.lower() not in EXTS:
            continue
        img = load(p)
        if img is None:
            print(f"  ! no pude leer {p.name}")
            continue
        faces = det.detect(img)
        if not faces:
            print(f"  - {p.name}: sin cara")
            continue
        # en cada foto nos quedamos con la cara más grande (la persona protagonista)
        f = max(faces, key=lambda f: f["box"][2] * f["box"][3])
        s = score_face(img, f)
        print(f"  - {p.name}: puntaje {s['total']:.3f} (frontal {s['frontal']:.2f}, ojos {s['eye_px']:.0f}px, nitidez {s['sharp']:.0f}, conf {s['conf']:.2f})")
        cands.append((s["total"], p, img, f, s))
    if not cands:
        return None
    cands.sort(key=lambda c: -c[0])
    _, p, img, f, s = cands[0]
    face = align(img, f)
    mask = oval_mask()
    face = color_correct(face, mask)
    rgba = cv2.cvtColor(face, cv2.COLOR_BGR2BGRA)
    rgba[..., 3] = (mask * 255).astype(np.uint8)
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
    a = ap.parse_args()
    inp, out = Path(a.input), Path(a.output)
    if not inp.is_dir():
        sys.exit(f"No existe {inp}. Creá {inp}/<id>/ con fotos (ids: nena, tom, barbara, almendrita).")
    out.mkdir(parents=True, exist_ok=True)
    det = Detector()
    folders = [d for d in sorted(inp.iterdir()) if d.is_dir() and (not a.ids or d.name in a.ids)]
    summary = {}
    for d in folders:
        print(f"[{d.name}]")
        r = process_id(det, d, out, Path(a.preview) if a.preview else None)
        if r is None:
            print("  !! ninguna cara utilizable; el juego va a usar la cara dibujada")
        else:
            summary[d.name] = r
    print(json.dumps(summary))
    if det.mp is not None:
        det.lm.close()


if __name__ == "__main__":
    main()
