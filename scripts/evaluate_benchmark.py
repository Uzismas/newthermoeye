"""Score the deployed model and the previous one on the same 320 held-out images, and write the numbers the website shows.

New model: the exact functions the API runs (app/octa_pipeline.py), on the 384 px grid the network uses.
Previous model: octa_vessel_unet_legacy.onnx (30 ROSE-O training images, 256 px) and the brightness-rule FAZ.
Splits and labels come from backend/train/train_octa_multi.py; no test image was used for training or for choosing an epoch.

Run: <gpu venv>/python scripts/evaluate_benchmark.py D:/Themoeye/_downloads/datasets
Writes features/clinical-console/model-benchmark.json
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "backend/train")]
import train_octa_multi as T  # noqa: E402
from app import octa_pipeline as P  # noqa: E402

MODELS = ROOT / "backend/models/octa"
options = ort.SessionOptions()
options.intra_op_num_threads = 1
legacy = ort.InferenceSession(str(MODELS / "octa_vessel_unet_legacy.onnx"), options, providers=["CPUExecutionProvider"])


def old_vessels(gray):
    x = np.float32(P._square_grid(gray, 256))[None, None]
    mask = Image.fromarray(np.uint8(legacy.run(None, {"image": x})[0][0, 0] > 0) * 255)
    return np.asarray(mask.resize(gray.shape[::-1], Image.Resampling.NEAREST)) > 0


def to(mask, shape):
    return np.asarray(Image.fromarray(np.uint8(mask) * 255).resize(shape[::-1], Image.Resampling.NEAREST)) > 127


def dice(a, b):
    return 2 * (a & b).sum() / max(1, a.sum() + b.sum())


test = T.load_test(Path(sys.argv[1]))
rows, rose = {}, []


def infer(r):
    gray = r["img"].astype(np.float32) / 255
    return gray, P._run_network(gray), old_vessels(gray)


def refused(path):
    try:
        return P.analyze_octa(path.read_bytes(), "scan.jpg")["analysis_status"] != "measured"
    except P.OCTAInputError:
        return True


cross_sections = T.cross_section_files(Path(sys.argv[1]))["test"]
with ThreadPoolExecutor(8) as pool:  # each network runs on one thread
    outputs = list(pool.map(infer, test))
    stopped = list(pool.map(refused, cross_sections))
for r, (gray, ((vessel, fine, faz), (six_mm, other_modality), _), old_vessel) in zip(test, outputs):
    faz = P._faz_from_network(faz, gray)
    out = rows.setdefault(r["tag"], {"vessel": [], "faz": [], "scan": []})
    truth = r["vessel"] if r["vessel"] is not None else r["fine"]
    if truth is not None:
        truth, new, old = truth > 127, (vessel if r["vessel"] is not None else fine) > P.ONNX_THRESHOLD, old_vessel
        out["vessel"].append([dice(old, truth), dice(new, truth), (new & truth).sum() / truth.sum(), (new & truth).sum() / max(1, new.sum()),
                              old.mean() * 100, new.mean() * 100, truth.mean() * 100])
    if r["faz"] is not None:
        old, truth, mm2 = to(P._faz_mask(gray), gray.shape), r["faz_expert"], r["fov"] ** 2
        out["faz"].append([dice(old, truth), dice(faz, truth), old.mean() * mm2, faz.mean() * mm2, truth.mean() * mm2])
    if r["src"] == "ROSE":  # the nine images shown one by one on the website
        expert = r["faz_expert"].mean() * 9
        rose.append((r["id"][-2:], fine, r["fine"] > 127, dice(faz, r["faz_expert"]), faz.mean() * 9, expert))
    if r["fov"]:
        out["scan"].append((six_mm > 0.5) == (r["fov"] == 6))

f = lambda v, n=3: round(float(v), n)
report = {"modelSha": sha256((MODELS / "octa_vessel_unet.onnx").read_bytes()).hexdigest(), "testImages": len(test), "vessel": [], "faz": []}
for tag, o in rows.items():
    if o["vessel"]:
        v = np.array(o["vessel"])
        report["vessel"].append({"dataset": tag, "images": len(v), "oldDice": f(v[:, 0].mean()), "dice": f(v[:, 1].mean()), "worseImages": int((v[:, 1] < v[:, 0]).sum()),
                                 "sensitivity": f(v[:, 2].mean()), "precision": f(v[:, 3].mean()),
                                 "oldDensityError": f(np.abs(v[:, 4] - v[:, 6]).mean(), 2), "densityError": f(np.abs(v[:, 5] - v[:, 6]).mean(), 2),
                                 "oldDensityR": f(np.corrcoef(v[:, 4], v[:, 6])[0, 1]), "densityR": f(np.corrcoef(v[:, 5], v[:, 6])[0, 1])})
    if o["faz"]:
        v = np.array(o["faz"])
        report["faz"].append({"dataset": tag, "images": len(v), "oldDice": f(v[:, 0].mean()), "dice": f(v[:, 1].mean()), "missed": int((v[:, 1] < 0.5).sum()), "oldMissed": int((v[:, 0] < 0.5).sum()),
                              "oldErrorMm2": f(np.abs(v[:, 2] - v[:, 4]).mean()), "errorMm2": f(np.abs(v[:, 3] - v[:, 4]).mean()), "r": f(np.corrcoef(v[:, 3], v[:, 4])[0, 1])})
# OCT cross-sections go through the whole upload path; scans that the network alone would wrongly refuse are counted too.
report["modality"] = {"crossSections": len(stopped), "refused": int(sum(stopped)), "octaScans": len(test),
                      "wronglyRefused": int(sum(o[1][1][1] > 0.5 for o in outputs))}
scans = [s for o in rows.values() for s in o["scan"]]
report["scanSize"] = {"images": len(scans), "correct": int(sum(scans))}

# ROSE-O in detail: pixel counts, ROC over probability thresholds, and one row per image.
band = lambda mm2: P._alzheimer_faz_index(mm2)["band"]
prob, truth = np.stack([r[1] for r in rose]), np.stack([r[2] for r in rose])
counts = lambda p, t: {"tp": int((p & t).sum()), "fn": int((~p & t).sum()), "fp": int((p & ~t).sum()), "tn": int((~p & ~t).sum())}
rates = lambda c: (c["fp"] / (c["fp"] + c["tn"]), c["tp"] / (c["tp"] + c["fn"]))
curve = [rates(counts(prob > t, truth)) for t in (1, .99, .97, .95, .9, .8, .7, .6, .5, .4, .3, .2, .1, .05, .02, .01, .005, .001, 0)] + [(1.0, 1.0)]
per = [(i, counts(p > P.ONNX_THRESHOLD, t), d, a, e) for i, p, t, d, a, e in rose]
total = counts(prob > P.ONNX_THRESHOLD, truth)
mean = lambda g: f(np.mean([g(c) for _, c, *_ in per]))
areas = np.array([(a, e) for *_, a, e in per])
report["trainImages"] = json.loads((MODELS / "model_card.json").read_text(encoding="utf-8"))["training"]["images"]
report["rose"] = {
    "vessel": {"auc": f(np.trapezoid([y for _, y in curve], [x for x, _ in curve])), "accuracy": mean(lambda c: (c["tp"] + c["tn"]) / truth[0].size), "dice": mean(lambda c: 2 * c["tp"] / (2 * c["tp"] + c["fp"] + c["fn"])),
               "sensitivity": mean(lambda c: rates(c)[1]), "specificity": mean(lambda c: 1 - rates(c)[0]), "precision": mean(lambda c: c["tp"] / (c["tp"] + c["fp"]))},
    "pixels": total, "roc": [[f(x, 4), f(y, 4)] for x, y in curve], "rocAtThreshold": dict(zip(("fpr", "tpr"), (f(v, 4) for v in rates(total)))),
    "faz": {"dice": f(np.mean([d for _, _, d, *_ in per]), 2), "maeMm2": f(np.abs(areas[:, 0] - areas[:, 1]).mean()), "r": f(np.corrcoef(areas.T)[0, 1]), "bandAgree": sum(band(a) == band(e) for a, e in areas)},
    "perImage": [{"id": i, "accuracy": f(100 * (c["tp"] + c["tn"]) / truth[0].size, 1), "dice": f(2 * c["tp"] / (2 * c["tp"] + c["fp"] + c["fn"])), "sensitivity": f(100 * rates(c)[1], 1), "specificity": f(100 - 100 * rates(c)[0], 1),
                  "fazDice": f(d), "faz": f(a), "expertFaz": f(e), "band": band(a), "expertBand": band(e)} for i, c, d, a, e in per]}
print(json.dumps(report, indent=1))
if "--dry-run" not in sys.argv:
    (ROOT / "features/clinical-console/model-benchmark.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
