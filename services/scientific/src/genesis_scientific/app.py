"""Stage 2-hardened FastAPI scientific service boundary."""

import os
import platform
import secrets
import uuid
from importlib.metadata import version

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ScientificAnalyzeRequest,
    ScientificAnalyzeResponse,
    ScientificComputeRequest,
    ScientificComputeResponse,
    ScientificExtractRequest,
    ScientificExtractResponse,
    ScientificTranscribeRequest,
    ScientificTranscribeResponse,
    ScientificYoutubeRequest,
    ScientificYoutubeResponse,
)
from genesis_scientific.compute import analyze_dataset_compute, run_basic_analysis
from genesis_scientific.extractors import extract_artifact
from genesis_scientific.transcribe import transcribe_audio_bytes
from genesis_scientific.youtube import inspect_youtube_resource

SCIENTIFIC_PACKAGES = (
    "fastapi",
    "pydantic",
    "numpy",
    "pandas",
    "scipy",
    "sympy",
    "matplotlib",
)


def create_app() -> FastAPI:
    """Create the scientific service FastAPI application."""
    app = FastAPI(
        title="Genesis Scientific Service",
        version="0.2.0",
    )

    @app.middleware("http")
    async def attach_correlation_and_check_internal_auth(request: Request, call_next) -> Response:
        req_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        configured_token = os.environ.get("SCI_INTERNAL_TOKEN", "").strip()
        if (
            configured_token
            and request.url.path not in ("/health", "/ready")
        ):
            provided = request.headers.get("x-genesis-internal-token", "")
            if not provided or not secrets.compare_digest(provided, configured_token):
                return JSONResponse(status_code=401, content={"detail": "Invalid internal service token."})
        response = await call_next(request)
        response.headers["x-request-id"] = req_id
        return response

    @app.get("/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "service": "genesis-scientific",
            "stage": "stage-1-foundation",
            "contract_version": CONTRACT_SCHEMA_VERSION,
            "python_version": platform.python_version(),
        }

    @app.get("/ready")
    def ready() -> dict[str, object]:
        return {
            "status": "ok",
            "service": "genesis-scientific",
            "contract_version": CONTRACT_SCHEMA_VERSION,
            "python_version": platform.python_version(),
            "packages_count": len(SCIENTIFIC_PACKAGES),
        }

    @app.get("/contracts/status")
    def contracts_status() -> dict[str, object]:
        return {
            "contract_version": CONTRACT_SCHEMA_VERSION,
            "python_version": platform.python_version(),
            "packages": {pkg: version(pkg) for pkg in SCIENTIFIC_PACKAGES},
        }

    @app.post("/extract", response_model=ScientificExtractResponse)
    def extract_document(payload: ScientificExtractRequest) -> ScientificExtractResponse:
        return extract_artifact(payload)

    @app.post("/transcribe", response_model=ScientificTranscribeResponse)
    def transcribe_audio(payload: ScientificTranscribeRequest) -> ScientificTranscribeResponse:
        try:
            return transcribe_audio_bytes(payload)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/youtube/inspect", response_model=ScientificYoutubeResponse)
    def inspect_youtube(payload: ScientificYoutubeRequest) -> ScientificYoutubeResponse:
        try:
            return inspect_youtube_resource(payload.url)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/analyze", response_model=ScientificAnalyzeResponse)
    def analyze_series(payload: ScientificAnalyzeRequest) -> ScientificAnalyzeResponse:
        try:
            return run_basic_analysis(payload)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/compute/analyze-dataset", response_model=ScientificComputeResponse)
    def compute_analyze_dataset(payload: ScientificComputeRequest) -> ScientificComputeResponse:
        try:
            return analyze_dataset_compute(payload)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    return app


app = create_app()
