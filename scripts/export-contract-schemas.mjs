#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  AgentHandoffEnvelopeSchema,
  AgentResultEnvelopeSchema,
  ArchimedesDesignOutputSchema,
  AtlasDiscoveryOutputSchema,
  CONTRACT_SCHEMA_VERSION,
  DaVinciDeliverableOutputSchema,
  FeedbackReviewEnvelopeSchema,
  GaussAnalysisOutputSchema,
  GenesisOrchestrationOutputSchema,
  HybridRetrievalMatchSchema,
  HypatiaEvaluationOutputSchema,
  MasterResearchPlanJsonSchema,
  NewtonCodeArtifactSchema,
  NormalizedExternalSourceSchema,
  PromoteUniversalKnowledgeRequestSchema,
  ScientificAnalyzeRequestSchema,
  ScientificAnalyzeResponseSchema,
  ScientificComputeRequestSchema,
  ScientificComputeResponseSchema,
  ScientificExtractRequestSchema,
  ScientificExtractResponseSchema,
  ScientificTranscribeRequestSchema,
  ScientificTranscribeResponseSchema,
  StageQualityCheckpointSchema,
  WorkflowSseEventSchema,
} from "../packages/contracts/dist/index.js";

const rootDir = path.resolve(import.meta.dirname, "..");
const outDir = path.join(rootDir, "packages/contracts/dist/schemas");
fs.mkdirSync(outDir, { recursive: true });

const schemas = {
  AgentHandoffEnvelope: AgentHandoffEnvelopeSchema,
  AgentResultEnvelope: AgentResultEnvelopeSchema,
  FeedbackReviewEnvelope: FeedbackReviewEnvelopeSchema,
  GenesisOrchestrationOutput: GenesisOrchestrationOutputSchema,
  AtlasDiscoveryOutput: AtlasDiscoveryOutputSchema,
  HypatiaEvaluationOutput: HypatiaEvaluationOutputSchema,
  ArchimedesDesignOutput: ArchimedesDesignOutputSchema,
  NewtonCodeArtifact: NewtonCodeArtifactSchema,
  GaussAnalysisOutput: GaussAnalysisOutputSchema,
  DaVinciDeliverableOutput: DaVinciDeliverableOutputSchema,
  MasterResearchPlanJson: MasterResearchPlanJsonSchema,
  StageQualityCheckpoint: StageQualityCheckpointSchema,
  ScientificAnalyzeRequest: ScientificAnalyzeRequestSchema,
  ScientificAnalyzeResponse: ScientificAnalyzeResponseSchema,
  ScientificComputeRequest: ScientificComputeRequestSchema,
  ScientificComputeResponse: ScientificComputeResponseSchema,
  ScientificExtractRequest: ScientificExtractRequestSchema,
  ScientificExtractResponse: ScientificExtractResponseSchema,
  ScientificTranscribeRequest: ScientificTranscribeRequestSchema,
  ScientificTranscribeResponse: ScientificTranscribeResponseSchema,
  HybridRetrievalMatch: HybridRetrievalMatchSchema,
  NormalizedExternalSource: NormalizedExternalSourceSchema,
  PromoteUniversalKnowledgeRequest: PromoteUniversalKnowledgeRequestSchema,
  WorkflowSseEvent: WorkflowSseEventSchema,
};

const exported = [];
for (const [name, schema] of Object.entries(schemas)) {
  const jsonSchema = z.toJSONSchema(schema);
  const filePath = path.join(outDir, `${name}.schema.json`);
  fs.writeFileSync(filePath, `${JSON.stringify(jsonSchema, null, 2)}\n`, "utf8");
  exported.push(name);
}

console.log(
  JSON.stringify(
    {
      contractSchemaVersion: CONTRACT_SCHEMA_VERSION,
      outputDirectory: "packages/contracts/dist/schemas",
      exportedSchemas: exported,
    },
    null,
    2,
  ),
);
