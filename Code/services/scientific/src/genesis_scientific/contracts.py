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


class IngestLocator(BaseModel):
    label: str = Field(min_length=1)
    page: int | None = Field(default=None, ge=1)
    sheet: str | None = Field(default=None, min_length=1)
    row: int | None = Field(default=None, ge=1)
    col: str | None = Field(default=None, min_length=1)
    cell_range: str | None = Field(default=None, min_length=1)
    slide: int | None = Field(default=None, ge=1)
    start_sec: float | None = Field(default=None, ge=0.0)
    end_sec: float | None = Field(default=None, ge=0.0)
    url: str | None = Field(default=None, min_length=1)
    line_start: int | None = Field(default=None, ge=1)
    line_end: int | None = Field(default=None, ge=1)
    section: str | None = Field(default=None, min_length=1)


class ExtractedTextBlock(BaseModel):
    block_type: Literal[
        "text",
        "table",
        "heading",
        "slide",
        "code",
        "notebook_cell",
        "ocr",
        "transcript",
        "metadata",
        "schema",
    ]
    content: str = Field(min_length=1)
    locator: IngestLocator
    uncertainty: str | None = None


class ScientificExtractRequest(BaseModel):
    schema_version: Literal["1.0.0"]
    filename: str = Field(min_length=1)
    mime_type: str = Field(min_length=1)
    content_base64: str = Field(min_length=1)
    source_url: str | None = None


class ScientificExtractResponse(BaseModel):
    schema_version: Literal["1.0.0"]
    status: Literal["ready", "partially_processed", "failed", "unsupported", "quarantined"]
    parser_name: str = Field(min_length=1)
    parser_version: str = Field(min_length=1)
    text_blocks: list[ExtractedTextBlock]
    metadata_json: dict[str, Any]
    warnings: list[str]
    error_message: str | None = None


class ScientificTranscribeRequest(BaseModel):
    schema_version: Literal["1.0.0"]
    filename: str = Field(min_length=1)
    mime_type: str = Field(min_length=1)
    audio_base64: str = Field(min_length=1)
    language: str = Field(default="en", min_length=2, max_length=12)
    preferred_engine: Literal["auto", "whisper.cpp", "faster-whisper"] = "auto"


class TranscriptSegment(BaseModel):
    start_sec: float = Field(ge=0.0)
    end_sec: float = Field(ge=0.0)
    text: str
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)


class ScientificTranscribeResponse(BaseModel):
    schema_version: Literal["1.0.0"]
    engine: str = Field(min_length=1)
    model_version: str = Field(min_length=1)
    language: str = Field(min_length=1)
    transcript_text: str
    segments: list[TranscriptSegment]
    duration_sec: float = Field(ge=0.0)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    elapsed_ms: float = Field(ge=0.0)


class ScientificYoutubeRequest(BaseModel):
    schema_version: Literal["1.0.0"]
    url: str = Field(min_length=8)


class ScientificYoutubeResponse(BaseModel):
    schema_version: Literal["1.0.0"]
    video_id: str = Field(min_length=1)
    title: str
    author: str | None = None
    transcript_available: bool
    transcript_status: Literal["ready", "unavailable", "access_restricted"]
    language: str | None = None
    segments: list[TranscriptSegment]
    transcript_text: str
    warnings: list[str]


class ComputeSeriesInput(BaseModel):
    name: str = Field(min_length=1)
    values: list[float] = Field(min_length=2)
    unit: str | None = None


class ComputeBounds(BaseModel):
    min: float | None = None
    max: float | None = None


class ScientificComputeRequest(BaseModel):
    schema_version: Literal["1.0.0"]
    analysis_mode: Literal["descriptive", "linear_regression", "sensitivity_sweep"] = "descriptive"
    series: list[ComputeSeriesInput] = Field(min_length=1)
    x_series_name: str | None = None
    y_series_name: str | None = None
    confidence_level: float = Field(default=0.95, gt=0.5, lt=0.9999)
    bounds: ComputeBounds | None = None


class SeriesComputeMetric(BaseModel):
    name: str = Field(min_length=1)
    unit: str | None = None
    count: int = Field(gt=0)
    min: float
    max: float
    mean: float
    median: float
    std: float
    standard_error: float
    ci_lower: float
    ci_upper: float
    bounds_valid: bool


class RegressionComputeResult(BaseModel):
    x_name: str = Field(min_length=1)
    y_name: str = Field(min_length=1)
    slope: float
    intercept: float
    r_squared: float
    p_value: float
    std_err: float


class ScientificComputeResponse(BaseModel):
    schema_version: Literal["1.0.0"]
    analysis_mode: str = Field(min_length=1)
    metrics: list[SeriesComputeMetric]
    regression: RegressionComputeResult | None = None
    sensitivity_summary: dict[str, Any] | None = None
    validation_checks: list[ValidationCheck]


class QualityArtifactRef(BaseModel):
    artifact_ref: str = Field(min_length=1)
    kind: str = Field(min_length=1)
    sha256: str | None = None


class StageQualityCheckpoint(BaseModel):
    schema_version: Literal["1.0.0"]
    stage_key: ResearchStage
    checkpoint_version: int = Field(gt=0)
    completeness_status: Literal["complete", "partial", "insufficient"]
    evidence_adequacy: Literal["strong", "adequate", "weak", "missing"]
    unresolved_gaps: list[str]
    contradictions: list[str]
    confidence_score: float = Field(ge=0.0, le=1.0)
    recommended_action: Literal[
        "continue", "retry", "reassign", "return", "skip", "ask_human", "complete"
    ]
    human_intervention_required: bool
    question: str | None = None
    required_fields: list[str] = Field(default_factory=list)
    summary: str = Field(min_length=1)
    artifacts_manifest: list[QualityArtifactRef]
