"""Train one OCTA network on several public datasets: vessels + FAZ + scan size (3 or 6 mm) + "is this an OCTA scan?".

Vessels have two output channels because the datasets answer two different questions: ROSSA and OCTA-500 label the
main vessels and their branches (7-12% of the scan), ROSE-O also labels fine capillaries (19%). One shared channel
learned a compromise that was worse than the old model on ROSE-O.

Research only. Data (kept out of git, see DATASET_REVIEW_TH.md):
  OCTA-FRNet repo (MIT): ROSSA 918 images, OCTA-500 en-face 3 mm 200 + 6 mm 300, vessel masks
  OCTAGON (Zenodo 24341401, CC BY-NC 4.0): 213 images, FAZ drawn by clinicians, 3 and 6 mm, both plexuses
  ROSE-O (Zenodo 12775880): 39 images, vessel and FAZ masks
  OCTDL (Zenodo 10839556, CC BY 4.0): 2,064 OCT cross-sections, used only as "not an en-face OCTA scan"

Every dataset comes with a peer-reviewed paper. Labels are weighted by how they were made: drawn by people = 1.0,
ROSSA's 618 images labelled with a segmentation tool (SAM) = 0.4.

Rules that keep the score honest:
  - published test splits are kept; OCTAGON is split by person, so one person never spans two splits
  - near-duplicates of validation/test images are removed from training
  - the epoch is chosen on validation only; test images are scored once, at the end

Run: <gpu venv>/python backend/train/train_octa_multi.py --datasets D:/Themoeye/_downloads/datasets --out <dir>
"""
from __future__ import annotations

import argparse
import copy
import json
import re
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torch import nn

CHANNELS = ("vessel", "fine", "faz")
TOOL_LABEL_TRUST = 0.4
SIZE = 384  # fixed network input: 3 mm scans are upsampled, 6 mm scans stay close to native 400 px
HERE = Path(__file__).resolve().parent


# ---------- data ----------
def gray(path):
    return np.asarray(Image.open(path).convert("L"))


def resize(a, nearest=False):
    return np.asarray(Image.fromarray(a).resize((SIZE, SIZE), Image.Resampling.NEAREST if nearest else Image.Resampling.BILINEAR))


def item(src, name, img, vessel=None, fine=None, faz=None, fov=0, group=None, tag=None, trust=1.0):
    return {"src": src, "id": name, "img": resize(img), "fov": fov, "group": group, "tag": tag or src, "trust": trust,
            "vessel": None if vessel is None else resize(vessel.astype(np.uint8) * 255, True),
            "fine": None if fine is None else resize(fine.astype(np.uint8) * 255, True),
            "faz": None if faz is None else np.mean([resize(f.astype(np.uint8) * 255) for f in faz], axis=0).astype(np.uint8),
            "faz_expert": None if faz is None else resize(faz[0].astype(np.uint8) * 255) > 127}


def load_frnet(root, name, split):
    folder = root / "frnet/repo/dataset" / name / split
    labels = {p.stem: p for p in (folder / "label").iterdir()}
    fov = {"OCTA500_3M": 3, "OCTA500_6M": 6}.get(name, 0)  # ROSSA does not state its scan size per image
    return [item(name, f"{name}/{split}/{p.stem}", gray(p), gray(labels[p.stem]) > 127, fov=fov, trust=TOOL_LABEL_TRUST if split == "train_sam" else 1.0) for p in sorted((folder / "image").iterdir())]


def load_rose(split):
    n, base = (30 if split == "train" else 9), HERE / "data"
    return [item("ROSE", f"ROSE/{split}/{i:02d}", gray(base / f"octa/images/rose_o_{split}_{i:02d}.tif"),
                 fine=gray(base / f"octa/vessel_masks/rose_o_{split}_{i:02d}.tif") > 127,
                 faz=[gray(base / f"rose_o_raw/ROSE-O/{split}/gt/FAZ/{i:02d}.png") > 0], fov=3) for i in range(1, n + 1)]


def load_octagon(root):
    """Return train/val/test lists split by person."""
    base, rows = root / "octagon/x/OCTAGON2.0", []
    for eye in sorted(p for p in base.glob("health_labeled/*/*/*") if p.is_dir()):
        for scan in sorted(eye.glob("angio*.tif")):
            key, img = scan.stem.replace("angio", ""), gray(scan)
            masks = [gray(eye / f"area{key}_{who}.png") for who in ("expert", "manual") if (eye / f"area{key}_{who}.png").exists()]
            masks = [m > (int(m.min()) + int(m.max())) / 2 for m in masks]  # two-colour drawings, not 0/255
            if masks:
                rows.append(item("OCTAGON", str(scan.relative_to(base)), img, faz=masks, fov=int(key[0]),
                                 group=f"H{eye.parent.parent.name}/{eye.parent.name}", tag=f"OCTAGON {key[0]}mm {'superficial' if key[1] == 's' else 'deep'}"))
    for scan in sorted(base.glob("diabetic/*.jpg")):
        m = re.fullmatch(r"paciente(\d+)_mm(\d)_(superf|prof)", scan.stem)
        if m:
            rows.append(item("OCTAGON", scan.name, gray(scan), faz=[gray(scan.with_name(scan.stem + "_manual.jpg")) > 127], fov=int(m[2]),
                             group="D" + m[1], tag=f"OCTAGON {m[2]}mm {'superficial' if m[3] == 'superf' else 'deep'}"))
    split, rng = {}, np.random.RandomState(7)
    for prefix in "HD":
        people = sorted({r["group"] for r in rows if r["group"][0] == prefix})
        rng.shuffle(people)
        for i, person in enumerate(people):
            split[person] = "test" if i < round(len(people) * 0.30) else "val" if i < round(len(people) * 0.42) else "train"
    return {s: [r for r in rows if split[r["group"]] == s] for s in ("train", "val", "test")}


def cross_section_files(root):
    """OCT B-scan files split by patient (names are <disease>_<patient>_<n>.jpg)."""
    files = sorted((root / "octdl/x").rglob("*.jpg"))
    people = sorted({f.stem.split("_")[1] for f in files})
    np.random.RandomState(7).shuffle(people)
    split = {p: "test" if i < len(people) * 0.3 else "val" if i < len(people) * 0.4 else "train" for i, p in enumerate(people)}
    out = {"train": [], "val": [], "test": []}
    for f in files:
        out[split[f.stem.split("_")[1]]].append(f)
    return out


def load_cross_sections(root):
    return {s: [item("OCTDL", f.name, gray(f)) for f in files] for s, files in cross_section_files(root).items()}


def fingerprint(rows):
    a = np.stack([np.asarray(Image.fromarray(r["img"]).resize((32, 32), Image.Resampling.BILINEAR), dtype=np.float32).ravel() for r in rows])
    a -= a.mean(1, keepdims=True)
    return a / (np.linalg.norm(a, axis=1, keepdims=True) + 1e-6)


def load_test(root, octagon=None):
    return load_frnet(root, "ROSSA", "test") + load_frnet(root, "OCTA500_3M", "test") + load_frnet(root, "OCTA500_6M", "test") + load_rose("test") + (octagon or load_octagon(root))["test"]


def load_all(root, leave_out=None):
    oct_, rose = load_octagon(root), load_rose("train")
    train = load_frnet(root, "ROSSA", "train_manual") + load_frnet(root, "ROSSA", "train_sam") + load_frnet(root, "OCTA500_3M", "train") + load_frnet(root, "OCTA500_6M", "train") + rose[:25] + oct_["train"]
    val = load_frnet(root, "ROSSA", "val") + load_frnet(root, "OCTA500_3M", "val") + load_frnet(root, "OCTA500_6M", "val") + rose[25:] + oct_["val"]
    test = load_test(root, oct_)
    if leave_out:
        train, val = [r for r in train if r["src"] != leave_out], [r for r in val if r["src"] != leave_out]
    ft, fv, fe = fingerprint(train), fingerprint(val), fingerprint(test)
    keep_t = (ft @ np.concatenate([fv, fe]).T).max(1) < 0.95
    keep_v = (fv @ fe.T).max(1) < 0.95
    print(f"near-duplicates removed: train {int((~keep_t).sum())}, val {int((~keep_v).sum())}")
    return [r for r, k in zip(train, keep_t) if k], [r for r, k in zip(val, keep_v) if k], test


def tensors(rows):
    """Kept in main memory as bytes; batches move to the GPU."""
    zero = np.zeros((SIZE, SIZE), np.uint8)
    pick = lambda k: torch.from_numpy(np.stack([zero if r[k] is None else r[k] for r in rows]))[:, None]
    has = lambda k: torch.tensor([r[k] is not None for r in rows])
    return {"x": pick("img"), "y": torch.cat([pick(k) for k in CHANNELS], 1), "has": torch.stack([has(k) for k in CHANNELS], 1),
            "fov": torch.tensor([{3: 0, 6: 1}.get(r["fov"], -1) for r in rows]),
            "other": torch.tensor([float(r["src"] == "OCTDL") for r in rows])}


# ---------- model ----------
def block(i, o):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
                         nn.Conv2d(o, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class OCTANet(nn.Module):
    """U-Net with three mask channels (vessel, fine vessel, FAZ) and two scan logits (6 mm rather than 3 mm; not an OCTA scan). Contrast normalisation is inside the graph."""

    def __init__(self, base=16):
        super().__init__()
        c = [base, base * 2, base * 4, base * 8, base * 12]
        self.enc = nn.ModuleList([block(1, c[0])] + [block(c[i], c[i + 1]) for i in range(4)])
        self.dec = nn.ModuleList([block(c[i + 1] + c[i], c[i]) for i in range(3, -1, -1)])
        self.head, self.scan = nn.Conv2d(c[0], len(CHANNELS), 1), nn.Linear(c[4], 2)

    def forward(self, x):
        mean = x.mean((2, 3), keepdim=True)
        x = (x - mean) / (((x - mean) ** 2).mean((2, 3), keepdim=True).sqrt() + 1e-3)
        skips = []
        for i, enc in enumerate(self.enc):
            x = enc(x if i == 0 else F.max_pool2d(x, 2))
            skips.append(x)
        scan = self.scan(x.mean((2, 3)))
        for i, dec in enumerate(self.dec):
            x = dec(torch.cat([F.interpolate(x, scale_factor=2.0, mode="nearest"), skips[3 - i]], 1))
        return self.head(x), scan


# ---------- training ----------
def augment(x, y):
    """Same geometry for image and masks; intensity, noise, blur and stripes on the image only."""
    n, dev = len(x), x.device
    u = lambda lo, hi: torch.empty(n, device=dev).uniform_(lo, hi)
    turn = torch.randint(0, 4, (n,), device=dev) * (np.pi / 2) + u(-0.26, 0.26)
    scale, flip = 1 / u(0.85, 1.25), torch.where(torch.rand(n, device=dev) < 0.5, -1.0, 1.0)
    cos, sin = torch.cos(turn) * scale, torch.sin(turn) * scale
    theta = torch.stack([torch.stack([cos * flip, -sin, u(-0.12, 0.12)], 1), torch.stack([sin * flip, cos, u(-0.12, 0.12)], 1)], 1)
    grid = F.affine_grid(theta, x.shape, align_corners=False)
    x, y = (F.grid_sample(t, grid, mode="bilinear", padding_mode="reflection", align_corners=False) for t in (x, y))
    w = lambda t: t.view(n, 1, 1, 1)
    x = x.clamp(0, 1) ** w(u(0.6, 1.6)) * w(u(0.5, 1.3))
    if torch.rand(1) < 0.35:  # exports from other devices are often smoothed or rescaled
        k = int(torch.randint(2, 4, (1,)))
        x = F.interpolate(F.avg_pool2d(x, k), size=x.shape[-2:], mode="bilinear", align_corners=False)
    x = x + torch.randn_like(x) * w(u(0, 0.08)) + torch.randn(n, 1, x.shape[2], 1, device=dev) * w(u(0, 0.04))
    return x.clamp(0, 1), torch.cat([(y[:, :2] > 0.5).float(), y[:, 2:]], 1)  # FAZ stays soft where two clinicians disagree


def mask_loss(logit, target, has):
    if not has.any():
        return logit.sum() * 0
    logit, target = logit[has], target[has]
    p = torch.sigmoid(logit)
    dice = 1 - (2 * (p * target).sum((1, 2)) + 1) / (p.sum((1, 2)) + target.sum((1, 2)) + 1)
    return F.binary_cross_entropy_with_logits(logit, target) + dice.mean()


@torch.no_grad()
def predict(model, data, batch=16):
    model.eval()
    dev = next(model.parameters()).device
    masks, fov = zip(*[model(data["x"][i:i + batch].to(dev).float() / 255) for i in range(0, len(data["x"]), batch)])
    return torch.sigmoid(torch.cat(masks)), torch.sigmoid(torch.cat(fov)).cpu().numpy()


def score(rows, masks, fov):
    """Per-dataset Dice, sensitivity, precision, density error; raw FAZ Dice; scan-size accuracy."""
    p, out = (masks > 0.5).cpu().numpy(), {}
    for tag in dict.fromkeys(r["tag"] for r in rows):
        idx, res = [i for i, r in enumerate(rows) if r["tag"] == tag], {}
        for channel, key in enumerate(CHANNELS):
            use = [i for i in idx if rows[i][key] is not None]
            if use:
                gt = [rows[i]["faz_expert"] if key == "faz" else rows[i][key] > 127 for i in use]
                tp = np.array([(p[i, channel] & g).sum() for i, g in zip(use, gt)])
                ps, gs = np.array([p[i, channel].sum() for i in use]), np.array([g.sum() for g in gt])
                res[key] = {"n": len(use), "dice": round(float((2 * tp / np.maximum(1, ps + gs)).mean()), 4),
                            "sensitivity": round(float((tp / np.maximum(1, gs)).mean()), 4), "precision": round(float((tp / np.maximum(1, ps)).mean()), 4),
                            "area_bias_pct": round(float((ps - gs).mean() / SIZE ** 2 * 100), 2),
                            "area_r": round(float(np.corrcoef(ps, gs)[0, 1]), 3) if len(use) > 2 else None}
        known = [i for i in idx if rows[i]["fov"]]
        if known:
            res["scan_size_accuracy"] = round(float(np.mean([(fov[i, 0] > 0.5) == (rows[i]["fov"] == 6) for i in known])), 4)
        res["taken_for_other_modality"] = round(float(np.mean([fov[i, 1] > 0.5 for i in idx])), 4)
        out[tag] = res
    return out


def headline(s):
    v = [r[k]["dice"] for r in s.values() for k in ("vessel", "fine") if k in r]
    f = [r["faz"]["dice"] for r in s.values() if "faz" in r]
    return float(np.mean(v)), float(np.mean(f)) if f else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--datasets", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--base", type=int, default=16)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--leave-out", help="dataset name to exclude from training, to test on an unseen source")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(a.seed)
    torch.backends.cudnn.benchmark = True
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    train, val, test = load_all(a.datasets, a.leave_out)
    other = load_cross_sections(a.datasets)
    train, val, test = train + other["train"], val + other["val"], test + other["test"]
    print(f"train {len(train)}  val {len(val)}  test {len(test)}  device {dev}", flush=True)
    T, V = tensors(train), tensors(val)
    model = OCTANet(a.base).to(dev)
    ema = copy.deepcopy(model)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=1e-3)
    # Images with fine-vessel or FAZ labels are the minority, so they are drawn more often.
    weight = (1.0 + 2.0 * T["has"][:, 2] + 4.0 * T["has"][:, 1]) * torch.tensor([r["trust"] for r in train])
    cross = T["other"] == 1  # cross-sections fill 10% of the batches, however many there are
    weight[cross] = 0.1 * weight[~cross].sum() / 0.9 / cross.sum()
    steps = int((~cross).sum()) // a.batch
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=a.epochs * steps, pct_start=0.15)
    best, history, t0 = -1.0, [], time.time()
    for epoch in range(1, a.epochs + 1):
        model.train()
        order, total = torch.multinomial(weight, steps * a.batch, replacement=True), 0.0
        for i in range(0, len(order), a.batch):
            b = order[i:i + a.batch]
            x, y = augment(T["x"][b].to(dev).float() / 255, T["y"][b].to(dev).float() / 255)
            has, six, other_scan = (T[k][b].to(dev) for k in ("has", "fov", "other"))
            masks, fov = model(x)
            loss = sum(mask_loss(masks[:, c], y[:, c], has[:, c]) for c in range(len(CHANNELS)))
            known = six >= 0
            if known.any():
                loss = loss + 0.2 * F.binary_cross_entropy_with_logits(fov[known, 0], six[known].float())
            loss = loss + 0.2 * F.binary_cross_entropy_with_logits(fov[:, 1], other_scan)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            total += float(loss.detach())
            with torch.no_grad():
                for e, m in zip(ema.state_dict().values(), model.state_dict().values()):
                    e.lerp_(m, 0.005) if e.is_floating_point() else e.copy_(m)
        if epoch % 2 == 0 or epoch == a.epochs:
            s = score(val, *predict(ema, V))
            vd, fd = headline(s)
            history.append({"epoch": epoch, "loss": round(total / steps, 4), "val_vessel_dice": round(vd, 4), "val_faz_dice": round(fd, 4)})
            print(f"epoch {epoch}/{a.epochs} loss {total / steps:.3f} val vessel {vd:.4f} faz {fd:.4f} ({time.time() - t0:.0f}s)", flush=True)
            if vd + fd > best:
                best = vd + fd
                torch.save(ema.state_dict(), a.out / "octa_multi.pt")
    model.load_state_dict(torch.load(a.out / "octa_multi.pt", map_location=dev, weights_only=True))
    result = score(test, *predict(model, tensors(test)))
    print(json.dumps(result, indent=1))
    (a.out / "report.json").write_text(json.dumps({
        "args": {k: str(v) for k, v in vars(a).items()}, "counts": {"train": len(train), "val": len(val), "test": len(test)},
        "parameters": sum(p.numel() for p in model.parameters()), "history": history, "test": result, "test_ids": [r["id"] for r in test]}, indent=1), encoding="utf-8")
    model.cpu().eval()
    torch.onnx.export(model, torch.rand(1, 1, SIZE, SIZE), a.out / "octa_multi.onnx", input_names=["image"],
                      output_names=["mask_logits", "scan_logits"], opset_version=17, dynamo=False)


if __name__ == "__main__":
    main()
