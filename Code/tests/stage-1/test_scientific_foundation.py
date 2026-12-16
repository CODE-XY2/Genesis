"""Stage 1 verification suite for services/scientific and contract parity."""

import json
import sys
from pathlib import Path

import jsonschema
import matplotlib
import numpy as np
import pandas as pd
import pytest
import scipy
import sympy
from fastapi.testclient import TestClient
from pydantic import ValidationError

from genesis_scientific.app import app
from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ScientificAnalyzeRequest,
    ScientificAnalyzeResponse,
)

ROOT_DIR = Path(__file__).resolve().parents[2]
SCHEMA_DIR = ROOT_DIR / "packages" / "contracts" / "dist" / "schemas"


def test_python_312_isolated_runtime() -> None:
    assert sys.version_info.major == 3
    assert sys.version_info.minor == 12


def test_scientific_libraries_import_and_compute() -> None:
    arr = np.array([1.0, 2.0, 3.0, 4.0])
    assert float(np.mean(arr)) == pytest.approx(2.5)
    df = pd.DataFrame({"x": arr})
    assert int(len(df)) == 4
    x = sympy.Symbol("x")
    assert sympy.diff(x**2, x) == 2 * x
    assert hasattr(scipy, "__version__")
    assert hasattr(matplotlib, "__version__")


def test_fastapi_health_and_contracts_status() -> None:
    client = TestClient(app)

    health_res = client.get("/health")
    assert health_res.status_code == 200
    health = health_res.json()
    assert health["status"] == "ok"
    assert health["service"] == "genesis-scientific"
    assert health["stage"] == "stage-1-foundation"
    assert health["contract_version"] == CONTRACT_SCHEMA_VERSION
    assert health["python_version"].startswith("3.12.")

    status_res = client.get("/contracts/status")
    assert status_res.status_code == 200
    status = status_res.json()
    assert status["contract_version"] == CONTRACT_SCHEMA_VERSION
    for pkg in ("fastapi", "pydantic", "numpy", "pandas", "scipy", "sympy", "matplotlib"):
        assert pkg in status["packages"]


def test_zod_exported_json_schema_parity_with_pydantic() -> None:
    req_schema_path = SCHEMA_DIR / "ScientificAnalyzeRequest.schema.json"
    res_schema_path = SCHEMA_DIR / "ScientificAnalyzeResponse.schema.json"
    assert req_schema_path.exists(), "Run npm run contracts:export before pytest"
    assert res_schema_path.exists(), "Run npm run contracts:export before pytest"

    req_schema = json.loads(req_schema_path.read_text(encoding="utf-8"))
    res_schema = json.loads(res_schema_path.read_text(encoding="utf-8"))

    valid_req = {"schema_version": "1.0.0", "values": [1.0, 2.0, 3.0], "alpha": 0.05}
    jsonschema.validate(instance=valid_req, schema=req_schema)
    parsed_req = ScientificAnalyzeRequest.model_validate(valid_req)
    assert parsed_req.alpha == pytest.approx(0.05)

    invalid_req = {"schema_version": "1.0.0", "values": [1.0]}  # min_length=2 violated
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(instance=invalid_req, schema=req_schema)
    with pytest.raises(ValidationError):
        ScientificAnalyzeRequest.model_validate(invalid_req)

    valid_res = {
        "schema_version": "1.0.0",
        "count": 3,
        "mean": 2.0,
        "std": 1.0,
        "p_value_vs_zero": 0.074,
    }
    jsonschema.validate(instance=valid_res, schema=res_schema)
    parsed_res = ScientificAnalyzeResponse.model_validate(valid_res)
    assert parsed_res.count == 3
