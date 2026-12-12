"""Stage 6 scientific FastAPI compute & contract parity tests."""

import json
import os
from pathlib import Path
from fastapi.testclient import TestClient

from genesis_scientific.app import create_app
from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ScientificComputeRequest,
    ScientificComputeResponse,
    StageQualityCheckpoint,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_DIR = REPO_ROOT / "packages" / "contracts" / "dist" / "schemas"


def test_stage6_contract_schema_exports_match_pydantic():
    """Verify exported Stage 6 JSON schemas mirror Pydantic v2 models."""
    req_schema = json.loads((SCHEMA_DIR / "ScientificComputeRequest.schema.json").read_text())
    res_schema = json.loads((SCHEMA_DIR / "ScientificComputeResponse.schema.json").read_text())
    cp_schema = json.loads((SCHEMA_DIR / "StageQualityCheckpoint.schema.json").read_text())

    assert set(req_schema["properties"].keys()) == set(ScientificComputeRequest.model_fields.keys())
    assert set(res_schema["properties"].keys()) == set(ScientificComputeResponse.model_fields.keys())
    assert set(cp_schema["properties"].keys()) == set(StageQualityCheckpoint.model_fields.keys())


def test_compute_analyze_dataset_regression_and_sensitivity():
    """Exercise /compute/analyze-dataset across regression + sensitivity sweep modes."""
    prev_token = os.environ.pop("SCI_INTERNAL_TOKEN", None)
    try:
        client = TestClient(create_app())
        payload = {
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "analysis_mode": "sensitivity_sweep",
            "series": [
                {"name": "irradiance_wm2", "values": [600.0, 700.0, 800.0, 900.0, 1000.0], "unit": "W/m2"},
                {"name": "efficiency", "values": [0.60, 0.63, 0.66, 0.69, 0.72], "unit": "ratio"},
            ],
            "x_series_name": "irradiance_wm2",
            "y_series_name": "efficiency",
            "confidence_level": 0.95,
            "bounds": {"min": 0.0, "max": 1050.0},
        }
        resp = client.post("/compute/analyze-dataset", json=payload)
        assert resp.status_code == 200
        body = ScientificComputeResponse.model_validate(resp.json())
        assert len(body.metrics) == 2
        assert body.metrics[0].mean == 800.0
        assert all(m.bounds_valid for m in body.metrics)
        assert body.regression is not None
        assert body.regression.r_squared > 0.999
        assert abs(body.regression.slope - 0.0003) < 1e-6
        assert body.sensitivity_summary is not None
        assert body.sensitivity_summary["series_count"] == 2
        assert all(chk.passed for chk in body.validation_checks)
    finally:
        if prev_token is not None:
            os.environ["SCI_INTERNAL_TOKEN"] = prev_token


def test_compute_rejects_bad_length_and_invalid_token():
    """Verify validation bounds (422) and internal token enforcement (401)."""
    prev_token = os.environ.get("SCI_INTERNAL_TOKEN")
    os.environ["SCI_INTERNAL_TOKEN"] = "stage6-internal-secret"
    try:
        client = TestClient(create_app())
        unauth = client.post(
            "/compute/analyze-dataset",
            json={
                "schema_version": CONTRACT_SCHEMA_VERSION,
                "series": [{"name": "x", "values": [1.0, 2.0]}],
            },
        )
        assert unauth.status_code == 401

        mismatch = client.post(
            "/compute/analyze-dataset",
            headers={"x-genesis-internal-token": "stage6-internal-secret"},
            json={
                "schema_version": CONTRACT_SCHEMA_VERSION,
                "analysis_mode": "linear_regression",
                "series": [
                    {"name": "x", "values": [1.0, 2.0, 3.0]},
                    {"name": "y", "values": [2.0, 4.0]},
                ],
            },
        )
        assert mismatch.status_code == 422
    finally:
        if prev_token is None:
            os.environ.pop("SCI_INTERNAL_TOKEN", None)
        else:
            os.environ["SCI_INTERNAL_TOKEN"] = prev_token
