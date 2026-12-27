"""Repeatability: each of the 9 ROSE-O test images is sent 5 times through the website (/api/analyze).
Every run must return the same vessel mask, FAZ and densities. Accuracy is measured by scripts/evaluate_benchmark.py.
Needs the local demo running without THERMOEYE_BACKEND_KEY.
Run: backend/.venv/Scripts/python.exe scripts/evaluate_repeat.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# reuse helpers + login from evaluate_ai_real.py without running its evaluation loop
_src = (ROOT / "scripts/evaluate_ai_real.py").read_text(encoding="utf-8")
exec(_src[:_src.index("rows = [")].replace("__file__", repr(str(ROOT / "scripts/x.py"))))

KEYS = ("segmentationMaskDataUrl", "vesselDensity", "fineVesselDensity", "fazAreaMm2", "fazOutlinePath", "perfusion", "scanSizeMm", "alzheimerFazIndex")
out = []
for i in range(1, 10):
    png = (ROOT / f"test-upload-images/real-octa/rose_o_test_{i:02d}.png").read_bytes()
    runs = []
    for run in range(5):
        status, body = web(png, f"test-{i:02d}-run{run}.png")
        a = body.get("analysis", {})
        assert status == 200 and a.get("analysisStatus") == "measured", (i, run, status, a.get("failureReason"))
        runs.append(json.dumps([a.get(k) for k in KEYS]))
    out.append({"image": f"{i:02d}", "runs": 5, "identical": len(set(runs)) == 1, **{k: a.get(k) for k in KEYS[1:4]}})
    print(out[-1])
(ROOT / "docs/evidence/ai-eval/repeat_5x.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
print("identical:", sum(o["identical"] for o in out), "of", len(out), "images")
