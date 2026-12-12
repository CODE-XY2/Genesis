"""Stage 1 FastAPI scientific foundation boundary."""

import platform
from importlib.metadata import version

from fastapi import FastAPI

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
    """Create the Stage 1 scientific foundation FastAPI instance."""
    app = FastAPI(
        title="Genesis Scientific Service Foundation",
        version="0.1.0",
    )

    @app.get("/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "service": "genesis-scientific",
            "stage": "stage-1-foundation",
            "contract_version": CONTRACT_SCHEMA_VERSION,
            "python_version": platform.python_version(),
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
