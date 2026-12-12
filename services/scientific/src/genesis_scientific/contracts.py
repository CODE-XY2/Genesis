"""Pydantic v2 contract mirrors synchronized with @genesis/contracts."""

from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator

CONTRACT_SCHEMA_VERSION = "1.0.0"

AgentId = Literal[
    "GENESIS",
    "ATLAS",
    "HYPATIA",
    "ARCHIMEDES",
    "NEWTON",
    "GAUSS",
    "DA_VINCI",
]

ResearchStage = Literal[
    "intake_planning",
    "data_collection",
    "gap_hypothesis_analysis",
    "methodology_simulation_design",
    "code_execution",
    "data_processing_analysis",
    "reporting",
    "completed",
]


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


class RetryPolicy(BaseModel):
    max_attempts: int = Field(ge=1, le=10)
    backoff_ms: int = Field(ge=0)


class AgentHandoffEnvelope(BaseModel):
    schema_version: Literal["1.0.0"]
    task_id: str = Field(min_length=1)
    research_id: str = Field(min_length=1)
    workflow_run_id: str = Field(min_length=1)
    stage: ResearchStage
    from_agent: AgentId
    to_agent: AgentId
    objective: str = Field(min_length=1)
    task_instructions: str = Field(min_length=1)
    input_artifact_refs: list[str]
    source_refs: list[str]
    relevant_memory_refs: list[str]
    approved_plan_version: int = Field(ge=0)
    constraints: list[str]
    allowed_tools: list[str]
    expected_output_schema: str = Field(min_length=1)
    context_budget: int = Field(gt=0)
    timeout_ms: int = Field(gt=0)
    retry_policy: RetryPolicy
    checkpoint_id: str | None


class ValidationCheck(BaseModel):
    name: str = Field(min_length=1)
    passed: bool
    detail: str


class ExecutionMetadata(BaseModel):
    model_id: str = Field(min_length=1)
    duration_ms: float = Field(ge=0.0)
    attempt: int = Field(ge=1)


class AgentResultEnvelope(BaseModel):
    schema_version: Literal["1.0.0"]
    task_id: str = Field(min_length=1)
    agent_id: AgentId
    status: Literal["success", "partial", "blocked", "failed"]
    concise_summary: str = Field(min_length=1)
    structured_result: dict[str, Any]
    artifact_refs: list[str]
    source_refs: list[str]
    validation_checks: list[ValidationCheck]
    warnings: list[str]
    unresolved_gaps: list[str]
    memory_candidates: list[dict[str, Any]]
    execution_metadata: ExecutionMetadata
    recommended_next_action: Literal[
        "continue", "retry", "reassign", "return", "skip", "ask_human", "complete"
    ]


class FeedbackFinding(BaseModel):
    finding_id: str = Field(min_length=1)
    evidence_ref: str | None
    severity: Literal["info", "minor", "major", "critical"]
    description: str = Field(min_length=3)
    validation_status: Literal["passed", "failed", "needs_revision"]


class FeedbackReviewEnvelope(BaseModel):
    schema_version: Literal["1.0.0"]
    feedback_id: str = Field(min_length=1)
    reviewer_agent_id: Literal["GENESIS"]
    target_agent_id: Literal["ATLAS", "HYPATIA", "ARCHIMEDES", "NEWTON", "GAUSS", "DA_VINCI"]
    task_id: str = Field(min_length=1)
    result_ref: str = Field(min_length=1)
    findings: list[FeedbackFinding] = Field(min_length=1)
    overall_severity: Literal["info", "minor", "major", "critical"]
    validation_status: Literal["passed", "failed", "needs_revision"]
    required_corrections: list[str]
    revision_attempt: int = Field(ge=1)
    max_revisions: int = Field(ge=1, le=5)
    disposition: Literal["accept", "revise", "blocked", "escalate"]
    reviewed_at: str = Field(min_length=1)


class NewtonCodeFile(BaseModel):
    path: str = Field(min_length=1)
    content: str = Field(min_length=1)

    @field_validator("path")
    @classmethod
    def check_relative_safe_path(cls, value: str) -> str:
        if value.startswith("/") or ".." in value:
            raise ValueError("Relative safe path required")
        return value


class NewtonCodeArtifact(BaseModel):
    kind: Literal["python_simulation"]
    files: list[NewtonCodeFile] = Field(min_length=1)
    entrypoint: str = Field(min_length=1)
    dependencies: list[str]
    expected_outputs: list[str] = Field(min_length=1)
    validation_plan: list[str] = Field(min_length=1)


class GaussMetric(BaseModel):
    name: str = Field(min_length=1)
    value: float
    unit: str | None = None
    uncertainty: float | None = Field(default=None, ge=0.0)


class GaussStatisticalCheck(BaseModel):
    check_name: str = Field(min_length=1)
    passed: bool
    p_value: float | None = Field(default=None, ge=0.0, le=1.0)
    detail: str = Field(min_length=1)


class GaussAnalysisOutput(BaseModel):
    schema_id: Literal["gauss.analysis.v1"]
    metrics: list[GaussMetric] = Field(min_length=1)
    statistical_checks: list[GaussStatisticalCheck]
    sensitivity_summary: str = Field(min_length=3)
    quantitatively_valid: bool
