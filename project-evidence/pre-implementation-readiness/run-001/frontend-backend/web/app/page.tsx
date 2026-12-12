"use client";

import { useState } from "react";
import type { ProbeRecordOutput, WorkflowState, ApiErrorResponse } from "../../backend/src/shared-types";

export default function CompatibilityProbePage() {
  const [workflowState, setWorkflowState] = useState<WorkflowState | "idle">("idle");
  const [persisted, setPersisted] = useState<ProbeRecordOutput | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function runContractCheck(apiBase: string) {
    setErrorMsg(null);
    const res = await fetch(`${apiBase}/api/probes`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": "u-owner" },
      body: JSON.stringify({ projectId: "proj-alpha", title: "NextJS Probe", state: "running" }),
    });
    if (!res.ok) {
      const err = (await res.json()) as ApiErrorResponse;
      setErrorMsg(`${err.code}: ${err.error}`);
      return;
    }
    const json = (await res.json()) as { data: ProbeRecordOutput };
    setPersisted(json.data);
    setWorkflowState(json.data.state);
  }

  return (
    <main>
      <h1>Genesis P0.5 Next.js Compatibility Probe</h1>
      <p data-testid="workflow-state">State: {workflowState}</p>
      {persisted && <p data-testid="persisted-id">Persisted: {persisted.id}</p>}
      {errorMsg && <p data-testid="error-msg">Error: {errorMsg}</p>}
      <button onClick={() => void runContractCheck("http://127.0.0.1:18872")}>Run Probe</button>
    </main>
  );
}
