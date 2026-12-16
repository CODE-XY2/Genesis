import type {
  AgentId,
  ApiErrorCode,
  ArtifactCategory,
  PermissionKey,
  ProjectEventType,
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
  ResearchStage,
  WorkflowRunStatus,
} from "@genesis/contracts";

export const MAX_UPLOAD_BYTES = 52_428_800; // 50 MiB limit enforced by backend & shared invariant

export type ThemePreference = "dark" | "light" | "system";
export type WorkspaceDensity = "compact" | "comfortable";

export interface AuthUserInfo {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
}

export interface UserProfileRecord {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  accountStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedWorkspaceLayout {
  leftWidthPct?: number;
  rightWidthPct?: number;
  defaultSidebarOpen?: boolean;
  defaultLandingRoute?: "/app" | "/app/research" | "/app/storage";
}

export interface UserPreferencesRecord {
  userId: string;
  theme: ThemePreference;
  reduceMotion: boolean;
  workspaceDensity: WorkspaceDensity;
  savedLayoutJson: SavedWorkspaceLayout;
  notificationSettingsJson: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface MeResponse {
  user: AuthUserInfo;
  profile: UserProfileRecord;
  preferences: UserPreferencesRecord;
}

export interface ProjectRecord {
  id: string;
  title: string;
  description: string | null;
  researchDomain: string | null;
  objective: string;
  constraintsJson: Record<string, unknown>;
  desiredOutcomesJson: string[];
  ownerUserId: string;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  version: number;
  memberRole?: ProjectRole;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
}

export interface DiscoverableProjectRecord {
  id: string;
  title: string;
  description: string | null;
  researchDomain: string | null;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  createdAt: string;
}

export interface ProjectDetailResponse {
  project: ProjectRecord;
  access: {
    role: ProjectRole;
    permissions: PermissionKey[];
  };
}

export interface ProjectMemberRecord {
  membershipId: string;
  userId: string;
  role: ProjectRole;
  status: string;
  joinedAt: string;
  userName: string;
  userEmail: string;
}

export interface ProjectAccessRequestRecord {
  id: string;
  projectId: string;
  requesterUserId: string;
  message: string | null;
  status: string;
  assignedRole: ProjectRole | null;
  createdAt: string;
  decidedAt: string | null;
  requesterName: string;
  requesterEmail: string;
}

export interface ProjectInvitationRecord {
  id: string;
  projectId: string;
  invitedEmail: string;
  invitedRole: ProjectRole;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface ArtifactRecord {
  id: string;
  researchId: string;
  createdBy: string;
  category: ArtifactCategory;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  currentVersion: number;
  processingStatus: string;
  provenanceJson: Record<string, unknown>;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  projectTitle?: string;
}

export interface ArtifactVersionRecord {
  id: string;
  artifactId: string;
  researchId: string;
  versionNo: number;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdBy: string;
  createdAt: string;
}

export interface ResourceInputRecord {
  id: string;
  researchId: string;
  artifactId: string | null;
  inputType: "file" | "url" | "youtube" | "note" | string;
  sourceRef: string | null;
  displayName: string;
  processingStatus: string;
  metadataJson: Record<string, unknown>;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchPlanRecord {
  id: string;
  researchId: string;
  versionNo?: number;
  version?: number;
  objectiveSnapshot: string;
  planJson: Record<string, unknown>;
  status: string;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface WorkflowRunRecord {
  id: string;
  researchId: string;
  initiatedBy: string;
  idempotencyKey: string | null;
  status: WorkflowRunStatus;
  currentStage: ResearchStage;
  objectiveSnapshot: string;
  approvedPlanId: string | null;
  approvedPlanVersion: number | null;
  latestCheckpointId: string | null;
  errorSummary: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepRecord {
  id: string;
  runId: string;
  researchId: string;
  sequenceNo: number;
  stageKey: ResearchStage;
  agentId: AgentId | string;
  status: string;
  inputContractVersion: string;
  outputContractVersion: string;
  attemptNo: number;
  resultSummary?: string | null;
  outputJson?: Record<string, unknown> | null;
  routingDecision?: string | null;
  skipReason?: string | null;
  retryCount?: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface StageQualityCheckpointRecord {
  id: string;
  runId: string;
  researchId: string;
  stepId: string | null;
  stageKey: string;
  checkpointVersion: number;
  completenessStatus: string;
  evidenceAdequacy: string;
  unresolvedGapsJson: string[];
  contradictionsJson: string[];
  confidenceScore: number;
  recommendedAction: string;
  humanInterventionRequired: boolean;
  summary: string;
  createdBy: string;
  createdAt: string;
}

export interface NativeToolApprovalRecord {
  id: string;
  runId: string | null;
  researchId: string;
  stepId: string | null;
  trueforgeSessionId: string;
  trueforgeTurnId: string;
  toolName: string;
  toolCallId: string;
  actionSummary: string;
  argumentsJson: Record<string, unknown>;
  requiredPermission: string;
  status: string;
  decision: string | null;
  reason: string | null;
  approvedPlanVersion: number | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface MemoryItemRecord {
  id: string;
  researchId: string | null;
  category: string;
  summary: string;
  content: string;
  sourceRefs: string[];
  confidence: number | null;
  confidenceLevel: string | null;
  originAgent: string | null;
  verificationStatus: string;
  status: string;
  version: number;
  supersedesId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectResearchStateResponse {
  latest_plan: ResearchPlanRecord | null;
  plans: ResearchPlanRecord[];
  active_run: WorkflowRunRecord | null;
  runs: WorkflowRunRecord[];
  steps: WorkflowStepRecord[];
  active_executing_agent: string | null;
  quality_checkpoints: StageQualityCheckpointRecord[];
  checkpoints: Array<Record<string, unknown>>;
  pending_interactions: HumanInteractionRecord[];
  recent_interactions: HumanInteractionRecord[];
  native_tool_approvals: NativeToolApprovalRecord[];
  reports: Array<Record<string, unknown>>;
  simulation_runs: Array<Record<string, unknown>>;
  hypotheses: Array<Record<string, unknown>>;
  research_gaps: Array<Record<string, unknown>>;
  calculations: Array<Record<string, unknown>>;
  daytona_status?: { configured: boolean; status: string };
}

export interface HumanInteractionRecord {
  id: string;
  runId: string;
  researchId: string;
  interactionType: string;
  requiredPermission: PermissionKey | string;
  requestPayload: Record<string, unknown>;
  status: string;
  decisionPayload: Record<string, unknown> | null;
  requestedAt: string;
  respondedBy: string | null;
  respondedAt: string | null;
}

export interface ProjectEventItem {
  id: string;
  projectId: string;
  runId: string | null;
  seqNo: number;
  eventVersion: number;
  eventType: ProjectEventType;
  idempotencyKey?: string;
  payloadJson: Record<string, unknown>;
  createdAt: string;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  request_id: string;
  meta: { version: "v1" };
}

export interface ApiErrorShape {
  error: {
    code: ApiErrorCode | string;
    message: string;
    details?: unknown;
  };
  request_id?: string;
}

export const STAGE_METADATA_MAP: Record<
  ResearchStage,
  {
    label: string;
    agentRole: string;
    modelDisplay: string;
    expectedOutput: string;
    description: string;
  }
> = {
  intake_planning: {
    label: "Intake & Planning",
    agentRole: "GENESIS (Research Coordinator)",
    modelDisplay: "Qwen 3.5 4B",
    expectedOutput: "Structured Master Research Plan awaiting human approval",
    description: "Analyses researcher objectives, attached files, constraints and deliverables.",
  },
  data_collection: {
    label: "Literature & Source Collection",
    agentRole: "ATLAS (Literature Specialist)",
    modelDisplay: "Qwen 3.5 4B",
    expectedOutput: "Verified citations, bibliographic provenance & source extracts",
    description: "Discovers and verifies scientific literature, datasets and web sources.",
  },
  gap_hypothesis_analysis: {
    label: "Hypothesis & Gap Evaluation",
    agentRole: "HYPATIA (Evidence Evaluator)",
    modelDisplay: "Qwen 3.5 4B",
    expectedOutput: "Evidence assessment, contradiction matrix & gap report",
    description: "Evaluates claims against verified sources and identifies missing evidence.",
  },
  methodology_simulation_design: {
    label: "Methodology & Experiment Design",
    agentRole: "ARCHIMEDES (Methodologist)",
    modelDisplay: "Qwen 3.5 4B",
    expectedOutput: "Formal experiment protocol, governing equations & parameter bounds",
    description: "Defines testable experimental and simulation specifications.",
  },
  code_execution: {
    label: "Simulation & Code Execution",
    agentRole: "NEWTON (Simulation Engineer)",
    modelDisplay: "Qwen 2.5 Coder 7B",
    expectedOutput: "Validated Python artifacts, sandbox execution logs & output data",
    description: "Authors structured simulation code for isolated sandbox verification.",
  },
  data_processing_analysis: {
    label: "Quantitative & Statistical Analysis",
    agentRole: "GAUSS (Quantitative Analyst)",
    modelDisplay: "Gemma 4 E4B",
    expectedOutput: "Statistical tests, sensitivity bounds & verified numerical figures",
    description: "Runs deterministic numerical analysis and statistical validation.",
  },
  reporting: {
    label: "Synthesis & Report Generation",
    agentRole: "DA VINCI (Scientific Writer)",
    modelDisplay: "Qwen 3.5 4B",
    expectedOutput: "Traceable scientific deliverables with cited evidence",
    description: "Synthesises verified findings into structured research deliverables.",
  },
  completed: {
    label: "Completed Research Package",
    agentRole: "GENESIS (Final Quality Review)",
    modelDisplay: "Qwen 3.5 4B",
    expectedOutput: "Signed-off research package, datasets & citations",
    description: "All planned research stages have completed human review.",
  },
};
