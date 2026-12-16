export type WorkflowState = "running" | "paused" | "failed" | "completed";

export interface ProbeRecordInput {
  projectId: string;
  title: string;
  state: WorkflowState;
}

export interface ProbeRecordOutput {
  id: number;
  projectId: string;
  title: string;
  state: WorkflowState;
  createdAt: string;
}

export interface ApiErrorResponse {
  error: string;
  code: string;
}
