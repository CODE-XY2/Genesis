"""Pydantic v2 contract mirrors synchronized with @genesis/contracts."""

from typing import Literal
from pydantic import BaseModel, Field

CONTRACT_SCHEMA_VERSION = "1.0.0"


class ScientificAnalyzeRequest(BaseModel):
    schema_version: Literal["1.0.0"]
    values: list[float] = Field(min_length=2)
    alpha: float = Field(default=0.05, gt=0.0, lt=1.0)


class ScientificAnalyzeResponse(BaseModel):
    schema_version: Literal["1.0.0"]
    count: int = Field(gt=0)
    mean: float
    std: float
    p_value_vs_zero: float
