"""Non-diagnostic OCTA vessel measurements with explicit engine provenance.

The default requires ONNX. The heuristic must be explicitly selected using
OCTA_SEGMENTATION_ENGINE; it is never a fallback for a failed model.
"""
from __future__ import annotations

import base64
from datetime import datetime, timezone
from functools import lru_cache
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
from typing import Any, NamedTuple
from uuid import uuid4
import warnings

import numpy as np
from PIL import Image, ImageChops, UnidentifiedImageError

MODEL_ROOT = Path(__file__).resolve().parents[1] / "models"
PIPELINE_VERSION = "octa-measurement-2026.12.28.3"
PREPROCESSING_VERSION = "octa-luma-u16-v4"
MAX_PIXELS = 16_000_000
# Larger exports are reduced to this before any analysis: a 4000 px upload needed 626 MB and killed the 512 MB host,
# and the content gate only knows the texture of scans near their native 300-1000 px.
MAX_SIDE = 1024
MAX_BYTES = 8 * 1024 * 1024
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "TIFF"}
COLOR_FRACTION_WARNING_THRESHOLD = 0.12
ONNX_MODEL_PATHS = (
    MODEL_ROOT / "octa" / "octa_vessel_unet.onnx",
    MODEL_ROOT / "octa_vessel_unet.onnx",  # Earlier local installations.
)
ONNX_THRESHOLD = 0.5
NET_SIZE = 384  # fixed network input, see backend/train/train_octa_multi.py
TILE_MM = 6.0  # wider scans are read in 6 mm windows, the widest view the network was trained on
# The network only knows 3 and 6 mm and calls anything wider 6 mm. Half of a real 6 mm scan, cut around the FAZ, looks like
# 3 mm, so if that still looks like 6 mm the scan is wider. The threshold was chosen on one half of the people. On the others it
# flags 0 of 145 scans of 3 mm, 1 of 187 of 6 mm and 56 of 56 of 12 mm centred near the fovea (WOIVES crops), and no 12 mm
# scan gets a FAZ area any more, wherever it is centred.
# shortcut: only 19 of 112 scans of 8 and 9 mm are caught; train the network on more widths to size them.
WIDER_THAN_SIX_MM = 0.95
TESTED_SCAN_MM = (3.0, 6.0)  # scan sizes with expert-labelled vessels and FAZ; 8 and 12 mm were tested for vessels only


class OCTAInputError(ValueError):
    """The uploaded file is not a safe, readable image."""


class OCTAEngineError(RuntimeError):
    """A non-sensitive reason for unavailable segmentation."""


def _limit_side(image: Image.Image, max_side: int) -> np.ndarray:
    if max(image.size) > max_side:
        image.thumbnail((max_side, max_side), Image.Resampling.BOX)
    return np.asarray(image)


def _clipped(plane: Image.Image) -> float:
    return sum(plane.histogram()[250:]) / (plane.width * plane.height)


def _is_heat_map(rgb: np.ndarray) -> bool:
    """Density and thickness maps run from blue to red and never get dark; an OCTA scan always has dark areas."""
    red_minus_blue = rgb[..., 0] - rgb[..., 2]
    both_ends = min(float((red_minus_blue > 24).mean()), float((red_minus_blue < -24).mean())) > 0.05
    return both_ends and float(np.percentile(rgb.max(axis=2), 5)) > 0.40 * 255


def _load_grayscale(data: bytes, expected_format: str | None = None, max_side: int = MAX_SIDE) -> tuple[np.ndarray, int, int, dict[str, Any], float]:
    """Decode once, checking size before allocating pixels.

    Colour scans use the brightest channel: luma weighs red 30% and blue 11%, so scans exported in one of those
    colours looked too dark and were refused. Luma stays for near-gray images and for palettes such as orange that
    fill one channel early. Unsigned 16-bit grayscale uses a fixed 65535 divisor, never per-image contrast stretching.
    """
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data)) as image:
                width, height = image.size
                if width < 64 or height < 64:
                    raise OCTAInputError("Image must be at least 64x64 pixels.")
                if width * height > MAX_PIXELS:
                    raise OCTAInputError("Image has too many pixels.")
                if image.format not in ALLOWED_FORMATS:
                    raise OCTAInputError("Decoded format must be JPEG, PNG, WebP, or TIFF.")
                if expected_format is not None and image.format != expected_format:
                    raise OCTAInputError("Declared MIME type does not match the decoded image format.")
                if getattr(image, "n_frames", 1) != 1:
                    raise OCTAInputError("Multi-frame images are unsupported; export one OCT/OCTA image.")
                original_mode, decoded_format = image.mode, image.format
                if max(width, height) > max_side:
                    image.draft(None, (max_side, max_side))  # JPEG only: decode at a reduced size
                image.load()
                if original_mode.startswith("I;16") or original_mode == "I":
                    values = np.asarray(image)
                    if values.min() < 0 or values.max() > 65535:
                        raise OCTAInputError("Only unsigned 16-bit integer grayscale is supported.")
                    gray = _limit_side(Image.fromarray(values.astype(np.float32) / 65535.0), max_side)
                    conversion = "Unsigned 16-bit grayscale / 65535; fixed full-range normalization"
                    color_fraction, heat_map = 0.0, False
                elif original_mode in {"1", "L", "LA", "P", "RGB", "RGBA", "CMYK", "YCbCr"}:
                    source = image.convert("L")
                    conversion = "Pillow ITU-R 601 luma (0.299R + 0.587G + 0.114B) / 255; alpha ignored"
                    sample = image.copy()
                    sample.thumbnail((512, 512), Image.Resampling.NEAREST)
                    rgb = np.asarray(sample.convert("RGB"), dtype=np.int16)
                    color_fraction = float((rgb.max(axis=2) - rgb.min(axis=2) > 24).mean())
                    heat_map = _is_heat_map(rgb)
                    if color_fraction > COLOR_FRACTION_WARNING_THRESHOLD:
                        red, green, blue = image.convert("RGB").split()
                        brightest = ImageChops.lighter(ImageChops.lighter(red, green), blue)
                        if _clipped(brightest) <= _clipped(source) + 0.02:
                            source, conversion = brightest, "Brightest colour channel / 255; alpha ignored"
                    gray = _limit_side(source, max_side).astype(np.float32) / 255.0
                else:
                    raise OCTAInputError("Unsupported image mode; export an 8-bit or unsigned 16-bit scan.")
                metadata = {
                    "original_mode": original_mode, "original_channels": len(image.getbands()),
                    "decoded_channels": 1, "decoded_format": decoded_format,
                    "grayscale_conversion": conversion, "heat_map": heat_map,
                }
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise OCTAInputError("Uploaded file is not a safe, readable image.") from exc
    return gray, width, height, metadata, color_fraction


def _modality_gate(color_fraction: float, filename: str | None) -> dict[str, Any]:
    """Conservative filename preflight, not a validated modality classifier."""
    blocked = bool(re.search(r"(?:^|[^a-z])(?:acne|skin|face|portrait|selfie|person|people|fundus)(?:[^a-z]|$)", filename or "", re.IGNORECASE))
    status = "blocked" if blocked else ("passed_with_color_warning" if color_fraction > COLOR_FRACTION_WARNING_THRESHOLD else "passed")
    reason = (
        "Explicit non-OCT photograph term in filename." if blocked else
        "Color OCT/OCTA overlays are allowed and converted to grayscale; source modality requires review."
        if status == "passed_with_color_warning" else
        "No explicit non-OCT filename signal; source modality requires review."
    )
    return {
        "status": status, "reason": reason, "color_fraction": round(color_fraction, 4),
        "color_fraction_warning_threshold": COLOR_FRACTION_WARNING_THRESHOLD,
        "validated_modality_classifier": False,
    }


def _content_gate(gray: np.ndarray, color_fraction: float = 0.0, heat_map: bool = False) -> dict[str, Any]:
    """Reject inputs that cannot be an en-face OCTA scan, before the model sees them.

    Limits come from 1,670 real scans (ROSE-O, ROSSA, OCTA-500, OCTAGON) and their darkened, blurred and enlarged copies:
    lag1 0.37-0.99, detail >= 0.09, extremes <= 0.34, flat <= 0.19. Ten overexposed ROSSA scans fail the skew check.
    Heuristic only: it cannot prove an image is OCTA, it only catches clear non-scans.
    """
    g = gray.astype(np.float64)
    std = float(g.std()) + 1e-9
    x = g - g.mean()
    lag1 = float((x[:, :-1] * x[:, 1:]).mean() / (std * std))
    detail = float(np.abs(4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]).mean() / std)
    skew = float(((x / std) ** 3).mean())
    extremes = float(((g < 0.03) | (g > 0.97)).mean())
    # OCTA texture fills the frame; photos, drawings and screenshots have large flat regions (background, skin, panels).
    h, w = (g.shape[0] // 16) * 16, (g.shape[1] // 16) * 16
    tiles = g[:h, :w].reshape(h // 16, 16, w // 16, 16).swapaxes(1, 2).reshape(-1, 256)
    flat = float((tiles.std(1) < 0.035).mean()) if tiles.size else 1.0
    checks = [
        (heat_map, "a colour-coded map such as vessel density, not the scan itself"),
        (lag1 < 0.25, "pixel noise without connected vessel structure"),
        (detail < 0.08, "no fine vessel detail (smooth gradient or flat image)"),
        (extremes > 0.60, "mostly pure black and white pixels (graphic, not a scan)"),
        (skew < 0.20, "vessels are not bright on a dark background (inverted or not an OCTA scan)"),
        (flat > 0.22, "large flat areas like an OCT cross-section, photo, drawing or screenshot"),
        (color_fraction > 0.30 and flat > 0.15, "a colour photograph or illustration"),
    ]
    reasons = [text for failed, text in checks if failed]
    return {
        "status": "blocked" if reasons else "passed",
        "reason": ("Image does not look like an en-face OCTA scan: " + "; ".join(reasons) + ".") if reasons else None,
        "neighbour_correlation": round(lag1, 3), "detail": round(detail, 3), "skewness": round(skew, 3), "extreme_fraction": round(extremes, 3), "flat_fraction": round(flat, 3),
        "validated_modality_classifier": False,
    }


def _quality(gray: np.ndarray) -> dict[str, Any]:
    # Acquisition heuristics, not a clinically validated quality model.
    brightness, contrast = float(gray.mean() * 100), float(gray.std() * 100)
    dx, dy = np.abs(np.diff(gray, axis=1)).mean(), np.abs(np.diff(gray, axis=0)).mean()
    sharpness = float(min(100.0, (dx + dy) * 900.0))
    dark_fraction, clipped_fraction = float((gray < 0.03).mean()), float((gray > 0.98).mean())
    artifact_score = float(min(100.0, (dark_fraction + clipped_fraction) * 120.0))
    score = float(np.clip(42.0 + contrast * 0.52 + sharpness * 0.22 - artifact_score * 0.35, 0.0, 99.0))
    blocked = score < 45.0 or contrast < 4.0 or dark_fraction > 0.92
    return {
        "quality_score": round(score, 2), "brightness": round(brightness, 2),
        "contrast": round(contrast, 2), "sharpness": round(sharpness, 2),
        "artifact_score": round(artifact_score, 2), "blocked": blocked,
        "status": "blocked" if blocked else "passed", "metric_unit": "percent_0_100",
        "failure_reason": "Low contrast, excessive artifact, or insufficient signal." if blocked else None,
    }


def _heuristic_vessel_mask(gray: np.ndarray) -> np.ndarray:
    """Explicitly selected research proposal; not an AI model."""
    padded = np.pad(gray, 1, mode="reflect")
    neighbours = np.stack([padded[:-2, 1:-1], padded[2:, 1:-1], padded[1:-1, :-2], padded[1:-1, 2:]])
    signal = gray * 0.55 + (neighbours.max(axis=0) - neighbours.min(axis=0)) * 1.8
    mask = signal >= float(np.quantile(signal, 0.72))
    mask_padded = np.pad(mask.astype(np.uint8), 1, mode="constant")
    neighbour_count = sum(mask_padded[dy:dy + mask.shape[0], dx:dx + mask.shape[1]] for dy in range(3) for dx in range(3))
    return mask & (neighbour_count >= 3)


@lru_cache(maxsize=2)
def _onnx_session(path: str, modified_ns: int, size: int):
    # The file identity invalidates the cache on artifact changes.
    del modified_ns, size
    import onnxruntime as ort
    options = ort.SessionOptions()
    # One thread and no arena: the free host has 0.1 CPU and 512 MB, and spinning threads slowed inference 50x under load.
    options.intra_op_num_threads, options.enable_cpu_mem_arena = 1, False
    session = ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])
    specs = session.get_inputs()
    if len(specs) != 1 or specs[0].shape != [1, 1, NET_SIZE, NET_SIZE] or specs[0].type != "tensor(float)":
        raise OCTAEngineError("onnx_input_contract_mismatch")
    return session, sha256(Path(path).read_bytes()).hexdigest()


class Segmentation(NamedTuple):
    vessel: np.ndarray  # bool, source dimensions: main vessels and their branches
    fine_fraction: float | None  # share of the scan covered by all visible vessels, fine capillaries included
    faz: np.ndarray  # bool, square grid
    six_mm_probability: float | None
    other_modality_probability: float | None  # an OCT cross-section rather than an en-face OCTA scan
    model_hash: str | None
    wider_than_six_mm: bool = False


def _run_network(gray: np.ndarray, scan_mm: float | None = None) -> tuple[np.ndarray, np.ndarray, str]:
    """Probabilities (main vessels, fine vessels, FAZ), probabilities (6 mm scan, not OCTA), model hash.

    Scans wider than TILE_MM are read window by window. On 108 unseen WOIVES eyes this lifts vessel Dice from
    0.79 to 0.89 at 12 mm and from 0.60 to 0.88 at 24 x 20 mm.
    """
    model_path = next((path for path in ONNX_MODEL_PATHS if path.is_file()), None)
    if model_path is None:
        raise OCTAEngineError("onnx_artifact_missing")
    try:
        stat = model_path.stat()
        session, model_hash = _onnx_session(str(model_path), stat.st_mtime_ns, stat.st_size)

        def one_pass(window: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
            logits, scan_logit = (np.asarray(v) for v in session.run(None, {session.get_inputs()[0].name: np.float32(window)[None, None]}))
            if logits.shape != (1, 3, NET_SIZE, NET_SIZE) or scan_logit.shape != (1, 2) or not (np.isfinite(logits).all() and np.isfinite(scan_logit).all()):
                raise OCTAEngineError("onnx_output_contract_mismatch")
            return _sigmoid(logits[0]), _sigmoid(scan_logit[0])

        # Same as training: 8-bit L, bilinear resize, float32 / 255. Contrast normalisation is inside the graph.
        masks, scan = one_pass(_grid(gray, NET_SIZE, NET_SIZE))
        if scan_mm is not None and scan_mm > TILE_MM and scan[1] <= 0.5:
            width = round(scan_mm / TILE_MM * NET_SIZE)
            height = max(NET_SIZE, round(width * gray.shape[0] / gray.shape[1]))
            wide, total, seen = _grid(gray, width, height), np.zeros((3, height, width)), np.zeros((height, width))
            for y in _window_starts(height):
                for x in _window_starts(width):
                    here = np.s_[y:y + NET_SIZE, x:x + NET_SIZE]
                    total[(slice(None), *here)] += one_pass(wide[here])[0]
                    seen[here] += 1
            masks = total / seen
        return masks, scan, model_hash
    except OCTAEngineError:
        raise
    except ImportError as exc:
        raise OCTAEngineError("onnx_runtime_unavailable") from exc
    except Exception as exc:
        # Runtime exceptions may contain local paths; expose only a safe code.
        raise OCTAEngineError("onnx_load_or_inference_failed") from exc


def _window_starts(length: int) -> np.ndarray:
    """The fewest evenly spaced windows that cover `length`; more overlap gave the same accuracy."""
    return np.linspace(0, length - NET_SIZE, -(-length // NET_SIZE)).round().astype(int)


def _half_around(gray: np.ndarray, faz: np.ndarray) -> np.ndarray:
    """Half the width and height of the scan, centred on the FAZ, or on the middle when no FAZ was found."""
    def cut(length: int, share: float) -> slice:
        half = length // 2
        start = int(np.clip(share * length - half / 2, 0, length - half))
        return slice(start, start + half)
    y, x = (float(axis.mean()) / len(faz) for axis in np.nonzero(faz)) if faz.any() else (0.5, 0.5)
    return gray[cut(gray.shape[0], y), cut(gray.shape[1], x)]


def _trained_segmentation(gray: np.ndarray, scan_mm: float | None = None) -> Segmentation:
    (vessel, fine, faz), (six_mm, other_modality), model_hash = _run_network(gray, scan_mm)
    mask = Image.fromarray(np.uint8(vessel > ONNX_THRESHOLD) * 255).resize((gray.shape[1], gray.shape[0]), Image.Resampling.NEAREST)
    faz_mask = _faz_from_network(faz, gray)
    wider = scan_mm is None and six_mm > 0.5 and other_modality <= 0.5 and bool(_run_network(_half_around(gray, faz_mask))[1][0] > WIDER_THAN_SIX_MM)
    return Segmentation(np.asarray(mask) > 0, float((np.maximum(vessel, fine) > ONNX_THRESHOLD).mean()), faz_mask, float(six_mm), float(other_modality), model_hash, wider)


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -80, 80)))


def inspect_model_readiness() -> dict[str, Any]:
    """Load and identify the configured ONNX model without processing an image."""
    model_path = next((path for path in ONNX_MODEL_PATHS if path.is_file()), None)
    if model_path is None:
        return {
            "status": "missing", "engine": "onnx_vessel_unet", "model_hash": None,
            "model_version": None, "artifact": "backend/models/octa/octa_vessel_unet.onnx",
            "error": "ONNX model artifact is missing. Restore backend/models/octa/octa_vessel_unet.onnx.",
        }

    model_hash = None
    model_version = None
    try:
        stat = model_path.stat()
        model_hash = sha256(model_path.read_bytes()).hexdigest()
        model_version = f"octa-vessel-unet-sha256:{model_hash}"
        card_path = ONNX_MODEL_PATHS[0].parent / "model_card.json"
        card = json.loads(card_path.read_text(encoding="utf-8"))
        expected_hash = card.get("artifact_sha256")
        if not isinstance(expected_hash, str) or expected_hash != model_hash:
            return {
                "status": "corrupt", "engine": "onnx_vessel_unet", "model_hash": model_hash,
                "model_version": model_version, "artifact": _artifact_name(model_path),
                "error": "ONNX model hash does not match model_card.json. Restore the reviewed model artifact and matching model card.",
            }
        _onnx_session(str(model_path), stat.st_mtime_ns, stat.st_size)
    except ImportError:
        status = "runtime_missing"
        error = "ONNX Runtime is unavailable. Use the project backend virtual environment and its reviewed local requirements."
    except Exception:
        status = "corrupt"
        error = "ONNX model could not be loaded or its model card is invalid. Restore the reviewed model artifact and model_card.json."
    else:
        return {
            "status": "ready", "engine": "onnx_vessel_unet", "model_hash": model_hash,
            "model_version": model_version, "artifact": _artifact_name(model_path), "error": None,
        }
    return {
        "status": status, "engine": "onnx_vessel_unet", "model_hash": model_hash,
        "model_version": model_version, "artifact": _artifact_name(model_path), "error": error,
    }


def _artifact_name(path: Path) -> str:
    return "backend/models/octa/octa_vessel_unet.onnx" if path == ONNX_MODEL_PATHS[0] else "backend/models/octa_vessel_unet.onnx"


def _mask_data_url(mask: np.ndarray) -> str:
    preview = Image.fromarray(np.uint8(mask) * 255)
    preview.thumbnail((512, 512), Image.Resampling.NEAREST)
    encoded = BytesIO()
    preview.save(encoded, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(encoded.getvalue()).decode("ascii")


def _gray_data_url(gray: np.ndarray) -> str:
    """Browser-compatible preview of the decoded source, including TIFF.

    Previews retain aspect ratio and contain only pixels, with no EXIF, TIFF
    tags or original filenames. They are returned to the caller, never logged.
    """
    preview = Image.fromarray(np.uint8(np.rint(np.clip(gray, 0, 1) * 255)))
    preview.thumbnail((512, 512), Image.Resampling.BILINEAR)
    encoded = BytesIO()
    preview.save(encoded, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(encoded.getvalue()).decode("ascii")


# FAZ: network probability blended with how dark the smoothed scan is. Every constant was chosen on 37 validation images
# (Dice 0.778 for darkness alone, 0.817 network alone, 0.847 blended), never on the test images.
FAZ_GRID, FAZ_BLUR_R, FAZ_DARK_FRACTION = 304, 2, 0.40
FAZ_NET_WEIGHT, FAZ_DARK_SLOPE = 0.35, 15.0
FAZ_SEARCH_RADIUS = 0.35  # share of the scan width; 0.15 lost the FAZ when the eye looked slightly to the side
# Literature reference for the Alzheimer FAZ index (research use, not a validated classifier):
# healthy superficial FAZ 0.266 +/- 0.097 mm2, 70 eyes, Optovue (Samara et al., Retina 2015;35:2188-95);
# AD shift = pooled SMD 0.33, p = 0.06, 36 studies (Mathew et al., Alzheimers Dement (Amst) 2025, dad2.70132). It replaces
# 0.54 from a 2022 meta-analysis whose authors report publication bias for this very comparison (fnagi.2022.860759).
# Keep in step with features/clinical-console/alzheimer-risk.ts.
FAZ_CONTROL_MEAN_MM2, FAZ_CONTROL_SD_MM2, FAZ_AD_SMD = 0.266, 0.097, 0.33


def _box_blur(g: np.ndarray, r: int) -> np.ndarray:
    s = np.pad(np.pad(g, r, mode="reflect").cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    n = 2 * r + 1
    return (s[n:, n:] - s[:-n, n:] - s[n:, :-n] + s[:-n, :-n]) / (n * n)


def _grid(gray: np.ndarray, width: int, height: int) -> np.ndarray:
    return np.asarray(Image.fromarray(np.uint8(np.rint(np.clip(gray, 0, 1) * 255))).resize((width, height), Image.Resampling.BILINEAR), dtype=np.float64) / 255.0


def _square_grid(gray: np.ndarray, size: int) -> np.ndarray:
    return _grid(gray, size, size)


def _near_centre(size: int, radius: float) -> np.ndarray:
    yy, xx = np.ogrid[:size, :size]
    return (yy - size / 2) ** 2 + (xx - size / 2) ** 2 <= (radius * size) ** 2


def _darkness(gray: np.ndarray) -> np.ndarray:
    """Smoothed brightness divided by the scan median, on the FAZ grid; about 0.1-0.4 inside the FAZ."""
    smooth = _box_blur(_square_grid(gray, FAZ_GRID), FAZ_BLUR_R)
    return smooth / max(float(np.median(smooth)), 1e-6)


def _grow(allowed: np.ndarray, seed: tuple[int, int]) -> np.ndarray:
    """The 4-connected region of `allowed` that contains `seed`."""
    region = np.zeros_like(allowed)
    region[seed] = allowed[seed]
    while True:
        grown = region.copy()
        grown[1:] |= region[:-1]; grown[:-1] |= region[1:]; grown[:, 1:] |= region[:, :-1]; grown[:, :-1] |= region[:, 1:]
        grown &= allowed
        if (grown == region).all():
            return region
        region = grown


def _faz_from_network(probability: np.ndarray, gray: np.ndarray) -> np.ndarray:
    """One connected FAZ without holes, grown from the pixel the network finds most FAZ-like."""
    size = len(probability)
    if probability.shape != (size, size):
        return np.zeros((size, size), bool)  # rectangular widefield scans are not centred on the fovea
    ratio = np.asarray(Image.fromarray(np.float32(_darkness(gray))).resize((size, size), Image.Resampling.BILINEAR), dtype=np.float64)
    evidence = FAZ_NET_WEIGHT * probability + (1 - FAZ_NET_WEIGHT) * _sigmoid(FAZ_DARK_SLOPE * (FAZ_DARK_FRACTION - ratio))
    allowed = _box_blur(evidence, 1) > 0.5
    seed = np.unravel_index(np.argmax(np.where(allowed & _near_centre(size, FAZ_SEARCH_RADIUS), probability, 0.0)), probability.shape)
    if probability[seed] <= 0.5:
        return np.zeros((size, size), bool)
    region = _grow(allowed, seed)
    return ~_grow(np.pad(~region, 1, constant_values=True), (0, 0))[1:-1, 1:-1]


def _perfusion_density(g: np.ndarray, faz: np.ndarray) -> float | None:
    """Percent of the scan with flow signal above the FAZ noise floor (FAZ mean + 3 SD); the FAZ has no blood flow,
    so its signal is the device noise. On the 9 ROSE-O test images this covers 94% of expert-drawn vessels and under 2% of the FAZ."""
    if faz.sum() < 50:
        return None
    floor = g[faz].mean() + 3 * g[faz].std()
    return float((g > floor).mean() * 100)


def _faz_mask(gray: np.ndarray) -> np.ndarray:
    """FAZ of the explicitly selected heuristic engine, on a FAZ_GRID x FAZ_GRID grid: the dark region grown from the darkest central point."""
    ratio = _darkness(gray)
    seed = np.unravel_index(np.argmin(np.where(_near_centre(FAZ_GRID, 0.15), ratio, np.inf)), ratio.shape)
    return _grow(ratio < FAZ_DARK_FRACTION, seed)


_MOORE = ((0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1))  # W, NW, N, NE, E, SE, S, SW (clockwise)


def _faz_outline(faz: np.ndarray) -> str | None:
    """Outer boundary of the FAZ (Moore-neighbour tracing) as an SVG path in a 0-1000 square, for drawing over the scan."""
    m = np.pad(faz, 1)
    ys, xs = np.nonzero(m)
    if len(ys) < 3:
        return None
    start = cur = (int(ys[0]), int(xs[0]))  # top-left pixel: its west neighbour is background
    back, pts = 0, [start]
    for _ in range(8 * m.size):
        for k in range(8):
            d = (back + k) % 8
            nxt = (cur[0] + _MOORE[d][0], cur[1] + _MOORE[d][1])
            if m[nxt]:
                break
        else:
            return None
        bg = (cur[0] + _MOORE[(d - 1) % 8][0], cur[1] + _MOORE[(d - 1) % 8][1])  # last background neighbour checked
        cur = nxt
        back = _MOORE.index((bg[0] - cur[0], bg[1] - cur[1]))
        if cur == start:
            break
        pts.append(cur)
    scale = 1000 / faz.shape[0]
    return "M" + " L".join(f"{round((x - 0.5) * scale)} {round((y - 0.5) * scale)}" for y, x in pts) + " Z"


def _alzheimer_faz_index(faz_mm2: float) -> dict[str, Any]:
    """Likelihood ratio of AD vs control FAZ distributions (equal 50/50 prior); 0.5 means the FAZ gives no evidence either way."""
    z = float(np.clip((faz_mm2 - FAZ_CONTROL_MEAN_MM2) / FAZ_CONTROL_SD_MM2, -3.0, 3.0))
    score = 1.0 / (1.0 + np.exp(-(FAZ_AD_SMD * z - FAZ_AD_SMD ** 2 / 2)))
    return {"score": round(float(score), 3), "band": "low" if score < 0.35 else "moderate" if score < 0.65 else "high", "faz_z": round(z, 2)}


def _scan_size(requested_mm: float | None, six_mm_probability: float | None, wider_than_six_mm: bool = False) -> dict[str, Any]:
    """The operator's scan size wins; otherwise the network's 3-or-6 mm guess, or none for a wider scan; otherwise 3 mm is assumed."""
    if requested_mm is not None:
        return {"mm": requested_mm, "source": "operator", "confidence": None, "tested": requested_mm in TESTED_SCAN_MM}
    if six_mm_probability is None:
        return {"mm": 3.0, "source": "assumed", "confidence": None, "tested": True}
    if wider_than_six_mm:
        return {"mm": None, "source": "too_wide", "confidence": None, "tested": False}
    six = six_mm_probability > 0.5
    return {"mm": 6.0 if six else 3.0, "source": "model", "confidence": round(max(six_mm_probability, 1 - six_mm_probability), 3), "tested": True}


def _measure(segmentation: Segmentation, engine: str, gray: np.ndarray, scan_mm: float | None = None) -> dict[str, Any]:
    mask, faz = segmentation.vessel, segmentation.faz
    height, width = mask.shape
    scan = _scan_size(scan_mm, segmentation.six_mm_probability, segmentation.wider_than_six_mm)
    faz_mm2 = float(faz.mean()) * (scan["mm"] or 0) ** 2  # without a size there is no area, so nothing below reports one
    # An empty or frame-filling region means the FAZ was not found, so no index is reported.
    faz_ok = 0.02 <= faz_mm2 <= 1.5
    index = _alzheimer_faz_index(faz_mm2) if faz_ok else None
    perfusion = _perfusion_density(_square_grid(gray, len(faz)), faz) if faz_ok else None
    density = float(mask.mean() * 100)
    central = mask[int(height * 0.35):int(height * 0.65), int(width * 0.35):int(width * 0.65)]
    return {
        "vessel_density": round(density, 2),
        "fine_vessel_density": round(segmentation.fine_fraction * 100, 2) if segmentation.fine_fraction is not None else None,
        # Legacy transport name: central 30% rectangle non-vessel fraction,
        # not anatomical FAZ area, disease risk or a calibrated perfusion value.
        "faz_risk_proxy": round(float((1.0 - central.mean()) * 100.0), 2),
        "perfusion_density": round(perfusion, 2) if perfusion is not None else None, "mask_coverage": round(density, 2),
        "faz_area_mm2": round(faz_mm2, 3) if faz_ok else None, "scan_size": scan,
        "faz_mask_data_url": _mask_data_url(faz) if faz_ok else None,
        "faz_outline_path": _faz_outline(faz) if faz_ok else None,
        "alzheimer_faz_index": index["score"] if index else None,
        "alzheimer_faz_band": index["band"] if index else None,
        "alzheimer_faz_z": index["faz_z"] if index else None,
        "alzheimer_faz_method": "literature_faz_likelihood_ratio_v2",
        "mask_data_url": _mask_data_url(mask), "mask_width": width, "mask_height": height,
        "segmentation": {"available": True, "engine": engine, "trained_model_connected": engine == "onnx_vessel_unet"},
    }


def analyze_octa(data: bytes, filename: str | None = None, *, scan_mm: float | None = None, mime_type: str | None = None, request_id: str | None = None, expected_format: str | None = None) -> dict[str, Any]:
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise OCTAInputError("Uploaded file is empty.")
    if len(data) > MAX_BYTES:
        raise OCTAInputError("Image is larger than 8 MB.")
    gray, width, height, metadata, color_fraction = _load_grayscale(
        data, expected_format, max(MAX_SIDE, round((scan_mm or 0) / TILE_MM * NET_SIZE)))
    modality_gate, quality = _modality_gate(color_fraction, filename), _quality(gray)
    result: dict[str, Any] = {
        "ok": True, "analysis_status": "unavailable", "engine": "none",
        "model_version": None, "model_task": "vessel_segmentation", "trained_model_connected": False,
        "preprocessing_version": PREPROCESSING_VERSION, "threshold": None, "failure_reason": None,
        "provenance": {
            "request_id": request_id or str(uuid4()), "input_sha256": sha256(bytes(data)).hexdigest(),
            "model_sha256": None, "pipeline": "local_octa_measurement", "pipeline_version": PIPELINE_VERSION,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "intended_use": "research_measurement_only", "clinical_use": "not_clinically_validated",
        },
        "input": {"width": width, "height": height, "mime_type": mime_type, **metadata},
        "preview_data_url": _gray_data_url(gray),
        "modality_gate": modality_gate, "metric_unit": "percent_0_100", "quality": quality,
        "classification": {
            "label": "indeterminate", "risk_level": "indeterminate", "risk_score": None,
            "confidence": None, "differentials": [], "reason": "No validated disease classifier is connected.", "engine": "none",
        },
        "measurements": None,
        "limitations": [
            "Vessel segmentation measurements only; no disease classification or clinical validation.",
            "Central non-vessel fraction is a research proxy. Perfusion density counts pixels above the FAZ noise floor; its absolute value is not comparable with device-reported numbers.",
            "FAZ area depends on the scan size in mm: check it when the model guessed it. The model knows 3 and 6 mm only; a scan that looks wider gets no FAZ area until its size is given. The Alzheimer index reference is the superficial plexus. The Alzheimer FAZ index converts FAZ area with published group averages; it is not a validated classifier, has no measured accuracy, and is not a diagnosis.",
            "Modality preflight uses filename terms and simple image statistics, not a validated image classifier; some non-OCTA images may still pass.",
        ],
    }
    if modality_gate["status"] == "blocked":
        result.update(analysis_status="modality_blocked", failure_reason=modality_gate["reason"])
        return result
    content = _content_gate(gray, color_fraction, metadata["heat_map"])
    result["modality_gate"]["content_checks"] = content
    if content["status"] == "blocked" and not quality["blocked"]:
        result["modality_gate"].update(status="blocked", reason=content["reason"])
        result.update(analysis_status="modality_blocked", failure_reason=content["reason"])
        return result
    if quality["blocked"]:
        result.update(analysis_status="quality_blocked", failure_reason=quality["failure_reason"])
        return result
    engine = os.environ.get("OCTA_SEGMENTATION_ENGINE", "onnx_vessel_unet")
    if engine == "heuristic_research_baseline":
        segmentation = Segmentation(_heuristic_vessel_mask(gray), None, _faz_mask(gray), None, None, None)
        result["model_version"] = "heuristic-local-contrast-v1"
    elif engine == "onnx_vessel_unet":
        try:
            segmentation = _trained_segmentation(gray, scan_mm)
        except OCTAEngineError as exc:
            result["failure_reason"] = str(exc)
            return result
        if segmentation.other_modality_probability > 0.5:
            reason = "Image looks like an OCT cross-section (B-scan), not an en-face OCTA scan."
            modality_gate.update(status="blocked", reason=reason)
            result.update(analysis_status="modality_blocked", failure_reason=reason)
            return result
        result.update(model_version=f"octa-vessel-unet-sha256:{segmentation.model_hash}", trained_model_connected=True, threshold=ONNX_THRESHOLD)
        result["provenance"]["model_sha256"] = segmentation.model_hash
    else:
        result["failure_reason"] = "unsupported_segmentation_engine"
        return result
    result.update(engine=engine, analysis_status="measured", measurements=_measure(segmentation, engine, gray, scan_mm))
    return result
