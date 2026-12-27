"""Thermoeye inference API: health, readiness and the key-protected /octa routes. Cases and reviews live in the web app."""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.octa_routes import router as octa_router
from app.octa_pipeline import PIPELINE_VERSION, PREPROCESSING_VERSION, inspect_model_readiness

app = FastAPI(title="Thermoeye Clinical API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(octa_router)


def _model_readiness():
    return inspect_model_readiness()


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "thermoeye-local-backend"}


@app.get("/readiness")
def readiness_check():
    model = _model_readiness()
    ready = model["status"] == "ready"
    payload = {
        "status": "ready" if ready else "degraded",
        "backend": "ready", "engine": model["engine"],
        "pipeline_version": PIPELINE_VERSION, "preprocessing_version": PREPROCESSING_VERSION,
        "model": model,
    }
    return JSONResponse(payload, status_code=200 if ready else 503)
