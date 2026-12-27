"""Deterministic input, engine, medical-safety and HTTP-contract regression tests."""
from __future__ import annotations

import base64
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers

sys.path.insert(0, str(Path(__file__).resolve().parent))
from app import octa_pipeline as pipeline
from app.octa_routes import analyze_octa_upload


def encoded(image: Image.Image, fmt: str = "PNG") -> bytes:
    stream = BytesIO()
    image.save(stream, format=fmt)
    return stream.getvalue()


def textured_gray(size: int = 128) -> Image.Image:
    image = Image.new("L", (size, size), 35)
    draw = ImageDraw.Draw(image)
    for offset in range(-20, size, 18):
        draw.line((offset, 0, offset + 48, size), fill=205, width=2)
        draw.line((0, offset, size, offset + 42), fill=160, width=2)
    return image


def textured_color(size: int = 128) -> Image.Image:
    gray = np.asarray(textured_gray(size), dtype=np.uint8)
    return Image.fromarray(np.stack([gray, np.roll(gray, 7, axis=1), np.roll(gray, 13, axis=0)], axis=2))


class OCTAPipelineInputTests(unittest.TestCase):
    def setUp(self):
        # Fixture tests must not depend on installed artifacts or environment.
        self.engine = patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "heuristic_research_baseline"})
        self.engine.start()
        self.addCleanup(self.engine.stop)

    def assert_safe(self, result):
        classification = result["classification"]
        self.assertEqual(classification["label"], "indeterminate")
        self.assertEqual(classification["risk_level"], "indeterminate")
        self.assertIsNone(classification["risk_score"])
        self.assertIsNone(classification["confidence"])
        self.assertEqual(classification["differentials"], [])
        self.assertEqual(result["metric_unit"], "percent_0_100")

    def test_grayscale_png_and_jpeg_generic_name(self):
        for fmt in ("PNG", "JPEG"):
            with self.subTest(fmt=fmt):
                result = pipeline.analyze_octa(encoded(textured_gray(), fmt), "scan.bin")
                self.assertEqual(result["input"]["original_mode"], "L")
                self.assertEqual(result["input"]["decoded_format"], fmt)
                self.assertEqual(result["modality_gate"]["status"], "passed")
                self.assertEqual(result["analysis_status"], "measured")
                self.assertGreater(result["measurements"]["vessel_density"], 0)
                self.assertIsNone(result["measurements"]["perfusion_density"])
                self.assert_safe(result)

    def test_generic_false_color_png_and_jpeg_warn_without_blocking(self):
        for fmt in ("PNG", "JPEG"):
            with self.subTest(fmt=fmt):
                result = pipeline.analyze_octa(encoded(textured_color(), fmt), "scan.bin")
                self.assertEqual(result["input"]["original_mode"], "RGB")
                self.assertEqual(result["modality_gate"]["status"], "passed_with_color_warning")
                self.assertEqual(result["analysis_status"], "measured")
                self.assert_safe(result)

    def test_rgba_and_palette_match_declared_luma_conversion(self):
        for image in (textured_color().convert("RGBA"), textured_color().convert("P")):
            with self.subTest(mode=image.mode):
                gray, _, _, metadata, _ = pipeline._load_grayscale(encoded(image))
                np.testing.assert_array_equal(gray, np.asarray(image.convert("L"), dtype=np.float32) / 255)
                self.assertEqual(metadata["original_mode"], image.mode)
                result = pipeline.analyze_octa(encoded(image), "scan.png")
                self.assertEqual(result["analysis_status"], "measured")
                self.assert_safe(result)

    def test_explicit_photo_terms_block_measurement_without_diagnosis(self):
        for name in ("face-photo.png", "skin-study.jpg", "acne-case.png", "fundus-image.png", "selfie.png"):
            with self.subTest(name=name):
                with patch.object(pipeline, "_heuristic_vessel_mask") as mask:
                    result = pipeline.analyze_octa(encoded(textured_color()), name)
                    mask.assert_not_called()
                self.assertEqual(result["analysis_status"], "modality_blocked")
                self.assertEqual(result["modality_gate"]["status"], "blocked")
                self.assertEqual(result["quality"]["status"], "passed")
                self.assertIsNone(result["measurements"])
                self.assertIn("filename", result["failure_reason"])
                self.assert_safe(result)

    def test_photo_gate_matches_terms_not_substrings(self):
        result = pipeline.analyze_octa(encoded(textured_gray()), "surface-octa.png")
        self.assertEqual(result["modality_gate"]["status"], "passed")
        self.assertFalse(result["modality_gate"]["validated_modality_classifier"])

    def test_low_quality_color_warning_remains_separate_from_quality_block(self):
        result = pipeline.analyze_octa(encoded(Image.new("RGB", (128, 128), (220, 80, 90))), "scan.png")
        self.assertEqual(result["modality_gate"]["status"], "passed_with_color_warning")
        self.assertEqual(result["analysis_status"], "quality_blocked")
        self.assertIsNone(result["measurements"])
        self.assertEqual(result["engine"], "none")
        self.assert_safe(result)

    def test_tiff_8_and_16_bit_use_fixed_normalization(self):
        image = textured_gray()
        u16 = Image.fromarray(np.asarray(image, dtype=np.uint16) * 257)
        gray8, _, _, _, _ = pipeline._load_grayscale(encoded(image, "TIFF"))
        gray16, _, _, metadata, _ = pipeline._load_grayscale(encoded(u16, "TIFF"))
        np.testing.assert_allclose(gray16, gray8, atol=1e-7)
        self.assertIn("65535", metadata["grayscale_conversion"])
        result = pipeline.analyze_octa(encoded(u16, "TIFF"), "scan.tiff")
        self.assertEqual(result["analysis_status"], "measured")
        # A dark 16-bit image must not become a bright image by normalization.
        dark = Image.fromarray(np.full((128, 128), 200, dtype=np.uint16))
        result = pipeline.analyze_octa(encoded(dark, "TIFF"), "scan.tiff")
        self.assertEqual(result["analysis_status"], "quality_blocked")
        self.assertLess(result["quality"]["brightness"], 1)

    def test_uint16_png_retains_values_instead_of_clipping_to_white(self):
        image = Image.fromarray(np.asarray(textured_gray(), dtype=np.uint16) * 257)
        gray, _, _, metadata, _ = pipeline._load_grayscale(encoded(image))
        self.assertLess(float(gray.max()), 1)
        self.assertGreater(float(gray.std()), 0.1)
        self.assertIn("65535", metadata["grayscale_conversion"])

    def test_tiff_preview_is_grayscale_png_retaining_aspect_without_metadata(self):
        source = textured_gray().resize((1024, 256))
        result = pipeline.analyze_octa(encoded(source, "TIFF"), "scan.tiff")
        preview_url = result["preview_data_url"]
        self.assertTrue(preview_url.startswith("data:image/png;base64,"))
        with Image.open(BytesIO(base64.b64decode(preview_url.split(",", 1)[1]))) as preview:
            self.assertEqual(preview.size, (512, 128))
            self.assertEqual(preview.mode, "L")
            self.assertEqual(preview.format, "PNG")
            self.assertEqual(preview.info, {})

    def test_empty_corrupt_tiny_and_wrong_decoded_format_are_rejected(self):
        fixtures = [(b"", "empty"), (b"not an image", "readable"), (encoded(Image.new("L", (32, 32))), "64x64"), (encoded(textured_gray(), "BMP"), "Decoded format")]
        for data, reason in fixtures:
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(pipeline.OCTAInputError, reason):
                    pipeline.analyze_octa(data, "scan.png")

    @unittest.skipUnless((Path(__file__).resolve().parents[1] / "test-upload-images/real-octa/rose_o_test_01.png").is_file(), "ROSE-O images are local only")
    def test_large_exports_are_reduced_before_analysis_and_not_refused(self):
        # The same scan exported at 3000 px used to be refused as "not OCTA" and needed over 512 MB.
        scan = Path(__file__).resolve().parents[1] / "test-upload-images/real-octa/rose_o_test_01.png"
        big = Image.open(scan).convert("L").resize((3000, 3000), Image.Resampling.BILINEAR)
        for fmt in ("PNG", "JPEG"):
            result = pipeline.analyze_octa(encoded(big, fmt))
            self.assertEqual(result["analysis_status"], "measured", result["failure_reason"])
            self.assertEqual((result["input"]["width"], result["input"]["height"]), (3000, 3000))
            self.assertLessEqual(result["measurements"]["mask_width"], pipeline.MAX_SIDE)

    def test_dimension_limit_is_checked_before_pixel_load(self):
        image = unittest.mock.MagicMock()
        image.__enter__.return_value = image
        image.size = (4001, 4000)
        with patch.object(pipeline.Image, "open", return_value=image):
            with self.assertRaisesRegex(pipeline.OCTAInputError, "too many pixels"):
                pipeline.analyze_octa(b"header", "scan.png")
        image.load.assert_not_called()

    def test_multipage_and_float_tiff_require_explicit_single_image_export(self):
        stream = BytesIO()
        textured_gray().save(stream, format="TIFF", save_all=True, append_images=[textured_gray()])
        with self.assertRaisesRegex(pipeline.OCTAInputError, "Multi-frame"):
            pipeline.analyze_octa(stream.getvalue(), "scan.tiff")
        floating = Image.fromarray(np.zeros((128, 128), dtype=np.float32))
        with self.assertRaisesRegex(pipeline.OCTAInputError, "Unsupported image mode"):
            pipeline.analyze_octa(encoded(floating, "TIFF"), "scan.tiff")

    def test_fingerprint_scope_and_request_metadata(self):
        data = encoded(textured_gray())
        result = pipeline.analyze_octa(data, "patient-name.png", mime_type="image/png", request_id="request-1")
        self.assertEqual(result["provenance"]["input_sha256"], sha256(data).hexdigest())
        self.assertEqual(result["provenance"]["request_id"], "request-1")
        self.assertEqual(result["input"]["mime_type"], "image/png")
        self.assertEqual(result["preprocessing_version"], pipeline.PREPROCESSING_VERSION)
        self.assertNotIn("filename", result)
        self.assertEqual(result["provenance"]["clinical_use"], "not_clinically_validated")


class OCTAEngineTests(unittest.TestCase):
    def setUp(self):
        self.engine = patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "onnx_vessel_unet"})
        self.engine.start()
        self.addCleanup(self.engine.stop)
        self.data = encoded(textured_gray())

    def test_missing_artifact_is_unavailable_without_heuristic_fallback(self):
        with patch.object(pipeline, "ONNX_MODEL_PATHS", ()), patch.object(pipeline, "_heuristic_vessel_mask") as heuristic:
            result = pipeline.analyze_octa(self.data)
            heuristic.assert_not_called()
        self.assertEqual(result["analysis_status"], "unavailable")
        self.assertEqual(result["failure_reason"], "onnx_artifact_missing")
        self.assertEqual(result["engine"], "none")
        self.assertIsNone(result["measurements"])
        self.assertIsNone(result["model_version"])

    def test_failed_artifact_and_invalid_output_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            artifact = Path(tmp) / "model.onnx"
            artifact.touch()
            with patch.object(pipeline, "ONNX_MODEL_PATHS", (artifact,)), patch.object(pipeline, "_onnx_session", side_effect=RuntimeError("private local path")):
                result = pipeline.analyze_octa(self.data)
            self.assertEqual(result["failure_reason"], "onnx_load_or_inference_failed")
            self.assertIsNone(result["measurements"])
            good_scan, good_masks = np.zeros((1, 2)), np.zeros((1, 3, 384, 384))
            for bad_output in ([np.zeros((1, 3, 64, 64)), good_scan], [np.full((1, 3, 384, 384), np.nan), good_scan], [good_masks, np.full((1, 2), np.nan)], [good_masks]):
                fake = SimpleNamespace(get_inputs=lambda: [SimpleNamespace(name="image")], run=lambda *_: bad_output)
                with patch.object(pipeline, "ONNX_MODEL_PATHS", (artifact,)), patch.object(pipeline, "_onnx_session", return_value=(fake, "a" * 64)):
                    result = pipeline.analyze_octa(self.data)
                self.assertIn(result["failure_reason"], ("onnx_output_contract_mismatch", "onnx_load_or_inference_failed"))
                self.assertIsNone(result["measurements"])

    def test_input_dtype_sigmoid_threshold_resize_and_source_measurements(self):
        tensors = []
        scan_logits = np.array([[4.0, -4.0]], dtype=np.float32)  # 6 mm, and an OCTA scan
        logits = np.full((1, 3, 384, 384), -1000, dtype=np.float32)
        logits[:, 0, :, :96] = 1000
        logits[:, 0, :, 96:192] = 0  # sigmoid(0)=0.5: excluded by strict >.
        logits[:, 1, :, 288:] = 1000  # fine capillaries on another quarter
        logits[:, 2, 173:211, 173:211] = 1000  # a 38 px FAZ in the centre
        logits[:, 2, :20, :20] = 1000  # a second dark blob far from the fovea is not the FAZ
        def run(_outputs, feeds):
            tensors.append(feeds["image"])
            return [logits, scan_logits]
        fake = SimpleNamespace(get_inputs=lambda: [SimpleNamespace(name="image")], run=run)
        with tempfile.TemporaryDirectory() as tmp:
            artifact = Path(tmp) / "model.onnx"
            artifact.touch()
            with patch.object(pipeline, "ONNX_MODEL_PATHS", (artifact,)), patch.object(pipeline, "_onnx_session", return_value=(fake, "a" * 64)):
                rectangular = textured_gray().resize((192, 128))
                ImageDraw.Draw(rectangular).rectangle((86, 57, 105, 70), fill=2)  # the FAZ must also look dark
                result = pipeline.analyze_octa(encoded(rectangular))
                told = pipeline.analyze_octa(encoded(rectangular), scan_mm=3.0)
                scan_logits[0, 1] = 4.0
                cross_section = pipeline.analyze_octa(encoded(rectangular))
        tensor = tensors[0]
        self.assertEqual(tensor.shape, (1, 1, 384, 384))
        self.assertEqual(tensor.dtype, np.float32)
        self.assertGreaterEqual(float(tensor.min()), 0)
        self.assertLessEqual(float(tensor.max()), 1)
        self.assertEqual(result["engine"], "onnx_vessel_unet")
        self.assertTrue(result["trained_model_connected"])
        self.assertEqual(result["threshold"], 0.5)
        self.assertEqual(result["measurements"]["vessel_density"], 25)
        self.assertEqual(result["measurements"]["fine_vessel_density"], 50)
        self.assertEqual(result["measurements"]["faz_risk_proxy"], 100)
        self.assertEqual(result["measurements"]["scan_size"], {"mm": 6.0, "source": "model", "confidence": 0.982, "tested": True})
        self.assertAlmostEqual(result["measurements"]["faz_area_mm2"], (38 * 6 / 384) ** 2, delta=0.06)
        self.assertEqual(told["measurements"]["scan_size"]["source"], "operator")
        self.assertEqual((cross_section["analysis_status"], cross_section["engine"], cross_section["measurements"]), ("modality_blocked", "none", None))
        self.assertAlmostEqual(told["measurements"]["faz_area_mm2"] * 4, result["measurements"]["faz_area_mm2"], delta=0.003)
        self.assertEqual((result["measurements"]["mask_width"], result["measurements"]["mask_height"]), (192, 128))
        self.assertEqual(result["provenance"]["model_sha256"], "a" * 64)
        self.assertEqual(result["classification"]["label"], "indeterminate")
        self.assertIsNone(result["classification"]["confidence"])

    def test_wide_scans_are_read_in_six_mm_windows_and_stitched(self):
        windows = []
        def run(_outputs, feeds):
            window = feeds["image"][0, 0]
            windows.append(window)
            logits = np.stack([np.where(window > 0.5, 9.0, -9.0), np.full_like(window, -9.0), np.full_like(window, -9.0)])[None]
            return [logits, np.array([[4.0, -4.0]], dtype=np.float32)]
        fake = SimpleNamespace(get_inputs=lambda: [SimpleNamespace(name="image")], run=run)
        gray = np.full((768, 768), 0.1); gray[::16] = 0.9; gray[400:, 500:520] = 0.9
        with tempfile.TemporaryDirectory() as tmp:
            artifact = Path(tmp) / "model.onnx"; artifact.touch()
            with patch.object(pipeline, "ONNX_MODEL_PATHS", (artifact,)), patch.object(pipeline, "_onnx_session", return_value=(fake, "a" * 64)):
                for scan_mm, passes in ((None, 1), (6.0, 1), (12.0, 1 + 4), (24.0, 1 + 16)):
                    windows.clear()
                    masks, _, _ = pipeline._run_network(gray, scan_mm)
                    self.assertEqual(len(windows), passes, scan_mm)
                    self.assertTrue(all(w.shape == (384, 384) for w in windows))
                    if scan_mm == 12.0:
                        self.assertTrue(((masks[0] > 0.5) == (gray > 0.5)).all(), "every pixel comes back in its own place")
        self.assertEqual(pipeline._window_starts(512).tolist(), [0, 128])

    def test_input_contract_is_checked(self):
        fake = SimpleNamespace(get_inputs=lambda: [SimpleNamespace(shape=[1, 1, 256, 256], type="tensor(float)")])
        with patch.dict(sys.modules, {"onnxruntime": SimpleNamespace(InferenceSession=lambda *a, **kw: fake, SessionOptions=SimpleNamespace)}):
            with self.assertRaisesRegex(pipeline.OCTAEngineError, "input_contract"):
                pipeline._onnx_session.__wrapped__("unused", 0, 0)

    def test_heuristic_requires_explicit_selection_and_is_not_trained(self):
        with patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "heuristic_research_baseline"}), patch.object(pipeline, "_trained_segmentation") as trained:
            result = pipeline.analyze_octa(self.data)
            trained.assert_not_called()
        self.assertEqual(result["engine"], "heuristic_research_baseline")
        self.assertFalse(result["trained_model_connected"])
        self.assertIsNone(result["threshold"])
        self.assertIsNone(result["provenance"]["model_sha256"])
        with patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "typo"}):
            result = pipeline.analyze_octa(self.data)
        self.assertEqual(result["failure_reason"], "unsupported_segmentation_engine")
        self.assertIsNone(result["measurements"])


class OCTARouteTests(unittest.IsolatedAsyncioTestCase):
    def upload(self, data, name="scan.png", mime="image/png"):
        return UploadFile(BytesIO(data), filename=name, headers=Headers({"content-type": mime}))

    async def test_tiff_mime_aliases_octet_stream_and_empty_mime(self):
        data = encoded(textured_gray(), "TIFF")
        with patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "heuristic_research_baseline"}):
            for mime in ("image/tiff", "image/tif", "image/x-tiff", "application/octet-stream", ""):
                with self.subTest(mime=mime):
                    result = await analyze_octa_upload(self.upload(data, "scan.TIFF", mime))
                    self.assertEqual(result["input"]["decoded_format"], "TIFF")

    async def test_upload_validation_rejects_empty_missing_name_and_fake_image(self):
        fixtures = [(b"", "scan.png", "image/png", 400), (b"invalid", "", "image/png", 400), (b"invalid", "scan.txt", "text/plain", 415), (b"invalid", "scan.png", "image/png", 422), (encoded(textured_gray(), "BMP"), "scan.png", "image/png", 422)]
        for data, name, mime, status in fixtures:
            with self.subTest(name=name, mime=mime):
                with self.assertRaises(HTTPException) as exc:
                    await analyze_octa_upload(self.upload(data, name, mime))
                self.assertEqual(exc.exception.status_code, status)

    async def test_mime_mismatch_is_rejected_before_engine_runs(self):
        fixtures = [
            ("PNG", "image/jpeg", "scan.jpg"), ("TIFF", "image/png", "scan.png"),
            ("PNG", "application/octet-stream", "scan.tiff"), ("PNG", "", "scan.tiff"),
        ]
        for fmt, mime, name in fixtures:
            with self.subTest(fmt=fmt, mime=mime), patch.object(pipeline, "_trained_segmentation") as trained:
                with self.assertRaises(HTTPException) as exc:
                    await analyze_octa_upload(self.upload(encoded(textured_gray(), fmt), name, mime))
                self.assertEqual(exc.exception.status_code, 422)
                self.assertIn("MIME", exc.exception.detail)
                trained.assert_not_called()

    async def test_mime_parameter_normalization_and_generic_filename(self):
        with patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "heuristic_research_baseline"}):
            result = await analyze_octa_upload(self.upload(encoded(textured_gray()), "scan.bin", "IMAGE/PNG; charset=binary"))
        self.assertEqual(result["input"]["decoded_format"], "PNG")

    async def test_oversized_upload_reads_only_limit_plus_one(self):
        upload = self.upload(b"placeholder")
        upload.read = AsyncMock(return_value=b"x" * (pipeline.MAX_BYTES + 1))
        with self.assertRaises(HTTPException) as exc:
            await analyze_octa_upload(upload)
        self.assertEqual(exc.exception.status_code, 413)
        upload.read.assert_awaited_once_with(pipeline.MAX_BYTES + 1)

    async def test_structured_diagnostics_do_not_log_filename_or_image(self):
        data = encoded(textured_gray())
        with patch.dict("os.environ", {"OCTA_SEGMENTATION_ENGINE": "heuristic_research_baseline"}), self.assertLogs("thermoeye.octa", level="INFO") as logs:
            result = await analyze_octa_upload(self.upload(data, "Patient-Identifier-123.png"))
        output = " ".join(logs.output)
        self.assertNotIn("Patient-Identifier", output)
        self.assertNotIn("base64", output)
        self.assertNotIn("preview_data_url", output)
        self.assertIn(result["provenance"]["input_sha256"], output)
        self.assertIn(result["provenance"]["request_id"], output)


class LegacyAnalysisSafetyTests(unittest.TestCase):
    def test_legacy_analysis_and_quality_do_not_fabricate_measurements(self):
        from app import main
        with patch.dict(main._cases, {"TEST-LEGACY": {"id": "TEST-LEGACY", "status": "intake"}}, clear=True):
            quality = main.run_quality_check("TEST-LEGACY")
            self.assertEqual(quality["status"], "not_evaluated")
            self.assertIsNone(quality["score"])
            result = main.run_analysis("TEST-LEGACY").model_dump(mode="json")
            self.assertEqual(result["disease_kind"], "indeterminate")
            self.assertEqual(result["risk_level"], "indeterminate")
            self.assertEqual(result["differentials"], [])
            for key in ("risk_score", "confidence", "vessel_density", "faz_risk_proxy", "perfusion_density"):
                self.assertIsNone(result[key])
            preview = main.report_preview("TEST-LEGACY").model_dump(mode="json")
            self.assertEqual(preview["analysis"], result)
            progress = main.get_pipeline("TEST-LEGACY")
            self.assertEqual(progress["analysis"], "unavailable")
            self.assertEqual(progress["quality"], "not_evaluated")
            self.assertEqual(progress["upload"], "not_received")
            self.assertEqual(progress["quarantine"], "not_verified")
            self.assertEqual(progress["deidentification"], "not_implemented")

    def test_legacy_approval_is_rejected_without_mutating_case_review_or_audit(self):
        from app import main
        from app.models import ReviewCreate, ReviewDecision
        approval = ReviewCreate(decision=ReviewDecision.approved, note="Approve")
        for state in ("intake", "analysis_unavailable", "quality_blocked", "report_ready"):
            with self.subTest(state=state), patch.dict(main._cases, {"TEST-LEGACY": {"id": "TEST-LEGACY", "status": state}}, clear=True), patch.dict(main._reviews, {}, clear=True), patch.object(main, "_audit", []):
                with self.assertRaises(HTTPException) as exc:
                    main.submit_review("TEST-LEGACY", approval)
                self.assertEqual(exc.exception.status_code, 409)
                self.assertEqual(main._cases["TEST-LEGACY"]["status"], state)
                self.assertEqual(main._reviews, {})
                self.assertEqual(main._audit, [])

    def test_stale_legacy_approval_cannot_release_download_or_mark_preview_approved(self):
        from datetime import datetime, timezone
        from app import main
        from app.models import ReviewOut, ReviewDecision
        stale_review = ReviewOut(id="OLD-REVIEW", case_id="TEST-LEGACY", reviewer_id="TEST", reviewer_name="Test Reviewer", decision=ReviewDecision.approved, note="Old approval", follow_up_window="Routine", created_at=datetime.now(timezone.utc))
        with patch.dict(main._cases, {"TEST-LEGACY": {"id": "TEST-LEGACY", "status": "report_ready"}}, clear=True), patch.dict(main._reviews, {"TEST-LEGACY": stale_review}, clear=True), patch.object(main, "_audit", []):
            for action in (main.release_report, main.download_report):
                with self.subTest(action=action.__name__):
                    with self.assertRaises(HTTPException) as exc:
                        action("TEST-LEGACY")
                    self.assertEqual(exc.exception.status_code, 409)
            preview = main.report_preview("TEST-LEGACY")
            self.assertEqual(preview.release_status, "draft")
            self.assertIsNone(preview.report_number)
            self.assertEqual(main._audit, [])

    def test_legacy_follow_up_review_remains_available(self):
        from app import main
        from app.models import ReviewCreate, ReviewDecision
        with patch.dict(main._cases, {"TEST-LEGACY": {"id": "TEST-LEGACY", "status": "analysis_unavailable"}}, clear=True), patch.dict(main._reviews, {}, clear=True), patch.object(main, "_audit", []):
            review = main.submit_review("TEST-LEGACY", ReviewCreate(decision=ReviewDecision.rescan, note="Acquire a usable scan"))
            self.assertEqual(review.decision, ReviewDecision.rescan)
            self.assertEqual(main._cases["TEST-LEGACY"]["status"], "analysis_unavailable")
            self.assertEqual(len(main._audit), 1)

    def test_registry_has_no_disease_models_or_validation_claims(self):
        from app import main
        result = main.model_registry()
        self.assertEqual(result["diseases"], [])
        self.assertIsNone(result["validation_auc"])
        self.assertFalse(result["image_pipeline"]["trained_risk_classifier"])


if __name__ == "__main__":
    unittest.main()


class ContentGateTests(unittest.TestCase):
    """Non-scans must be refused before segmentation; vessel-like images must pass."""

    def test_clear_non_scans_are_blocked(self):
        rng = np.random.default_rng(0)
        cases = {
            "noise": Image.fromarray(rng.integers(0, 256, (128, 128), dtype=np.uint8)),
            "gradient": Image.fromarray(np.tile(np.linspace(0, 255, 128, dtype=np.uint8), (128, 1))),
            "checkerboard": Image.fromarray(((np.indices((128, 128)).sum(0) // 16) % 2 * 255).astype(np.uint8)),
            "inverted": ImageOps.invert(textured_gray()),
        }
        for name, image in cases.items():
            with self.subTest(name=name), patch.object(pipeline, "_trained_segmentation") as trained:
                result = pipeline.analyze_octa(encoded(image), "scan.png")
                self.assertIn(result["analysis_status"], ("modality_blocked", "quality_blocked"))
                self.assertIsNone(result["measurements"])
                trained.assert_not_called()

    def test_vessel_like_image_passes_content_gate(self):
        g = np.asarray(textured_gray(), dtype=np.float64) / 255.0
        self.assertEqual(pipeline._content_gate(g)["status"], "passed")


class PhotoAndDrawingGateTests(unittest.TestCase):
    def test_cartoon_like_drawing_is_blocked(self):
        image = Image.new("RGB", (256, 256), (240, 220, 180))
        draw = ImageDraw.Draw(image)
        draw.ellipse((40, 40, 210, 210), fill=(250, 200, 160), outline=(0, 0, 0), width=4)
        draw.ellipse((80, 90, 115, 125), fill="white", outline="black", width=3)
        draw.ellipse((140, 90, 175, 125), fill="white", outline="black", width=3)
        draw.arc((90, 140, 165, 185), 0, 180, fill="black", width=5)
        with patch.object(pipeline, "_trained_segmentation") as trained:
            result = pipeline.analyze_octa(encoded(image), "scan.png")
        self.assertIn(result["analysis_status"], ("modality_blocked", "quality_blocked"))
        trained.assert_not_called()

    def test_flat_fraction_reported(self):
        g = np.asarray(textured_gray(), dtype=np.float64) / 255.0
        self.assertIn("flat_fraction", pipeline._content_gate(g))


class FazAndAlzheimerIndexTests(unittest.TestCase):
    def capillary_field_with_faz(self, radius_px: int) -> np.ndarray:
        rng = np.random.default_rng(0)
        g = np.clip(0.45 + 0.25 * rng.standard_normal((304, 304)), 0, 1)  # dense bright capillary texture
        yy, xx = np.ogrid[:304, :304]
        g[(yy - 152) ** 2 + (xx - 152) ** 2 <= radius_px ** 2] = 0.02  # dark avascular zone
        return g

    def test_faz_outline_traces_the_boundary(self):
        square = np.zeros((10, 10), bool); square[2:5, 3:7] = True
        self.assertEqual(pipeline._faz_outline(square), "M350 250 L450 250 L550 250 L650 250 L650 350 L650 450 L550 450 L450 450 L350 450 L350 350 Z")
        self.assertIsNone(pipeline._faz_outline(np.zeros((10, 10), bool)))
        disc = pipeline._faz_mask(self.capillary_field_with_faz(30))
        xs = [int(v) for v in pipeline._faz_outline(disc)[1:-2].replace("L", "").split()[0::2]]
        self.assertAlmostEqual((min(xs) + max(xs)) / 2, 500, delta=15)  # outline centred on the disc
        self.assertAlmostEqual((max(xs) - min(xs)) / 1000 * 304, 60, delta=6)  # width = diameter

    def test_faz_area_matches_a_known_disc(self):
        for radius in (18, 30):  # about 0.10 and 0.27 mm2 on a 3x3 mm scan
            expected = np.pi * radius ** 2 * (3 / 304) ** 2
            area = pipeline._faz_mask(self.capillary_field_with_faz(radius)).sum() * (3 / 304) ** 2
            self.assertAlmostEqual(area, expected, delta=expected * 0.25)

    def test_no_dark_centre_means_no_faz(self):
        self.assertEqual(pipeline._faz_mask(np.full((304, 304), 0.6)).sum(), 0)

    def test_network_faz_may_sit_off_centre_but_not_at_the_edge(self):
        yy, xx = np.ogrid[:384, :384]
        for (cy, cx), found in (((192, 192), True), ((265, 230), True), ((30, 30), False)):
            disc = (yy - cy) ** 2 + (xx - cx) ** 2 <= 30 ** 2
            gray = np.where(disc, 0.03, 0.5)
            gray[cy, cx] = 0.9  # a bright speck inside must not leave a hole
            region = pipeline._faz_from_network(np.where(disc, 0.95, 0.02), gray)
            self.assertAlmostEqual(region.sum(), disc.sum() if found else 0, delta=disc.sum() * 0.12)
            self.assertEqual(bool(region[cy, cx]), found)

    def test_index_rises_with_faz_and_stays_bounded(self):
        scores = [pipeline._alzheimer_faz_index(a)["score"] for a in (0.05, 0.2, 0.275, 0.35, 0.5, 2.0)]
        self.assertEqual(scores, sorted(scores))
        self.assertTrue(all(0.1 < s < 0.9 for s in scores))
        self.assertEqual(pipeline._alzheimer_faz_index(0.05)["band"], "low")
        self.assertEqual(pipeline._alzheimer_faz_index(0.52)["band"], "high")

    def test_measured_result_carries_faz_and_index_but_classifier_stays_indeterminate(self):
        image = Image.fromarray((self.capillary_field_with_faz(30) * 255).astype(np.uint8))
        segmentation = pipeline.Segmentation(np.zeros((304, 304), bool), 0.0, self.capillary_field_with_faz(30) == 0.02, 0.01, 0.01, "x" * 64)
        with patch.object(pipeline, "_trained_segmentation", return_value=segmentation), \
             patch.object(pipeline, "_content_gate", return_value={"status": "passed", "reason": None}):
            result = pipeline.analyze_octa(encoded(image), "scan.png")
        self.assertEqual(result["analysis_status"], "measured")
        m = result["measurements"]
        self.assertGreater(m["faz_area_mm2"], 0.2)
        self.assertIsNotNone(m["alzheimer_faz_index"])
        self.assertIsNone(result["classification"]["risk_score"])


class PerfusionDensityTests(unittest.TestCase):
    def test_counts_signal_above_the_faz_noise_floor(self):
        g = np.full((304, 304), 0.05)
        faz = np.zeros((304, 304), bool); faz[140:164, 140:164] = True
        g[faz] = np.random.default_rng(1).uniform(0.0, 0.1, faz.sum())
        g[:, :76] = 0.8  # a quarter of the scan carries clear flow signal
        self.assertAlmostEqual(pipeline._perfusion_density(g, faz), 25.0, delta=0.5)

    def test_no_faz_means_no_perfusion(self):
        self.assertIsNone(pipeline._perfusion_density(np.full((304, 304), 0.5), np.zeros((304, 304), bool)))
