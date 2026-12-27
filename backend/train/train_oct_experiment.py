"""Phase 4 experiment: can one small network tell AMD, DME, epiretinal membrane and normal apart on OCT cross-sections?

Research only and not connected to the app. The project rule stands: no disease claim without evidence.
Pass mark, fixed in docs/PLAN_2026-12-27_TH.md before the first run: balanced accuracy >= 0.90 on unseen OCTDL patients
and >= 0.80 on Kermany, a different source (other hospitals and another scanner).

Data: OCTDL (Kulyabin et al., Scientific Data 2024, CC BY 4.0), split by patient; Kermany test set, 1,000 images
(Kermany et al., Cell 2018, CC BY 4.0), never used for training or for choosing an epoch.
Run: <gpu venv>/python backend/train/train_oct_experiment.py --datasets D:/Themoeye/_downloads/datasets --out <dir>
"""
from __future__ import annotations

import argparse
import io
import json
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torchvision.models import ResNet18_Weights, resnet18

from train_octa_multi import cross_section_files

CLASSES = ("AMD", "DME", "ERM", "NO")
KERMANY = {"CNV": "AMD", "DRUSEN": "AMD", "DME": "DME", "NORMAL": "NO"}  # both CNV and drusen are AMD signs; no ERM there
H, W = 256, 384


def picture(image):
    """Crop to the lit part (both sources pad with black or white) and resize."""
    a = np.asarray(image.convert("L"))
    a = np.where(a > 250, 0, a)  # white padding in Kermany
    rows, cols = np.flatnonzero(a.mean(1) > 6), np.flatnonzero(a.mean(0) > 6)
    if len(rows) > 32 and len(cols) > 32:
        a = a[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1]
    return np.asarray(Image.fromarray(a.astype(np.uint8)).resize((W, H), Image.Resampling.BILINEAR))


def octdl(root):
    return {s: [(picture(Image.open(f)), CLASSES.index(f.parent.name), f.stem.split("_")[1]) for f in files if f.parent.name in CLASSES]
            for s, files in cross_section_files(root).items()}


def kermany(root):
    import pyarrow.parquet as pq
    table = pq.read_table(root / "kermany/test.parquet")
    names = json.loads(table.schema.metadata[b"huggingface"])["info"]["features"]["label"]["names"]
    return [(picture(Image.open(io.BytesIO(r["image"]["bytes"]))), CLASSES.index(KERMANY[names[r["label"]].upper()]), str(i)) for i, r in enumerate(table.to_pylist())]


def augment(x):
    n, dev = len(x), x.device
    u = lambda lo, hi: torch.empty(n, device=dev).uniform_(lo, hi)
    angle, scale, flip = u(-0.2, 0.2), 1 / u(0.85, 1.3), torch.where(torch.rand(n, device=dev) < 0.5, -1.0, 1.0)
    theta = torch.stack([torch.stack([torch.cos(angle) * scale * flip, -torch.sin(angle) * scale, u(-0.1, 0.1)], 1),
                         torch.stack([torch.sin(angle) * scale * flip, torch.cos(angle) * scale, u(-0.15, 0.15)], 1)], 1)
    x = F.grid_sample(x, F.affine_grid(theta, x.shape, align_corners=False), align_corners=False)
    w = lambda t: t.view(n, 1, 1, 1)
    x = x.clamp(0, 1) ** w(u(0.6, 1.6)) * w(u(0.7, 1.3))
    if torch.rand(1) < 0.5:  # scanners differ in smoothness and speckle
        k = int(torch.randint(2, 4, (1,)))
        x = F.interpolate(F.avg_pool2d(x, k), size=(H, W), mode="bilinear", align_corners=False)
    return (x + torch.randn_like(x) * w(u(0, 0.1))).clamp(0, 1)


def forward(model, x):
    """Per-image contrast normalisation, then the three channels ImageNet weights expect."""
    x = (x - x.mean((2, 3), keepdim=True)) / (x.std((2, 3), keepdim=True) + 1e-3)
    return model(x.expand(-1, 3, -1, -1))


@torch.no_grad()
def predict(model, rows, dev):
    model.eval()
    x = torch.from_numpy(np.stack([r[0] for r in rows]))[:, None]
    return np.concatenate([(forward(model, b := x[i:i + 32].to(dev).float() / 255).softmax(1) + forward(model, b.flip(-1)).softmax(1)).cpu().numpy() / 2 for i in range(0, len(x), 32)])


def balanced(y, p, classes):
    return float(np.mean([(p[y == c] == c).mean() for c in classes if (y == c).any()]))


def report(rows, prob, classes):
    """Balanced accuracy with a 95% interval from resampling patients, and recall per class."""
    y, who, p = np.array([r[1] for r in rows]), np.array([r[2] for r in rows]), prob.copy()
    p[:, [c for c in range(len(CLASSES)) if c not in classes]] = -1  # a class the source does not have cannot be the answer
    p, people, rng = p.argmax(1), np.unique(who), np.random.RandomState(0)
    where = {w: np.flatnonzero(who == w) for w in people}
    boot = [balanced(y[i], p[i], classes) for i in (np.concatenate([where[w] for w in rng.choice(people, len(people))]) for _ in range(500))]
    return {"images": len(y), "patients": len(people), "balanced_accuracy": round(balanced(y, p, classes), 3), "ci95": [round(float(v), 3) for v in np.percentile(boot, [2.5, 97.5])],
            "recall": {CLASSES[c]: round(float((p[y == c] == c).mean()), 3) for c in classes}, "confusion": [[int(((y == a) & (p == b)).sum()) for b in classes] for a in classes]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--datasets", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--epochs", type=int, default=25)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(42)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    data = octdl(a.datasets)
    train, val, test = data["train"], data["val"], data["test"]
    x, y = torch.from_numpy(np.stack([r[0] for r in train]))[:, None], torch.tensor([r[1] for r in train])
    model = resnet18(weights=ResNet18_Weights.IMAGENET1K_V1)
    model.fc = torch.nn.Sequential(torch.nn.Dropout(0.4), torch.nn.Linear(512, len(CLASSES)))
    model.to(dev)
    opt = torch.optim.AdamW(model.parameters(), lr=3e-4, weight_decay=0.05)
    weight, steps = 1.0 / torch.bincount(y).float()[y], len(train) // 24
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-4, total_steps=steps * a.epochs, pct_start=0.2)
    best, history, t0 = -1.0, [], time.time()
    for epoch in range(1, a.epochs + 1):
        model.train()
        for b in torch.multinomial(weight, steps * 24, replacement=True).view(steps, 24):
            loss = F.cross_entropy(forward(model, augment(x[b].to(dev).float() / 255)), y[b].to(dev), label_smoothing=0.1)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
        score = balanced(np.array([r[1] for r in val]), predict(model, val, dev).argmax(1), range(4))
        history.append(round(score, 4))
        if score >= best:
            best = score
            torch.save(model.state_dict(), a.out / "oct_resnet18.pt")
        print(f"epoch {epoch}/{a.epochs} loss {float(loss):.3f} val balanced accuracy {score:.3f} ({time.time() - t0:.0f}s)", flush=True)
    model.load_state_dict(torch.load(a.out / "oct_resnet18.pt", map_location=dev, weights_only=True))
    outside = kermany(a.datasets)
    result = {"counts": {s: len(r) for s, r in data.items()}, "val_history": history, "octdl_test": report(test, predict(model, test, dev), range(4)),
              "kermany_external": report(outside, predict(model, outside, dev), [0, 1, 3])}
    result["passes"] = result["octdl_test"]["balanced_accuracy"] >= 0.90 and result["kermany_external"]["balanced_accuracy"] >= 0.80
    (a.out / "report.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in result.items() if k != "val_history"}, indent=1))


if __name__ == "__main__":
    main()
