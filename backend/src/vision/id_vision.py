#!/usr/bin/env python3
"""
Credo Local Vision Engine — 100% Self-Hosted (Zero External APIs)
- Multi-pass OpenCV preprocessing + Tesseract OCR using per-country JSON molds
- OpenCV YuNet face detection + SFace 128-D biometric face verification
"""

import json
import os
import subprocess
import sys
import tempfile

import cv2
import numpy as np

MODELS_DIR = os.environ.get("CREDO_VISION_MODELS_DIR", "/app/models")
YUNET_MODEL = os.path.join(MODELS_DIR, "face_detection_yunet_2023mar.onnx")
SFACE_MODEL = os.path.join(MODELS_DIR, "face_recognition_sface_2021dec.onnx")

# Calibrated thresholds for printed ID photo vs live phone selfie (OpenCV SFace)
COSINE_MATCH_THRESHOLD = float(os.environ.get("CREDO_FACE_COSINE_THRESHOLD", "0.31"))
L2_MATCH_THRESHOLD = float(os.environ.get("CREDO_FACE_L2_THRESHOLD", "1.18"))


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def resize_max(img, max_dim=1800):
    h, w = img.shape[:2]
    longest = max(h, w)
    if longest <= max_dim:
        return img
    scale = max_dim / float(longest)
    return cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)


def compute_image_quality(img):
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if len(img.shape) == 3 else img
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(np.mean(gray))
    ok = (min(w, h) >= 240) and (20.0 <= brightness <= 248.0) and (blur_score >= 12.0)
    return {
        "width": int(w),
        "height": int(h),
        "blur_score": round(blur_score, 2),
        "brightness": round(brightness, 2),
        "ok": bool(ok),
    }


def load_face_models():
    if not os.path.exists(YUNET_MODEL) or not os.path.exists(SFACE_MODEL):
        raise FileNotFoundError(
            f"Missing ONNX face models in {MODELS_DIR} (expected {YUNET_MODEL} and {SFACE_MODEL})"
        )
    detector = cv2.FaceDetectorYN.create(
        model=YUNET_MODEL,
        config="",
        input_size=(320, 320),
        score_threshold=0.55,
        nms_threshold=0.3,
        top_k=50,
    )
    recognizer = cv2.FaceRecognizerSF.create(model=SFACE_MODEL, config="")
    return detector, recognizer


def detect_faces_in_image(detector, img, score_threshold=0.55):
    h, w = img.shape[:2]
    if h < 40 or w < 40:
        return []
    detector.setScoreThreshold(score_threshold)
    detector.setInputSize((w, h))
    _, faces = detector.detect(img)
    if faces is None or len(faces) == 0:
        return []
    return list(faces)


def crop_roi(img, box, pad=0.06):
    if not box:
        return None
    h, w = img.shape[:2]
    x1 = max(0, int((float(box.get("x", 0)) - pad) * w))
    y1 = max(0, int((float(box.get("y", 0)) - pad) * h))
    x2 = min(w, int((float(box.get("x", 0)) + float(box.get("w", 1)) + pad) * w))
    y2 = min(h, int((float(box.get("y", 0)) + float(box.get("h", 1)) + pad) * h))
    if x2 - x1 < 24 or y2 - y1 < 24:
        return None
    return img[y1:y2, x1:x2]


def extract_best_id_face(img, photo_box, detector, recognizer):
    """
    Detect portrait face on ID card across rotations (0, 90, 270, 180) and
    also check upscaled mold photoBox ROI for crisp small-portrait detection.
    Returns (best_oriented_img, rotation_deg, face_info_dict).
    """
    rotations = [
        (0, None),
        (90, cv2.ROTATE_90_CLOCKWISE),
        (270, cv2.ROTATE_90_COUNTERCLOCKWISE),
        (180, cv2.ROTATE_180),
    ]

    best_overall = None

    for deg, rot_code in rotations:
        cand_img = img if rot_code is None else cv2.rotate(img, rot_code)
        ch, cw = cand_img.shape[:2]

        # 1. Try targeted mold photoBox ROI upscaled (handles small printed portraits cleanly)
        if photo_box:
            roi = crop_roi(cand_img, photo_box, pad=0.10)
            if roi is not None:
                rh, rw = roi.shape[:2]
                scale = max(1.0, 420.0 / max(1, min(rh, rw)))
                scale = min(scale, 3.0)
                roi_up = cv2.resize(roi, (int(rw * scale), int(rh * scale)), interpolation=cv2.INTER_CUBIC)
                # Mild CLAHE on L channel to reduce lamination glare
                lab = cv2.cvtColor(roi_up, cv2.COLOR_BGR2LAB)
                l_ch, a_ch, b_ch = cv2.split(lab)
                l_ch = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(l_ch)
                roi_enh = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
                faces_roi = detect_faces_in_image(detector, roi_enh, score_threshold=0.52)
                if not faces_roi:
                    faces_roi = detect_faces_in_image(detector, roi_up, score_threshold=0.48)
                if faces_roi:
                    # Pick highest confidence * sqrt(area)
                    faces_roi.sort(key=lambda f: float(f[-1]) * np.sqrt(max(1.0, float(f[2]) * float(f[3]))), reverse=True)
                    f = faces_roi[0]
                    conf = float(f[-1])
                    if conf >= 0.50:
                        aligned = recognizer.alignCrop(roi_up, f)
                        emb = recognizer.feature(aligned).flatten().astype(float).tolist()
                        best_overall = (
                            cand_img,
                            deg,
                            {
                                "detected": True,
                                "confidence": round(conf, 4),
                                "count": len(faces_roi),
                                "source": "mold_roi",
                                "embedding": emb,
                            },
                        )
                        if deg == 0 and conf >= 0.65:
                            return best_overall

        # 2. Try full-card detection (catches alternate editions or slightly shifted framing)
        faces_full = detect_faces_in_image(detector, cand_img, score_threshold=0.55)
        if faces_full:
            faces_full.sort(key=lambda f: float(f[-1]) * np.sqrt(max(1.0, float(f[2]) * float(f[3]))), reverse=True)
            f = faces_full[0]
            conf = float(f[-1])
            fw, fh = float(f[2]), float(f[3])
            if conf >= 0.55 and fw >= cw * 0.06 and fh >= ch * 0.08:
                aligned = recognizer.alignCrop(cand_img, f)
                emb = recognizer.feature(aligned).flatten().astype(float).tolist()
                candidate_tuple = (
                    cand_img,
                    deg,
                    {
                        "detected": True,
                        "confidence": round(conf, 4),
                        "count": len(faces_full),
                        "source": "full_card",
                        "box": [
                            round(float(f[0]) / cw, 4),
                            round(float(f[1]) / ch, 4),
                            round(fw / cw, 4),
                            round(fh / ch, 4),
                        ],
                        "embedding": emb,
                    },
                )
                if best_overall is None or conf > best_overall[2]["confidence"]:
                    best_overall = candidate_tuple
                if deg == 0 and conf >= 0.72:
                    return best_overall

    if best_overall is not None:
        return best_overall

    return (
        img,
        0,
        {
            "detected": False,
            "confidence": 0.0,
            "count": 0,
            "source": "none",
            "embedding": [],
        },
    )


def get_available_tesseract_langs():
    try:
        res = subprocess.run(
            ["tesseract", "--list-langs"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        lines = [l.strip() for l in (res.stdout or "").splitlines() if l.strip()]
        return set(lines[1:]) if len(lines) > 1 else {"spa", "eng"}
    except Exception:
        return {"spa", "eng"}


def resolve_ocr_langs(requested_langs, available_langs):
    parts = [p.strip() for p in str(requested_langs or "spa").split("+") if p.strip()]
    kept = [p for p in parts if p in available_langs]
    if not kept:
        if "spa" in available_langs:
            kept.append("spa")
        elif "eng" in available_langs:
            kept.append("eng")
    return "+".join(kept) if kept else "eng"


def preprocess_for_ocr(img, upscale=1.0, binarize=False):
    work = img
    if upscale > 1.01:
        h, w = work.shape[:2]
        work = cv2.resize(work, (int(w * upscale), int(h * upscale)), interpolation=cv2.INTER_CUBIC)
    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY) if len(work.shape) == 3 else work
    # Bilateral filter keeps sharp text edges while suppressing holographic background noise
    denoised = cv2.bilateralFilter(gray, 5, 45, 45)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8)).apply(denoised)
    blur = cv2.GaussianBlur(clahe, (0, 0), 1.2)
    sharp = cv2.addWeighted(clahe, 1.5, blur, -0.5, 0)
    if binarize:
        return cv2.adaptiveThreshold(
            sharp, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11
        )
    return sharp


def run_tesseract(img_arr, langs="spa", psm=6, extra_args=None):
    fd, tmp_path = tempfile.mkstemp(prefix="credo_ocr_", suffix=".png")
    os.close(fd)
    try:
        cv2.imwrite(tmp_path, img_arr)
        cmd = ["tesseract", tmp_path, "stdout", "-l", langs, "--psm", str(psm)]
        if extra_args:
            cmd.extend(extra_args)
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=14, check=False)
        return (res.stdout or "").strip()
    except Exception:
        return ""
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def cmd_scan_id(image_path, templates_path, country_code):
    img = cv2.imread(image_path)
    if img is None:
        emit({"ok": False, "error": "INVALID_IMAGE", "message": "No se pudo decodificar la imagen."})
        return

    img = resize_max(img, 1800)
    quality = compute_image_quality(img)

    # Load selected country template (if available)
    tpl = None
    try:
        with open(templates_path, "r", encoding="utf-8") as f:
            catalog = json.load(f)
        code_up = str(country_code or "DO").strip().upper()
        for c in catalog.get("countries", []):
            if c.get("code") == code_up:
                tpl = c
                break
        if tpl is None and catalog.get("countries"):
            tpl = catalog["countries"][0]
    except Exception:
        tpl = None

    mold = (tpl or {}).get("mold") or {}
    photo_box = mold.get("photoBox")
    id_num_box = mold.get("idNumberBox")
    name_box = mold.get("nameBox")
    mrz_box = mold.get("mrzBox")

    # 1. Face detection + auto-orientation
    detector, recognizer = load_face_models()
    oriented_img, rotation_deg, face_info = extract_best_id_face(img, photo_box, detector, recognizer)

    # 2. Multi-pass OpenCV + Tesseract OCR
    avail_langs = get_available_tesseract_langs()
    langs = resolve_ocr_langs((tpl or {}).get("ocrLangs", "spa"), avail_langs)

    # Upscale card slightly if small so OCR fonts are crisp
    oh, ow = oriented_img.shape[:2]
    base_scale = 1.4 if max(oh, ow) < 1100 else 1.0
    prep_full = preprocess_for_ocr(oriented_img, upscale=base_scale, binarize=False)

    pass_full_6 = run_tesseract(prep_full, langs=langs, psm=6)
    pass_full_11 = run_tesseract(prep_full, langs=langs, psm=11)
    full_text = "\n".join(p for p in [pass_full_6, pass_full_11] if p).strip()

    # Targeted Mold ROI: ID Number zone
    number_zone_text = ""
    if id_num_box:
        roi_num = crop_roi(oriented_img, id_num_box, pad=0.07)
        if roi_num is not None:
            prep_num = preprocess_for_ocr(roi_num, upscale=2.2, binarize=False)
            prep_num_bin = preprocess_for_ocr(roi_num, upscale=2.2, binarize=True)
            t1 = run_tesseract(prep_num, langs=langs, psm=6)
            t2 = run_tesseract(prep_num_bin, langs=langs, psm=6)
            number_zone_text = "\n".join(p for p in [t1, t2] if p).strip()

    # Targeted Mold ROI: Name zone (tight pad so portrait collar/border never bleeds into name text)
    name_zone_text = ""
    if name_box:
        roi_name = crop_roi(oriented_img, name_box, pad=0.02)
        if roi_name is not None:
            prep_name = preprocess_for_ocr(roi_name, upscale=2.0, binarize=False)
            t1 = run_tesseract(prep_name, langs=langs, psm=6)
            t2 = run_tesseract(prep_name, langs=langs, psm=11)
            name_zone_text = "\n".join(p for p in [t1, t2] if p).strip()

    # Optional MRZ strip OCR (for passports or cards containing '<<')
    mrz_zone_text = ""
    if mrz_box or ("<<" in full_text):
        box_for_mrz = mrz_box or {"x": 0.02, "y": 0.65, "w": 0.96, "h": 0.33}
        roi_mrz = crop_roi(oriented_img, box_for_mrz, pad=0.03)
        if roi_mrz is not None:
            prep_mrz = preprocess_for_ocr(roi_mrz, upscale=2.0, binarize=False)
            mrz_lang = "eng" if "eng" in avail_langs else langs
            mrz_zone_text = run_tesseract(
                prep_mrz,
                langs=mrz_lang,
                psm=6,
                extra_args=["-c", "tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<"],
            )

    emit(
        {
            "ok": True,
            "rotation_applied": rotation_deg,
            "image_quality": quality,
            "face": face_info,
            "ocr": {
                "langs_used": langs,
                "full_text": full_text[:4000],
                "number_zone_text": number_zone_text[:1000],
                "name_zone_text": name_zone_text[:1000],
                "mrz_zone_text": mrz_zone_text[:1000],
            },
        }
    )


def cmd_verify_selfie(selfie_path, id_embedding_json_path):
    img = cv2.imread(selfie_path)
    if img is None:
        emit({"ok": False, "matched": False, "reason": "INVALID_IMAGE", "message": "No se pudo leer la foto de selfie."})
        return

    with open(id_embedding_json_path, "r", encoding="utf-8") as f:
        id_emb_raw = json.load(f)

    if not isinstance(id_emb_raw, list) or len(id_emb_raw) < 64:
        emit(
            {
                "ok": False,
                "matched": False,
                "reason": "MISSING_ID_FACE",
                "message": "No hay vector facial de la cédula. Escanea tu documento primero.",
            }
        )
        return

    id_emb = np.array(id_emb_raw, dtype=np.float32).reshape(1, -1)
    img = resize_max(img, 1400)
    quality = compute_image_quality(img)

    if quality["brightness"] < 22.0:
        emit(
            {
                "ok": True,
                "matched": False,
                "reason": "SELFIE_TOO_DARK",
                "confidence_pct": 0,
                "face_count": 0,
                "quality": quality,
                "message": "La selfie está demasiado oscura. Busca un lugar con mejor luz e inténtalo de nuevo.",
            }
        )
        return

    detector, recognizer = load_face_models()

    # Try 0°, then 90°/270° in case mobile EXIF rotated the selfie
    faces = []
    chosen_img = img
    for rot_code in [None, cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_90_COUNTERCLOCKWISE]:
        cand = img if rot_code is None else cv2.rotate(img, rot_code)
        found = detect_faces_in_image(detector, cand, score_threshold=0.62)
        if found:
            faces = found
            chosen_img = cand
            break

    if not faces:
        emit(
            {
                "ok": True,
                "matched": False,
                "reason": "NO_FACE_IN_SELFIE",
                "confidence_pct": 0,
                "face_count": 0,
                "quality": quality,
                "message": "No detectamos tu rostro en la selfie. Mira de frente a la cámara sin cubrir tu cara.",
            }
        )
        return

    # Sort by face area descending
    faces.sort(key=lambda f: float(f[2]) * float(f[3]), reverse=True)
    primary = faces[0]
    primary_area = float(primary[2]) * float(primary[3])
    ch, cw = chosen_img.shape[:2]

    # Reject if another prominent person appears in frame
    significant_faces = [f for f in faces if (float(f[2]) * float(f[3])) >= primary_area * 0.35]
    if len(significant_faces) > 1:
        emit(
            {
                "ok": True,
                "matched": False,
                "reason": "MULTIPLE_FACES",
                "confidence_pct": 0,
                "face_count": len(significant_faces),
                "quality": quality,
                "message": "Detectamos más de un rostro en la selfie. Tómala solo tú frente a la cámara.",
            }
        )
        return

    if float(primary[2]) < cw * 0.13:
        emit(
            {
                "ok": True,
                "matched": False,
                "reason": "FACE_TOO_FAR",
                "confidence_pct": 0,
                "face_count": 1,
                "quality": quality,
                "message": "Tu rostro está muy lejos. Acércate a la cámara hasta llenar el óvalo guía.",
            }
        )
        return

    aligned_selfie = recognizer.alignCrop(chosen_img, primary)
    selfie_emb = recognizer.feature(aligned_selfie)

    cosine = float(recognizer.match(id_emb, selfie_emb, cv2.FaceRecognizerSF_FR_COSINE))
    l2 = float(recognizer.match(id_emb, selfie_emb, cv2.FaceRecognizerSF_FR_NORM_L2))

    matched = bool((cosine >= COSINE_MATCH_THRESHOLD) and (l2 <= L2_MATCH_THRESHOLD))

    # Map cosine similarity [-0.1..0.75] smoothly to an intuitive 0..99% score
    if cosine <= 0.05:
        pct = max(0, int(round((cosine + 0.1) * 80)))
    elif cosine < COSINE_MATCH_THRESHOLD:
        pct = int(round(15 + ((cosine - 0.05) / max(0.01, COSINE_MATCH_THRESHOLD - 0.05)) * 49))
    else:
        pct = int(round(68 + min(1.0, (cosine - COSINE_MATCH_THRESHOLD) / 0.35) * 31))
    pct = max(0, min(99, pct))

    if matched:
        msg = f"Identidad biométrica confirmada ({pct}% de coincidencia con tu documento)."
        reason = "FACE_MATCHED"
    else:
        msg = (
            f"El rostro de la selfie no coincide suficientemente con la foto del documento ({pct}%). "
            "Quítate lentes oscuros o gorra, busca luz frontal y vuelve a intentarlo."
        )
        reason = "FACE_MISMATCH"

    emit(
        {
            "ok": True,
            "matched": matched,
            "reason": reason,
            "similarity_cosine": round(cosine, 4),
            "l2_distance": round(l2, 4),
            "confidence_pct": pct,
            "face_count": 1,
            "face_confidence": round(float(primary[-1]), 4),
            "quality": quality,
            "message": msg,
        }
    )


def main():
    if len(sys.argv) < 2:
        emit({"ok": False, "error": "USAGE", "message": "Usage: id_vision.py <scan-id|verify-selfie> ..."})
        sys.exit(1)

    cmd = sys.argv[1]
    try:
        if cmd == "scan-id" and len(sys.argv) >= 5:
            cmd_scan_id(sys.argv[2], sys.argv[3], sys.argv[4])
        elif cmd == "verify-selfie" and len(sys.argv) >= 4:
            cmd_verify_selfie(sys.argv[2], sys.argv[3])
        else:
            emit({"ok": False, "error": "BAD_ARGS", "message": f"Invalid command or args: {cmd}"})
            sys.exit(1)
    except Exception as exc:
        emit({"ok": False, "error": "VISION_ERROR", "message": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
