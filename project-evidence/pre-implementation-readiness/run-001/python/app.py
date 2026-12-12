from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
import numpy as np
import pandas as pd
import scipy.stats as stats
import sympy as sp
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import time

app = FastAPI(title="Genesis P0.5 Python Probe")


class CalcRequest(BaseModel):
    values: list[float] = Field(min_length=2)
    alpha: float = Field(gt=0.0, lt=1.0, default=0.05)
    delay_ms: int = Field(ge=0, le=5000, default=0)


class CalcResponse(BaseModel):
    count: int
    mean: float
    std: float
    p_value_vs_zero: float
    symbolic_integral: str
    matplotlib_backend: str


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/analyze", response_model=CalcResponse)
def analyze(req: CalcRequest):
    if req.delay_ms > 0:
        time.sleep(req.delay_ms / 1000.0)
    arr = np.array(req.values, dtype=np.float64)
    if np.any(np.isnan(arr)) or np.any(np.isinf(arr)):
        raise HTTPException(status_code=422, detail="NaN or Inf values are not permitted")
    s = pd.Series(arr)
    t_res = stats.ttest_1samp(arr, popmean=0.0)
    x = sp.Symbol("x")
    integral = str(sp.integrate(x**2, (x, 0, 3)))
    return CalcResponse(
        count=int(s.count()),
        mean=float(s.mean()),
        std=float(s.std(ddof=1)),
        p_value_vs_zero=float(t_res.pvalue),
        symbolic_integral=integral,
        matplotlib_backend=matplotlib.get_backend(),
    )
