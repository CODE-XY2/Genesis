import pytest
from pydantic import ValidationError
from genesis_scientific.contracts import (
    AgentHandoffEnvelope,
    AgentResultEnvelope,
    FeedbackReviewEnvelope,
    GaussAnalysisOutput,
    NewtonCodeArtifact,
)


def test_stage4_pydantic_valid_envelopes():
    handoff = AgentHandoffEnvelope(
        schema_version="1.0.0",
        task_id="task-1",
        research_id="proj-1",
        workflow_run_id="run-1",
        stage="code_execution",
        from_agent="GENESIS",
        to_agent="NEWTON",
        objective="Run simulation",
        task_instructions="Emit python module only.",
        input_artifact_refs=["projects/proj-1/input/art-1/v1"],
        source_refs=["src-1"],
        relevant_memory_refs=[],
        approved_plan_version=1,
        constraints=["No host execution"],
        allowed_tools=["save_artifact_reference"],
        expected_output_schema="newton.code_artifact.v1",
        context_budget=6144,
        timeout_ms=150000,
        retry_policy={"max_attempts": 2, "backoff_ms": 1000},
        checkpoint_id=None,
    )
    assert handoff.to_agent == "NEWTON"

    result = AgentResultEnvelope(
        schema_version="1.0.0",
        task_id="task-1",
        agent_id="GAUSS",
        status="success",
        concise_summary="Computed sensitivity.",
        structured_result={"schema_id": "gauss.analysis.v1"},
        artifact_refs=["projects/proj-1/simulation/art-2/v1"],
        source_refs=["src-1"],
        validation_checks=[{"name": "bounds", "passed": True, "detail": "ok"}],
        warnings=[],
        unresolved_gaps=[],
        memory_candidates=[],
        execution_metadata={"model_id": "ollama-local/gemma-4-e-4b", "duration_ms": 120.5, "attempt": 1},
        recommended_next_action="continue",
    )
    assert result.agent_id == "GAUSS"

    fb = FeedbackReviewEnvelope(
        schema_version="1.0.0",
        feedback_id="fb-1",
        reviewer_agent_id="GENESIS",
        target_agent_id="GAUSS",
        task_id="task-1",
        result_ref="result:task-1",
        findings=[
            {
                "finding_id": "f-1",
                "evidence_ref": "art-2",
                "severity": "info",
                "description": "Quantitative checks pass within 5% threshold.",
                "validation_status": "passed",
            }
        ],
        overall_severity="info",
        validation_status="passed",
        required_corrections=[],
        revision_attempt=1,
        max_revisions=3,
        disposition="accept",
        reviewed_at="2026-12-12T09:15:00Z",
    )
    assert fb.disposition == "accept"

    gauss = GaussAnalysisOutput(
        schema_id="gauss.analysis.v1",
        metrics=[{"name": "mean", "value": 10.5, "unit": "C", "uncertainty": 0.2}],
        statistical_checks=[{"check_name": "alpha", "passed": True, "p_value": 0.01, "detail": "sig"}],
        sensitivity_summary="Low variance.",
        quantitatively_valid=True,
    )
    assert gauss.quantitatively_valid is True


def test_stage4_pydantic_rejections():
    with pytest.raises(ValidationError):
        NewtonCodeArtifact(
            kind="python_simulation",
            files=[{"path": "/abs/host/script.py", "content": "print(1)"}],
            entrypoint="script.py",
            dependencies=[],
            expected_outputs=["out.json"],
            validation_plan=["check"],
        )

    with pytest.raises(ValidationError):
        FeedbackReviewEnvelope(
            schema_version="2.0.0",
            feedback_id="fb-bad",
            reviewer_agent_id="ATLAS",
            target_agent_id="GAUSS",
            task_id="task-1",
            result_ref="result:task-1",
            findings=[
                {
                    "finding_id": "f-1",
                    "evidence_ref": None,
                    "severity": "major",
                    "description": "Invalid specialist reviewer",
                    "validation_status": "failed",
                }
            ],
            overall_severity="major",
            validation_status="failed",
            required_corrections=["Use GENESIS"],
            revision_attempt=1,
            max_revisions=3,
            disposition="blocked",
            reviewed_at="2026-12-12T09:15:00Z",
        )
