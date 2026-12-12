"""Deterministic numerical and statistical compute kernels for Genesis (NumPy + SciPy)."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import stats

from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    RegressionComputeResult,
    ScientificAnalyzeRequest,
    ScientificAnalyzeResponse,
    ScientificComputeRequest,
    ScientificComputeResponse,
    SeriesComputeMetric,
    ValidationCheck,
)


def run_basic_analysis(payload: ScientificAnalyzeRequest) -> ScientificAnalyzeResponse:
    """Run deterministic 1-sample t-test against zero."""
    arr = np.asarray(payload.values, dtype=np.float64)
    if not np.all(np.isfinite(arr)):
        raise ValueError("All numerical values must be finite.")
    mean = float(np.mean(arr))
    std = float(np.std(arr, ddof=1))
    _, p_val = stats.ttest_1samp(arr, 0.0)
    if math.isnan(float(p_val)):
        p_val = 1.0
    return ScientificAnalyzeResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        count=int(arr.size),
        mean=mean,
        std=std,
        p_value_vs_zero=float(p_val),
    )


def analyze_dataset_compute(payload: ScientificComputeRequest) -> ScientificComputeResponse:
    """Compute descriptive statistics, confidence intervals, optional regression, and sensitivity."""
    metrics: list[SeriesComputeMetric] = []
    validation_checks: list[ValidationCheck] = []
    series_arrays: dict[str, np.ndarray] = {}

    for item in payload.series:
        arr = np.asarray(item.values, dtype=np.float64)
        if not np.all(np.isfinite(arr)):
            raise ValueError(f"Series '{item.name}' contains non-finite values.")
        series_arrays[item.name] = arr

        count = int(arr.size)
        vmin = float(np.min(arr))
        vmax = float(np.max(arr))
        mean = float(np.mean(arr))
        median = float(np.median(arr))
        std = float(np.std(arr, ddof=1)) if count > 1 else 0.0
        se = float(std / math.sqrt(count)) if count > 0 else 0.0

        if se == 0.0 or count <= 1:
            ci_low = mean
            ci_high = mean
        else:
            t_crit = float(stats.t.ppf(0.5 + payload.confidence_level / 2.0, df=count - 1))
            margin = t_crit * se
            ci_low = mean - margin
            ci_high = mean + margin

        bounds_valid = True
        if payload.bounds is not None:
            if payload.bounds.min is not None and vmin < payload.bounds.min:
                bounds_valid = False
            if payload.bounds.max is not None and vmax > payload.bounds.max:
                bounds_valid = False

        metrics.append(
            SeriesComputeMetric(
                name=item.name,
                unit=item.unit,
                count=count,
                min=vmin,
                max=vmax,
                mean=mean,
                median=median,
                std=std,
                standard_error=se,
                ci_lower=float(ci_low),
                ci_upper=float(ci_high),
                bounds_valid=bounds_valid,
            )
        )
        validation_checks.append(
            ValidationCheck(
                name=f"series.{item.name}.finite_and_bounds",
                passed=bounds_valid,
                detail=(
                    f"n={count}, mean={mean:.4g}, min={vmin:.4g}, max={vmax:.4g}, bounds_valid={bounds_valid}"
                ),
            )
        )

    regression: RegressionComputeResult | None = None
    if payload.analysis_mode in ("linear_regression", "sensitivity_sweep"):
        x_name = payload.x_series_name or (payload.series[0].name if len(payload.series) >= 2 else None)
        y_name = payload.y_series_name or (payload.series[1].name if len(payload.series) >= 2 else None)
        if x_name and y_name and x_name in series_arrays and y_name in series_arrays:
            x_arr = series_arrays[x_name]
            y_arr = series_arrays[y_name]
            if x_arr.size != y_arr.size:
                raise ValueError("Regression series x and y must have the same length.")
            if float(np.std(x_arr)) == 0.0:
                raise ValueError("Independent regression series has zero variance.")
            lin = stats.linregress(x_arr, y_arr)
            r_sq = float(lin.rvalue**2)
            regression = RegressionComputeResult(
                x_name=x_name,
                y_name=y_name,
                slope=float(lin.slope),
                intercept=float(lin.intercept),
                r_squared=r_sq,
                p_value=float(lin.pvalue),
                std_err=float(lin.stderr),
            )
            validation_checks.append(
                ValidationCheck(
                    name=f"regression.{x_name}_vs_{y_name}",
                    passed=math.isfinite(r_sq),
                    detail=f"slope={lin.slope:.4g}, intercept={lin.intercept:.4g}, R2={r_sq:.4g}, p={lin.pvalue:.4g}",
                )
            )

    sensitivity_summary: dict[str, Any] | None = None
    if payload.analysis_mode == "sensitivity_sweep":
        perturbations: list[dict[str, Any]] = []
        for metric in metrics:
            arr = series_arrays[metric.name]
            p10 = float(np.percentile(arr, 10))
            p50 = float(np.percentile(arr, 50))
            p90 = float(np.percentile(arr, 90))
            rel_spread = float((p90 - p10) / abs(p50)) if abs(p50) > 1e-12 else 0.0
            perturbations.append(
                {
                    "series": metric.name,
                    "p10": p10,
                    "p50": p50,
                    "p90": p90,
                    "relative_iq_spread": rel_spread,
                    "plus_minus_10pct_mean": [metric.mean * 0.9, metric.mean * 1.1],
                }
            )
        sensitivity_summary = {
            "method": "percentile_and_10pct_band",
            "series_count": len(perturbations),
            "perturbations": perturbations,
        }

    return ScientificComputeResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        analysis_mode=payload.analysis_mode,
        metrics=metrics,
        regression=regression,
        sensitivity_summary=sensitivity_summary,
        validation_checks=validation_checks,
    )
