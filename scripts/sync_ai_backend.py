"""Copy the AI service into the clone of the private repo that Render deploys (Uzismas/eyezheimer-ai).

This repo is the only place to edit the service. Changes are staged in the clone, never committed or pushed: review them, then push there.
Run: backend/.venv/Scripts/python.exe scripts/sync_ai_backend.py [clone_dir]
"""
import json
import shutil
import subprocess
import sys
from hashlib import sha256
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "D:/Themoeye/_downloads/eyezheimer-ai")
MODEL = BACKEND / "models/octa/octa_vessel_unet.onnx"
CARD = BACKEND / "models/octa/model_card.json"

if not (OUT / ".git").exists() or not (OUT / "app/octa_pipeline.py").is_file():
    sys.exit(f"{OUT} is not a clone of the AI service repo")
if sha256(MODEL.read_bytes()).hexdigest() != json.loads(CARD.read_text(encoding="utf-8"))["artifact_sha256"]:
    sys.exit("The model file does not match model_card.json; nothing copied")

shutil.rmtree(OUT / "app")  # so files deleted here are deleted there too
shutil.copytree(BACKEND / "app", OUT / "app", ignore=shutil.ignore_patterns("__pycache__"))
shutil.copy(MODEL, OUT / "models/octa")
shutil.copy(CARD, OUT / "models/octa")
shutil.copy(BACKEND / "requirements-local.txt", OUT / "requirements.txt")

subprocess.run(["git", "-C", str(OUT), "add", "-A"], capture_output=True, check=True)  # staging ignores line-ending-only differences
changes = subprocess.run(["git", "-C", str(OUT), "diff", "--cached", "--stat"], capture_output=True, text=True, check=True).stdout
print(f"Copied to {OUT}. To review, commit and push there:\n{changes or 'nothing, the clone already has this version'}")
