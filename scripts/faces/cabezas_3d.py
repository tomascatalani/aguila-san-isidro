#!/usr/bin/env python3
"""Cabezas 3D: fotos-originales/<id>/*.jpg  ->  public/faces/<id>.head.json + public/faces/<id>.head.jpg

Para cada persona:
  1. detecta los 478 puntos 3D de MediaPipe FaceLandmarker en TODAS sus fotos y les da puntaje
     (frontal, nítida, grande; mismo puntaje que procesar_caras.py);
  2. lleva cada cara a pose frontal (matriz de transformación facial del modelo + Procrustes contra la mejor)
     y PROMEDIA la geometría de las buenas (menos ruido);
  3. textura = la mejor foto frontal: UV de cada punto = su posición en esa foto (la proyección coincide
     exacto con la geometría); luz pareja (mismo arreglo que procesar_caras.py) y, fuera del óvalo de la cara,
     se funde a color de piel liso (sin fondo ni pelo en el borde);
  4. guarda malla (vértices, UV, triángulos del FaceMesh de MediaPipe, agujero de la boca rellenado),
     el contorno del óvalo (para soldar el cráneo en el juego) y colores de piel y pelo muestreados.

El cráneo, las orejas y el pelo se arman en el juego (src/characters/head3d.ts) pegados a este borde.

Uso:  python3 scripts/faces/cabezas_3d.py --input fotos-originales [--ids tom giuli] [--z 0.9] [--preview /tmp/prev]
Todo local: las fotos y caras son privadas (no se suben a ningún servicio).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import procesar_caras as pc  # noqa: E402

ROOT = pc.ROOT
TEX = 512                 # textura de la cara (px)
pc.TARGET_L = 148         # más oscura que la figurita: la escena 3D (luminosa, ACES) le suma luz
MIN_FRONTAL = 0.45        # fotos más giradas que esto no entran al promedio de geometría
N_LM = 468                # los 10 últimos son los iris (no están en la malla)


def tessellation() -> np.ndarray:
    from mediapipe.tasks.python.vision.face_landmarker import FaceLandmarksConnections as C
    t = C.FACE_LANDMARKS_TESSELATION
    return np.array([[t[i].start, t[i + 1].start, t[i + 2].start] for i in range(0, len(t), 3)], np.int32)


def frontal_shape(f: dict) -> np.ndarray:
    """Puntos 3D en un marco de cara: x a la derecha de la imagen, y arriba, z hacia la cámara;
    centrados, en unidades de distancia entre ojos, y sin la rotación de la cabeza."""
    Q = f["lm3"][:N_LM].astype(np.float64).copy()
    Q[:, 1] *= -1
    Q[:, 2] *= -1
    Q -= Q.mean(0)
    e = np.linalg.norm(Q[pc.EYE_A].mean(0) - Q[pc.EYE_B].mean(0))
    Q /= max(e, 1e-6)
    # la matriz de MediaPipe lleva el modelo canónico a la cámara: aplicamos la inversa (R^T)
    Q = Q @ f["R"]
    return Q


def umeyama(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """src alineado (rotación + escala + traslación) sobre dst."""
    ms, md = src.mean(0), dst.mean(0)
    A, B = src - ms, dst - md
    U, S, Vt = np.linalg.svd(B.T @ A)
    d = np.sign(np.linalg.det(U @ Vt))
    D = np.diag([1, 1, d])
    R = U @ D @ Vt
    s = (S * np.diag(D)).sum() / (A ** 2).sum()
    return (s * (R @ A.T)).T + md


def boundary_loops(tris: np.ndarray) -> list[list[int]]:
    from collections import Counter, defaultdict
    cnt = Counter()
    for a, b, c in tris:
        for u, v in ((a, b), (b, c), (c, a)):
            cnt[(min(u, v), max(u, v))] += 1
    nxt = defaultdict(list)
    for (u, v), k in cnt.items():
        if k == 1:
            nxt[u].append(v)
            nxt[v].append(u)
    seen, loops = set(), []
    for s0 in list(nxt):
        if s0 in seen:
            continue
        loop, prev, cur = [s0], None, s0
        seen.add(s0)
        while True:
            cand = [x for x in nxt[cur] if x != prev and x not in seen]
            if not cand:
                break
            prev, cur = cur, cand[0]
            loop.append(cur)
            seen.add(cur)
        loops.append(loop)
    return loops


EYE_UNDER = ([111, 117, 118, 119, 120, 121, 128, 245, 233, 232, 231, 230, 229, 228, 31, 226],
             [340, 346, 347, 348, 349, 350, 357, 465, 453, 452, 451, 450, 449, 448, 261, 446])
EYE_RINGS = ([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
             [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466])


def kid_shape(V: np.ndarray) -> np.ndarray:
    """Leve deformación infantil: frente más alta, mentón más corto, cara más redonda y ojos un poco más grandes."""
    V = V.copy()
    eye_y = (V[pc.EYE_A].mean(0)[1] + V[pc.EYE_B].mean(0)[1]) / 2
    y = V[:, 1] - eye_y
    V[:, 1] = eye_y + np.where(y > 0, y * 1.07, y * 0.9)
    low = np.clip(-y / max(1e-6, -y.min()), 0, 1)
    V[:, 0] *= 1 + 0.07 * np.sin(low * np.pi)  # cachetes
    for ring in EYE_RINGS:
        c = V[ring].mean(0)
        for i in set(ring) | {i for i in range(len(V)) if np.linalg.norm(V[i, :2] - c[:2]) < 0.28}:
            d = V[i] - c
            V[i, :2] = c[:2] + d[:2] * 1.08
    return V


def lighten_under_eyes(img: np.ndarray, L: np.ndarray, k: float) -> np.ndarray:
    """Aclara ojeras/cuencas: lleva la luz de la zona bajo los ojos hacia la de las mejillas."""
    m = np.zeros(img.shape[:2], np.float32)
    for poly in EYE_UNDER:
        hull = cv2.convexHull(np.round(L[poly]).astype(np.int32))
        cv2.fillConvexPoly(m, hull, 1.0)
    eyes = np.zeros_like(m)
    for ring in EYE_RINGS:
        cv2.fillPoly(eyes, [np.round(L[ring]).astype(np.int32)], 1.0)
    eyes = cv2.dilate(eyes, np.ones((5, 5), np.uint8))
    eye_w = np.linalg.norm(L[33] - L[133])
    m = cv2.GaussianBlur(m * (1 - eyes), (0, 0), max(4.0, eye_w * 0.22)) * k
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    patch = lambda c: np.concatenate([lab[int(y) - 5:int(y) + 5, int(x) - 5:int(x) + 5, c].ravel() for x, y in L[[50, 280]]])
    cheek = np.median(patch(0)) - 4  # un poco menos que la mejilla: sin "antifaz" claro
    lab[..., 0] = lab[..., 0] + np.maximum(0, cheek - lab[..., 0]) * m
    # la ojera además tira a violáceo: llevar a/b hacia el tono de la mejilla
    for c in (1, 2):
        lab[..., c] = lab[..., c] + (np.median(patch(c)) - lab[..., c]) * m * 0.7
    return cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)


def catchlights(img: np.ndarray, L: np.ndarray) -> np.ndarray:
    """Brillito en cada pupila (468 y 473 = centros de iris): da vida a los ojos."""
    out = img.astype(np.float32)
    for c, edge in ((468, 469), (473, 474)):
        r = np.linalg.norm(L[edge] - L[c])
        if r < 1:
            continue
        x, y = L[c] + np.array([-0.35, -0.4]) * r
        g = np.zeros(img.shape[:2], np.float32)
        cv2.circle(g, (int(round(x)), int(round(y))), max(1, int(r * 0.28)), 1.0, -1)
        g = cv2.GaussianBlur(g, (0, 0), max(0.6, r * 0.1))[..., None]
        out = out * (1 - g * 0.85) + 255 * g * 0.85
    return np.clip(out, 0, 255).astype(np.uint8)


def sample_median(img: np.ndarray, pts: np.ndarray, r: int) -> np.ndarray:
    px = []
    for x, y in pts.astype(int):
        px.append(img[max(0, y - r):y + r, max(0, x - r):x + r].reshape(-1, 3))
    return np.median(np.concatenate(px), axis=0)


def hair_color(img: np.ndarray, lm: np.ndarray) -> list[int]:
    """Pelo: franja arriba de la frente; mediana del tercio más oscuro (el fondo suele ser más claro)."""
    top, chin = lm[10], lm[152]
    fh = np.linalg.norm(chin - top)
    up = (top - chin) / max(fh, 1e-6)
    side = np.array([-up[1], up[0]])
    pts = []
    for a in np.linspace(0.12, 0.35, 6):
        for b in np.linspace(-0.3, 0.3, 7):
            pts.append(top + up * fh * a + side * fh * b)
    pts = np.array(pts)
    H, W = img.shape[:2]
    pts = pts[(pts[:, 0] > 3) & (pts[:, 0] < W - 3) & (pts[:, 1] > 3) & (pts[:, 1] < H - 3)]
    if len(pts) < 5:
        return [60, 40, 30]
    px = np.concatenate([img[int(y) - 3:int(y) + 3, int(x) - 3:int(x) + 3].reshape(-1, 3) for x, y in pts]).astype(float)
    L = px.mean(1)
    dark = px[L <= np.percentile(L, 35)]
    b, g, r = np.median(dark, axis=0)
    return [int(r), int(g), int(b)]


def build(det: pc.Detector, folder: Path, out_dir: Path, zscale: float, preview: Path | None, foto: str | None,
          nene: bool = False, ojeras: float = 0.0, calido: float = 0.0):
    tris = tessellation()
    cands = []
    for p in sorted(folder.iterdir()):
        if not p.is_file() or p.suffix.lower() not in pc.EXTS:
            continue
        img = pc.load(p)
        if img is None:
            continue
        faces = [f for f in det.detect(img) if "lm3" in f]
        if not faces:
            print(f"  - {p.name}: sin cara")
            continue
        f = max(faces, key=lambda q: q["box"][2] * q["box"][3])
        s = pc.score_face(img, f)
        print(f"  - {p.name}: puntaje {s['total']:.2f} (frontal {s['frontal']:.2f}, giro {f['yaw']:+.0f}°/{f['pitch']:+.0f}°, ojos {s['eye_px']:.0f}px)")
        cands.append(dict(p=p, img=img, f=f, s=s, shape=frontal_shape(f)))
    if not cands:
        print("  !! ninguna cara: el juego usa la cabeza dibujada")
        return None
    # textura: la mejor foto (o la elegida con --foto); geometría: promedio de las frontales
    tex_c = max(cands, key=lambda c: c["s"]["total"] * (0.4 + 0.6 * c["s"]["frontal"]))
    if foto:
        tex_c = next((c for c in cands if c["p"].name == foto), tex_c)
    ref = tex_c["shape"]
    good = [c for c in cands if c["s"]["frontal"] >= MIN_FRONTAL and c["s"]["total"] >= 0.3] or [tex_c]
    acc, wsum = np.zeros_like(ref), 0.0
    for c in good:
        w = c["s"]["total"] * (2.0 if c is tex_c else 1.0)
        acc += umeyama(c["shape"], ref) * w
        wsum += w
    V = acc / wsum
    V[:, 2] *= zscale
    if nene:
        V = kid_shape(V)
    print(f"  => geometría: promedio de {len(good)} foto(s); textura: {tex_c['p'].name}")

    # orientación de los triángulos: que miren hacia afuera (+z, hacia la cámara)
    n = np.cross(V[tris[:, 1]] - V[tris[:, 0]], V[tris[:, 2]] - V[tris[:, 0]])
    if (n[:, 2] < 0).sum() > len(tris) / 2:
        tris = tris[:, [0, 2, 1]]

    # ---- textura: recorte cuadrado alrededor de la cara en la mejor foto
    img, lm = tex_c["img"], tex_c["f"]["lm"][:N_LM]
    x0, y0 = lm.min(0)
    x1, y1 = lm.max(0)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    side = max(x1 - x0, y1 - y0) * 1.18
    M = np.array([[TEX / side, 0, TEX / 2 - cx * TEX / side], [0, TEX / side, TEX / 2 - cy * TEX / side]])
    crop = cv2.warpAffine(img, M, (TEX, TEX), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    L2 = lm * (TEX / side) + np.array([TEX / 2 - cx * TEX / side, TEX / 2 - cy * TEX / side])
    oval = np.round(L2[pc.FACE_OVAL]).astype(np.int32)
    mask = np.zeros((TEX, TEX), np.float32)
    cv2.fillPoly(mask, [oval], 1.0)
    crop = pc.paint_over_objects_below_mouth(crop, mask, {"lm": L2}, np.eye(2, 3))
    crop = pc.color_correct(crop, mask)
    if ojeras > 0:
        crop = lighten_under_eyes(crop, L2, ojeras)
    crop = cv2.bilateralFilter(crop, 7, 30, 7)
    if calido > 0:
        lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).astype(np.float32)
        lab[..., 1] += 3 * calido
        lab[..., 2] += 7 * calido
        crop = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    # cejas y ojos nítidos (máscara de enfoque suave) + brillito en los ojos
    blur = cv2.GaussianBlur(crop, (0, 0), 2.0)
    crop = cv2.addWeighted(crop, 1.45, blur, -0.45, 0)
    lm_all = tex_c["f"]["lm"]
    if len(lm_all) >= 478:
        L_all = lm_all * (TEX / side) + np.array([TEX / 2 - cx * TEX / side, TEX / 2 - cy * TEX / side])
        crop = catchlights(crop, L_all)
    # un poco más de color (la luz pareja la deja algo gris; en el juego con tone mapping se lava)
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] = np.clip(hsv[..., 1] * 1.18, 0, 255)
    crop = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
    fw = np.linalg.norm(L2[234] - L2[454])
    k = max(3, int(fw * 0.05)) | 1
    inner = cv2.erode(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k * 2 + 1, k * 2 + 1)))
    # piel: mediana de la franja 40-90 % de luminancia dentro de la cara (sin barba, cejas, ojos ni brillos)
    px = crop[inner > 0.5].astype(np.float32)
    Lp = px @ np.array([0.11, 0.59, 0.3])
    band = px[(Lp >= np.percentile(Lp, 40)) & (Lp <= np.percentile(Lp, 90))]
    skin_bgr = np.median(band, axis=0)
    # funde a piel lisa desde un poco adentro del óvalo (el borde del óvalo trae fondo / pelo / sombra)
    a = cv2.GaussianBlur(inner, (0, 0), fw * 0.035)[..., None]
    tex = (crop.astype(np.float32) * a + skin_bgr[None, None, :] * (1 - a)).astype(np.uint8)

    # boca: rellenar el hueco entre los labios (se ve la sonrisa de la foto) y cerrar cualquier otro agujero
    loops = boundary_loops(tris)
    outer = max(loops, key=len)
    V = np.vstack([V, np.zeros((0, 3))])
    uv = np.c_[L2[:, 0] / TEX, 1 - L2[:, 1] / TEX]
    extra_t = []
    for lp in loops:
        if lp is outer:
            continue
        c = V[lp].mean(0) - np.array([0, 0, 0.08])
        V = np.vstack([V, c])
        uv = np.vstack([uv, uv[lp].mean(0)])
        ci = len(V) - 1
        for i in range(len(lp)):
            t = [lp[i], lp[(i + 1) % len(lp)], ci]
            nn = np.cross(V[t[1]] - V[t[0]], V[t[2]] - V[t[0]])
            extra_t.append(t if nn[2] >= 0 else [t[0], t[2], t[1]])
    if extra_t:
        tris = np.vstack([tris, np.array(extra_t, np.int32)])
    # contorno ordenado en sentido antihorario visto de frente
    o = outer
    area = sum(V[o[i]][0] * V[o[(i + 1) % len(o)]][1] - V[o[(i + 1) % len(o)]][0] * V[o[i]][1] for i in range(len(o)))
    if area < 0:
        o = o[::-1]
    i10 = o.index(10)
    o = o[i10:] + o[:i10]  # empieza en el centro de la frente

    out_dir.mkdir(parents=True, exist_ok=True)
    pid = folder.name
    jpg = out_dir / f"{pid}.head.jpg"
    cv2.imwrite(str(jpg), tex, [cv2.IMWRITE_JPEG_QUALITY, 88])
    data = {
        "version": 1,
        "units": "distancia entre ojos = 1; x derecha, y arriba, z hacia adelante",
        "v": np.round(V, 4).ravel().tolist(),
        "uv": np.round(uv, 4).ravel().tolist(),
        "idx": tris.ravel().tolist(),
        "oval": [int(i) for i in o],
        "skin": [int(skin_bgr[2]), int(skin_bgr[1]), int(skin_bgr[0])],
        "hair": hair_color(img, lm),
        "photos": len(good),
    }
    (out_dir / f"{pid}.head.json").write_text(json.dumps(data, separators=(",", ":")))
    print(f"  => {jpg.relative_to(ROOT) if jpg.is_relative_to(ROOT) else jpg} + .head.json  ({len(V)} vértices, {len(tris)} triángulos, piel {data['skin']}, pelo {data['hair']})")
    if preview:
        preview.mkdir(parents=True, exist_ok=True)
        dbg = tex.copy()
        for t in tris[::3]:
            pts = np.round(np.c_[uv[t, 0] * TEX, (1 - uv[t, 1]) * TEX]).astype(np.int32)
            cv2.polylines(dbg, [pts], True, (0, 255, 0), 1)
        side_v = np.zeros((TEX, TEX, 3), np.uint8)
        for (y, z) in V[:, 1:3]:
            cv2.circle(side_v, (int(TEX / 2 + z * 70), int(TEX / 2 - y * 70)), 1, (255, 255, 255), -1)
        cv2.imwrite(str(preview / f"{pid}-head.jpg"), np.hstack([tex, dbg, side_v]))
    return data


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", default=str(ROOT / "fotos-originales"))
    ap.add_argument("--output", default=str(ROOT / "public" / "faces"))
    ap.add_argument("--ids", nargs="*")
    ap.add_argument("--z", type=float, default=1.0, help="escala de la profundidad (menos = cara más plana/suave)")
    ap.add_argument("--foto", help="foto para la textura (nombre de archivo); si no, la mejor frontal")
    ap.add_argument("--nene", action="store_true", help="leve deformación infantil (frente alta, mentón corto, ojos +8%%)")
    ap.add_argument("--ojeras", type=float, default=0.0, help="aclarar ojeras/cuencas (0..1)")
    ap.add_argument("--calido", type=float, default=0.0, help="tono más cálido (0..1)")
    ap.add_argument("--luz", type=float, help=f"luminancia media de la piel (por defecto {pc.TARGET_L})")
    ap.add_argument("--preview")
    a = ap.parse_args()
    if a.luz:
        pc.TARGET_L = a.luz
    inp = Path(a.input)
    det = pc.Detector()
    for d in sorted(x for x in inp.iterdir() if x.is_dir() and not x.name.startswith("_")):
        if a.ids and d.name not in a.ids:
            continue
        print(f"[{d.name}]")
        build(det, d, Path(a.output), a.z, Path(a.preview) if a.preview else None, a.foto, a.nene, a.ojeras, a.calido)


if __name__ == "__main__":
    main()
