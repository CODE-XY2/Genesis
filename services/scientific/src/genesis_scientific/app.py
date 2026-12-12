"""Stage 2-hardened FastAPI scientific service boundary."""

import os
import platform
import secrets
import uuid
from importlib.metadata import version

from fastapi import FastAPI, HTTPException, Request, Response

from genesis_scientific.contracts import CONTRACT_SCHEMA_VERSION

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
                raise HTTPException(status_code=401, detail="Invalid internal service token.")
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

    return app


app = create_app()
