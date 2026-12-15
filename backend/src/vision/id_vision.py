#!/usr/bin/env python3
"""
Credo Local Vision Engine — 100% Self-Hosted (Zero External APIs)
- Automatic ID card localization (handles uncropped vertical phone photos & desk backgrounds!)
- Multi-pass OpenCV preprocessing + Tesseract OCR using per-country JSON molds (incl. Nueva Cédula Dominicana 2025/2026 + 2014)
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
    ok = (min(w, h) >= 220) and (20.0 <= brightness <= 248.0) and (blur_score >= 10.0)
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


def crop_roi(img, box, pad=0.04):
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
    Detect primary portrait face on ID card across rotations (0, 90, 270, 180).
    Uses area-weighted scoring so small CLI hologram ghost portraits (e.g., on the right of the
    new 2026 Dominican polycarbonate cedula) never override the primary portrait!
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

        # 1. Full-frame detection first (works whether card is tightly cropped OR sitting inside a vertical 1080x1920 photo!)
        faces_full = detect_faces_in_image(detector, cand_img, score_threshold=0.55)
        if faces_full:
            # Prefer larger real portrait over tiny secondary hologram CLI face
            faces_full.sort(key=lambda f: float(f[-1]) * float(f[2]) * float(f[3]), reverse=True)
            f = faces_full[0]
            conf = float(f[-1])
            fw, fh = float(f[2]), float(f[3])
            if conf >= 0.55 and fw >= cw * 0.04 and fh >= ch * 0.04:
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
                if best_overall is None or (conf * fw * fh) > (
                    best_overall[2]["confidence"]
                    * (best_overall[2].get("box", [0, 0, 0.1, 0.1])[2] * cw)
                    * (best_overall[2].get("box", [0, 0, 0.1, 0.1])[3] * ch)
                ):
                    best_overall = candidate_tuple
                if deg == 0 and conf >= 0.72:
                    return best_overall

        # 2. Upscaled targeted mold photoBox ROI (great when card fills frame and portrait is small/laminated)
        if photo_box and (cw / max(1.0, float(ch))) >= 1.1:
            roi = crop_roi(cand_img, photo_box, pad=0.10)
            if roi is not None:
                rh, rw = roi.shape[:2]
                scale = min(3.0, max(1.0, 420.0 / max(1, min(rh, rw))))
                roi_up = cv2.resize(roi, (int(rw * scale), int(rh * scale)), interpolation=cv2.INTER_CUBIC)
                lab = cv2.cvtColor(roi_up, cv2.COLOR_BGR2LAB)
                l_ch, a_ch, b_ch = cv2.split(lab)
                l_ch = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(l_ch)
                roi_enh = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
                faces_roi = detect_faces_in_image(detector, roi_enh, score_threshold=0.52)
                if not faces_roi:
                    faces_roi = detect_faces_in_image(detector, roi_up, score_threshold=0.48)
                if faces_roi:
                    faces_roi.sort(key=lambda f: float(f[-1]) * float(f[2]) * float(f[3]), reverse=True)
                    f = faces_roi[0]
                    conf = float(f[-1])
                    if conf >= 0.50:
                        aligned = recognizer.alignCrop(roi_up, f)
                        emb = recognizer.feature(aligned).flatten().astype(float).tolist()
                        roi_tuple = (
                            cand_img,
                            deg,
                            {
                                "detected": True,
                                "confidence": round(conf, 4),
                                "count": len(faces_roi),
                                "source": "mold_roi",
                                "box": [
                                    round(float(photo_box.get("x", 0.05)), 4),
                                    round(float(photo_box.get("y", 0.20)), 4),
                                    round(float(photo_box.get("w", 0.28)), 4),
                                    round(float(photo_box.get("h", 0.52)), 4),
                                ],
                                "embedding": emb,
                            },
                        )
                        if best_overall is None or conf > best_overall[2]["confidence"]:
                            best_overall = roi_tuple
                        if deg == 0 and conf >= 0.68:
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
            "box": None,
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


def run_tesseract_tsv(img_arr, langs="spa", psm=11):
    fd, tmp_path = tempfile.mkstemp(prefix="credo_tsv_", suffix=".png")
    os.close(fd)
    try:
        cv2.imwrite(tmp_path, img_arr)
        res = subprocess.run(
            ["tesseract", tmp_path, "stdout", "-l", langs, "--psm", str(psm), "tsv"],
            capture_output=True,
            text=True,
            timeout=14,
            check=False,
        )
        tokens = []
        for line in (res.stdout or "").splitlines()[1:]:
            parts = line.split("\t")
            if len(parts) < 12:
                continue
            txt = parts[11].strip()
            if not txt:
                continue
            try:
                conf = float(parts[10])
                x, y, bw, bh = int(parts[6]), int(parts[7]), int(parts[8]), int(parts[9])
            except ValueError:
                continue
            # Keep real legible alphanumeric tokens (skip tiny stray punctuation dots on table background!)
            alnum_len = sum(ch.isalnum() for ch in txt)
            if conf >= 45.0 and alnum_len >= 2:
                tokens.append((x, y, bw, bh, conf, txt))
        return tokens
    except Exception:
        return []
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def localize_card_in_frame(img, face_box_norm, langs="spa", target_ar=1.586):
    """
    When a user uploads or snaps an uncropped/vertical phone photo (e.g. 1080x1920 with table above/below),
    automatically localize the horizontal ID card using the dense OCR text + primary face cluster!
    Returns (card_img, was_cropped).
    """
    h, w = img.shape[:2]
    frame_ar = w / max(1.0, float(h))

    # If the image is already close to ID-1 horizontal framing, check quickly whether margins are large
    # Vertical portrait photos (frame_ar < 1.15) ALWAYS contain huge desk margins above/below the card!
    need_localize = frame_ar < 1.22 or frame_ar > 2.15

    # Run TSV localization when needed (also helps slightly zoomed-out landscape photos!)
    prep_loc = preprocess_for_ocr(img, upscale=1.0, binarize=False)
    tokens = run_tesseract_tsv(prep_loc, langs=langs, psm=11)

    if len(tokens) < 4:
        return img, False

    # Filter spatial outliers via median + IQR on y-centers so stray desk/background text never skews crop
    y_centers = np.array([t[1] + t[3] * 0.5 for t in tokens], dtype=np.float32)
    x_centers = np.array([t[0] + t[2] * 0.5 for t in tokens], dtype=np.float32)
    med_y = float(np.median(y_centers))
    med_x = float(np.median(x_centers))

    # Expected max card height/width around the text cluster
    # For vertical photos (e.g. 1080x1920), card height is at most ~w / 1.15
    max_card_h = min(float(h), max(float(w) / 1.15, float(h) * 0.48))
    max_card_w = float(w)

    inliers = [
        t
        for t in tokens
        if abs((t[1] + t[3] * 0.5) - med_y) <= max_card_h * 0.62
        and abs((t[0] + t[2] * 0.5) - med_x) <= max_card_w * 0.55
    ]
    if len(inliers) < 4:
        inliers = tokens

    x1 = min(t[0] for t in inliers)
    y1 = min(t[1] for t in inliers)
    x2 = max(t[0] + t[2] for t in inliers)
    y2 = max(t[1] + t[3] for t in inliers)

    # Include primary portrait face inside the bounding box if close to the text cluster
    if face_box_norm and len(face_box_norm) == 4:
        fx1 = int(face_box_norm[0] * w)
        fy1 = int(face_box_norm[1] * h)
        fx2 = int((face_box_norm[0] + face_box_norm[2]) * w)
        fy2 = int((face_box_norm[1] + face_box_norm[3]) * h)
        if abs(((fy1 + fy2) * 0.5) - med_y) <= max_card_h * 0.65:
            x1 = min(x1, fx1)
            y1 = min(y1, fy1)
            x2 = max(x2, fx2)
            y2 = max(y2, fy2)

    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)

    # Check if text+face occupies a sub-region (meaning there's substantial background around the card)
    height_frac = bh / float(h)
    width_frac = bw / float(w)
    if not need_localize and height_frac >= 0.72 and width_frac >= 0.72:
        return img, False

    # Add natural card margins around the inner content box (~10% left/right, ~10% top/bottom)
    pad_x = int(bw * 0.11)
    pad_y_top = int(bh * 0.13)
    pad_y_bot = int(bh * 0.10)

    cx1 = max(0, x1 - pad_x)
    cx2 = min(w, x2 + pad_x)
    cy1 = max(0, y1 - pad_y_top)
    cy2 = min(h, y2 + pad_y_bot)

    crop_w = cx2 - cx1
    crop_h = cy2 - cy1
    if crop_w < 240 or crop_h < 150:
        return img, False

    # Gently harmonize crop toward target_ar (~1.586) without clipping content
    cur_ar = crop_w / float(crop_h)
    if cur_ar > target_ar * 1.18:
        desired_h = int(crop_w / target_ar)
        extra = max(0, desired_h - crop_h)
        cy1 = max(0, cy1 - extra // 2)
        cy2 = min(h, cy2 + (extra - extra // 2))
    elif cur_ar < target_ar * 0.85:
        desired_w = int(crop_h * target_ar)
        extra = max(0, desired_w - crop_w)
        cx1 = max(0, cx1 - extra // 2)
        cx2 = min(w, cx2 + (extra - extra // 2))

    cropped = img[cy1:cy2, cx1:cx2]
    if cropped.shape[0] < 150 or cropped.shape[1] < 240:
        return img, False
    return cropped, True


def cmd_scan_id(image_path, templates_path, country_code):
    img = cv2.imread(image_path)
    if img is None:
        emit({"ok": False, "error": "INVALID_IMAGE", "message": "No se pudo decodificar la imagen."})
        return

    img = resize_max(img, 1800)
    quality = compute_image_quality(img)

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
    alt_name_box = mold.get("altNameBox")
    mrz_box = mold.get("mrzBox")
    target_ar = float((tpl or {}).get("cardAspectRatio", 1.586))

    # 1. Face detection + auto-orientation on full image
    detector, recognizer = load_face_models()
    oriented_img, rotation_deg, face_info = extract_best_id_face(img, photo_box, detector, recognizer)

    # 2. Resolve Tesseract languages
    avail_langs = get_available_tesseract_langs()
    langs = resolve_ocr_langs((tpl or {}).get("ocrLangs", "spa"), avail_langs)

    # 3. Auto-localize the ID card inside uncropped/vertical phone photos!
    card_img, card_cropped = localize_card_in_frame(
        oriented_img, face_info.get("box"), langs=langs, target_ar=target_ar
    )

    # Upscale localized card to crisp ~1500px width so small laser-engraved text reads cleanly
    ch, cw = card_img.shape[:2]
    base_scale = min(2.2, max(1.0, 1500.0 / max(1, cw)))
    prep_full = preprocess_for_ocr(card_img, upscale=base_scale, binarize=False)

    pass_full_6 = run_tesseract(prep_full, langs=langs, psm=6)
    pass_full_11 = run_tesseract(prep_full, langs=langs, psm=11)
    full_text = "\n".join(p for p in [pass_full_6, pass_full_11] if p).strip()

    # Targeted Mold ROI: ID Number zone
    number_zone_text = ""
    if id_num_box:
        roi_num = crop_roi(card_img, id_num_box, pad=0.05)
        if roi_num is not None:
            prep_num = preprocess_for_ocr(roi_num, upscale=2.4, binarize=False)
            prep_num_bin = preprocess_for_ocr(roi_num, upscale=2.4, binarize=True)
            t1 = run_tesseract(prep_num, langs=langs, psm=6)
            t2 = run_tesseract(prep_num_bin, langs=langs, psm=6)
            number_zone_text = "\n".join(p for p in [t1, t2] if p).strip()

    # Targeted Mold ROI: Primary Name zone (e.g., Nueva Cédula Dominicana right column!)
    name_zone_text = ""
    if name_box:
        roi_name = crop_roi(card_img, name_box, pad=0.03)
        if roi_name is not None:
            prep_name = preprocess_for_ocr(roi_name, upscale=2.4, binarize=False)
            t1 = run_tesseract(prep_name, langs=langs, psm=6)
            t2 = run_tesseract(prep_name, langs=langs, psm=11)
            name_zone_text = "\n".join(p for p in [t1, t2] if p).strip()

    # Optional Alternate Name zone (e.g., Classic 2014 Dominican Cédula bottom-left block!)
    alt_name_zone_text = ""
    if alt_name_box:
        roi_alt = crop_roi(card_img, alt_name_box, pad=0.02)
        if roi_alt is not None:
            prep_alt = preprocess_for_ocr(roi_alt, upscale=2.2, binarize=False)
            alt_name_zone_text = run_tesseract(prep_alt, langs=langs, psm=6)

    # Optional MRZ strip OCR (for passports or cards containing '<<')
    mrz_zone_text = ""
    if mrz_box or ("<<" in full_text):
        box_for_mrz = mrz_box or {"x": 0.02, "y": 0.65, "w": 0.96, "h": 0.33}
        roi_mrz = crop_roi(card_img, box_for_mrz, pad=0.03)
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
            "card_cropped": bool(card_cropped),
            "card_size": [int(cw), int(ch)],
            "image_quality": quality,
            "face": face_info,
            "ocr": {
                "langs_used": langs,
                "full_text": full_text[:4000],
                "number_zone_text": number_zone_text[:1000],
                "name_zone_text": name_zone_text[:1000],
                "alt_name_zone_text": alt_name_zone_text[:1000],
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

    faces.sort(key=lambda f: float(f[2]) * float(f[3]), reverse=True)
    primary = faces[0]
    primary_area = float(primary[2]) * float(primary[3])
    ch, cw = chosen_img.shape[:2]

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


def refine_peak_point(grad_mag, box_norm):
    """Find strongest structural edge centroid inside a normalized [x, y, w, h] ROI on aligned 112x112 face."""
    ih, iw = grad_mag.shape[:2]
    x0 = max(0, min(iw - 1, int(box_norm[0] * iw)))
    y0 = max(0, min(ih - 1, int(box_norm[1] * ih)))
    x1 = max(x0 + 1, min(iw, int((box_norm[0] + box_norm[2]) * iw)))
    y1 = max(y0 + 1, min(ih, int((box_norm[1] + box_norm[3]) * ih)))
    patch = grad_mag[y0:y1, x0:x1]
    total = float(np.sum(patch))
    if total <= 1e-6:
        cx = box_norm[0] + box_norm[2] * 0.5
        cy = box_norm[1] + box_norm[3] * 0.5
        return [round(float(np.clip(cx, 0.0, 1.0)), 4), round(float(np.clip(cy, 0.0, 1.0)), 4)]
    ys, xs = np.mgrid[y0:y1, x0:x1]
    cx = float(np.sum(xs * patch) / total) / float(max(1, iw - 1))
    cy = float(np.sum(ys * patch) / total) / float(max(1, ih - 1))
    return [round(float(np.clip(cx, 0.0, 1.0)), 4), round(float(np.clip(cy, 0.0, 1.0)), 4)]


def build_50_point_mesh(face_row, aligned_face):
    """Build deterministic 50-point facial landmark mesh: 5 YuNet anchor points + 45 aligned structural contours."""
    fx, fy, fw, fh = [float(face_row[i]) for i in range(4)]
    fw = max(1.0, fw)
    fh = max(1.0, fh)
    points = []
    # Points 1-5: YuNet 5 anatomical landmarks normalized inside detected face bounding box
    for idx in range(5):
        lx = (float(face_row[4 + idx * 2]) - fx) / fw
        ly = (float(face_row[5 + idx * 2]) - fy) / fh
        points.append([round(float(np.clip(lx, 0.0, 1.0)), 4), round(float(np.clip(ly, 0.0, 1.0)), 4)])

    gray = cv2.cvtColor(aligned_face, cv2.COLOR_BGR2GRAY) if len(aligned_face.shape) == 3 else aligned_face
    gx = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=3)
    grad_mag = np.sqrt(gx * gx + gy * gy)

    # 45 micro-ROIs across 9 facial regions (5+5+5+5+6+8+4+4+3 = 45 points) -> 50 total points
    regions = [
        # Left brow (5)
        (0.18, 0.25, 0.06, 0.07), (0.24, 0.23, 0.06, 0.07), (0.30, 0.22, 0.06, 0.07), (0.36, 0.23, 0.06, 0.07), (0.41, 0.25, 0.06, 0.07),
        # Right brow (5)
        (0.53, 0.25, 0.06, 0.07), (0.58, 0.23, 0.06, 0.07), (0.64, 0.22, 0.06, 0.07), (0.70, 0.23, 0.06, 0.07), (0.76, 0.25, 0.06, 0.07),
        # Left eye contour (5)
        (0.22, 0.36, 0.06, 0.06), (0.28, 0.34, 0.06, 0.05), (0.34, 0.34, 0.06, 0.05), (0.39, 0.36, 0.06, 0.06), (0.31, 0.39, 0.08, 0.05),
        # Right eye contour (5)
        (0.55, 0.36, 0.06, 0.06), (0.61, 0.34, 0.06, 0.05), (0.67, 0.34, 0.06, 0.05), (0.72, 0.36, 0.06, 0.06), (0.64, 0.39, 0.08, 0.05),
        # Nose bridge, tip & nostrils (6)
        (0.46, 0.35, 0.08, 0.07), (0.46, 0.43, 0.08, 0.07), (0.46, 0.51, 0.08, 0.07), (0.41, 0.56, 0.06, 0.06), (0.47, 0.57, 0.06, 0.06), (0.53, 0.56, 0.06, 0.06),
        # Lips upper/lower/corners (8)
        (0.32, 0.69, 0.07, 0.07), (0.39, 0.66, 0.07, 0.06), (0.46, 0.65, 0.08, 0.06), (0.54, 0.66, 0.07, 0.06),
        (0.61, 0.69, 0.07, 0.07), (0.39, 0.74, 0.07, 0.07), (0.46, 0.75, 0.08, 0.07), (0.54, 0.74, 0.07, 0.07),
        # Jaw left (4)
        (0.08, 0.44, 0.09, 0.09), (0.11, 0.56, 0.09, 0.09), (0.17, 0.68, 0.09, 0.09), (0.27, 0.79, 0.09, 0.09),
        # Jaw right (4)
        (0.83, 0.44, 0.09, 0.09), (0.80, 0.56, 0.09, 0.09), (0.74, 0.68, 0.09, 0.09), (0.64, 0.79, 0.09, 0.09),
        # Chin contour (3)
        (0.38, 0.86, 0.08, 0.09), (0.46, 0.88, 0.08, 0.09), (0.54, 0.86, 0.08, 0.09),
    ]
    for roi in regions:
        points.append(refine_peak_point(grad_mag, roi))
    return points[:50]


def cmd_extract_face_mesh(image_path):
    raw_img = cv2.imread(image_path)
    if raw_img is None:
        emit({"ok": False, "error": "INVALID_IMAGE", "message": "No se pudo leer la imagen."})
        return

    img = resize_max(raw_img, 1280)
    quality = compute_image_quality(img)
    detector, recognizer = load_face_models()

    rotations = [
        (0, None),
        (90, cv2.ROTATE_90_CLOCKWISE),
        (270, cv2.ROTATE_90_COUNTERCLOCKWISE),
        (180, cv2.ROTATE_180),
    ]
    faces = []
    chosen_img = img
    for _, rot_code in rotations:
        cand = img if rot_code is None else cv2.rotate(img, rot_code)
        found = detect_faces_in_image(detector, cand, score_threshold=0.56)
        if found:
            faces = found
            chosen_img = cand
            break

    if not faces:
        emit({
            "ok": True,
            "face_detected": False,
            "points_count": 0,
            "confidence": 0.0,
            "confidence_pct": 0,
            "points": [],
            "embedding": [],
            "quality": quality,
            "message": "No detectamos un rostro claro en la foto. Puedes tomarla de frente o usarla igualmente.",
        })
        return

    faces.sort(key=lambda f: float(f[2]) * float(f[3]) * float(f[-1]), reverse=True)
    primary = faces[0]
    conf = float(primary[-1])
    ch, cw = chosen_img.shape[:2]
    aligned = recognizer.alignCrop(chosen_img, primary)
    emb = recognizer.feature(aligned).flatten().astype(float).tolist()
    points50 = build_50_point_mesh(primary, aligned)
    conf_pct = min(99, max(60, int(round(conf * 100))))

    emit({
        "ok": True,
        "face_detected": True,
        "points_count": len(points50),
        "confidence": round(conf, 4),
        "confidence_pct": conf_pct,
        "points": points50,
        "embedding": emb,
        "box": [
            round(float(primary[0]) / max(1, cw), 4),
            round(float(primary[1]) / max(1, ch), 4),
            round(float(primary[2]) / max(1, cw), 4),
            round(float(primary[3]) / max(1, ch), 4),
        ],
        "quality": quality,
        "message": f"Rostro confirmado · Modelo cifrado de {len(points50)} puntos listo.",
    })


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
        elif cmd == "extract-face-mesh" and len(sys.argv) >= 3:
            cmd_extract_face_mesh(sys.argv[2])
        else:
            emit({"ok": False, "error": "BAD_ARGS", "message": f"Invalid command or args: {cmd}"})
            sys.exit(1)
    except Exception as exc:
        emit({"ok": False, "error": "VISION_ERROR", "message": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
