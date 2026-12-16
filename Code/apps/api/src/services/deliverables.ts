import crypto from "node:crypto";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import {
  artifactVersions,
  artifacts,
  reports,
  type GenesisDb,
} from "@genesis/database";
import type { AdaptiveDeliverableKind, MasterResearchPlanJson } from "@genesis/contracts";
import { buildProjectScopedStorageKey } from "@genesis/shared";
import { emitProjectEventTx } from "../events/outbox.js";
import type { Stage2Runtime } from "../runtime.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";

export interface DeliverableValidationOutcome {
  valid: boolean;
  sha256: string;
  sizeBytes: number;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
}

const KIND_MIME_EXTENSIONS: Record<
  AdaptiveDeliverableKind,
  { mime: string; ext: string; category: string }
> = {
  markdown_report: { mime: "text/markdown", ext: ".md", category: "report" },
  executive_brief: { mime: "text/markdown", ext: ".md", category: "report" },
  html_report: { mime: "text/html", ext: ".html", category: "report" },
  docx_report: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: ".docx",
    category: "export",
  },
  csv_dataset: { mime: "text/csv", ext: ".csv", category: "dataset" },
  json_bundle: { mime: "application/json", ext: ".json", category: "export" },
  code_artifact: { mime: "text/x-python", ext: ".py", category: "simulation" },
  validation_report: { mime: "application/json", ext: ".json", category: "report" },
};

export function validateDeliverableContent(options: {
  kind: AdaptiveDeliverableKind;
  filename: string;
  mimeType: string;
  contentBuffer: Buffer;
  citedRefs?: string[];
  acknowledgedLimitations?: string[];
}): DeliverableValidationOutcome {
  const expected = KIND_MIME_EXTENSIONS[options.kind];
  const ext = path.extname(options.filename).toLowerCase();
  const sha256 = crypto.createHash("sha256").update(options.contentBuffer).digest("hex");
  const text = options.contentBuffer.toString("utf8");

  const checks: Array<{ name: string; passed: boolean; detail: string }> = [
    {
      name: "non_empty_payload",
      passed: options.contentBuffer.length > 16,
      detail: `size_bytes=${options.contentBuffer.length}`,
    },
    {
      name: "mime_and_extension_match",
      passed: options.mimeType === expected.mime && ext === expected.ext,
      detail: `mime=${options.mimeType} ext=${ext} expected=${expected.mime}/${expected.ext}`,
    },
  ];

  if (options.kind === "json_bundle" || options.kind === "validation_report") {
    let validJson = false;
    try {
      JSON.parse(text);
      validJson = true;
    } catch {
      validJson = false;
    }
    checks.push({
      name: "json_well_formed",
      passed: validJson,
      detail: validJson ? "Valid JSON document" : "Malformed JSON",
    });
  }

  if (
    options.kind === "markdown_report" ||
    options.kind === "executive_brief" ||
    options.kind === "html_report"
  ) {
    const hasHeading = text.includes("#") || text.includes("<h1") || text.includes("<h2");
    const hasLimitations =
      text.toLowerCase().includes("limitation") ||
      (options.acknowledgedLimitations?.length ?? 0) > 0;
    const hasCitations =
      (options.citedRefs?.length ?? 0) > 0 ||
      text.toLowerCase().includes("provenance") ||
      text.toLowerCase().includes("citation") ||
      text.toLowerCase().includes("references");
    checks.push(
      {
        name: "structured_headings",
        passed: hasHeading,
        detail: hasHeading ? "Headings present" : "Missing report headings",
      },
      {
        name: "limitations_present",
        passed: hasLimitations,
        detail: hasLimitations ? "Limitations documented" : "Missing limitations section",
      },
      {
        name: "citations_or_provenance_present",
        passed: hasCitations,
        detail: hasCitations ? "Provenance/citations present" : "No citations or provenance listed",
      },
    );
  }

  return {
    valid: checks.every((c) => c.passed),
    sha256,
    sizeBytes: options.contentBuffer.length,
    checks,
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function saveGeneratedDeliverableArtifact(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    runId: string;
    kind: AdaptiveDeliverableKind;
    filename: string;
    content: string | Buffer;
    citedRefs?: string[];
    acknowledgedLimitations?: string[];
    reportType?: "executive_brief" | "full_report";
    executiveSummary?: string;
    generatedBy?: string;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  const spec = KIND_MIME_EXTENSIONS[options.kind];
  const contentBuffer = Buffer.isBuffer(options.content)
    ? options.content
    : Buffer.from(options.content, "utf8");

  const validation = validateDeliverableContent({
    kind: options.kind,
    filename: options.filename,
    mimeType: spec.mime,
    contentBuffer,
    citedRefs: options.citedRefs,
    acknowledgedLimitations: options.acknowledgedLimitations,
  });

  if (!validation.valid) {
    throw new Error(
      `Deliverable validation failed (${options.filename}): ${JSON.stringify(validation.checks)}`,
    );
  }

  const artifactId = crypto.randomUUID();
  const targetKey = buildProjectScopedStorageKey(
    options.projectId,
    spec.category,
    artifactId,
    1,
  );
  const stored = await runtime.storage.putObject(targetKey, contentBuffer);

  return withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "edit_research_prompt",
      requestId: options.requestId,
    },
    async (tx) => {
      const [artifact] = await tx
        .insert(artifacts)
        .values({
          id: artifactId,
          researchId: options.projectId,
          createdBy: options.userId,
          category: spec.category,
          originalFilename: options.filename,
          mimeType: spec.mime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          currentVersion: 1,
          processingStatus: "ready",
          parserVersion: "stage6-deliverable-v1",
          provenanceJson: {
            run_id: options.runId,
            deliverable_kind: options.kind,
            validation_checks: validation.checks,
            cited_refs: options.citedRefs ?? [],
            limitations: options.acknowledgedLimitations ?? [],
          },
        })
        .returning();

      const [version] = await tx
        .insert(artifactVersions)
        .values({
          artifactId: artifact!.id,
          researchId: options.projectId,
          versionNo: 1,
          storageKey: stored.storageKey,
          originalFilename: options.filename,
          mimeType: spec.mime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          createdBy: options.userId,
        })
        .returning();

      let reportRow = null;
      if (options.reportType) {
        const existingReports = await tx
          .select()
          .from(reports)
          .where(
            and(
              eq(reports.researchId, options.projectId),
              eq(reports.reportType, options.reportType),
            ),
          )
          .orderBy(desc(reports.version))
          .limit(1);
        const nextVer = (existingReports[0]?.version ?? 0) + 1;
        const [rep] = await tx
          .insert(reports)
          .values({
            researchId: options.projectId,
            artifactId: artifact!.id,
            reportType: options.reportType,
            version: nextVer,
            executiveSummary: (
              options.executiveSummary ??
              `${options.reportType} generated for run ${options.runId}`
            ).slice(0, 4000),
            status: "draft",
            generatedBy: options.generatedBy ?? "DA_VINCI",
          })
          .returning();
        reportRow = rep!;
      }

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: options.runId,
        eventType: "artifact.created",
        idempotencyKey: `deliverable.artifact:${artifact!.id}`,
        payload: {
          artifact_id: artifact!.id,
          filename: artifact!.originalFilename,
          category: artifact!.category,
          mime_type: artifact!.mimeType,
          sha256: artifact!.sha256,
        },
      });

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: options.runId,
        eventType: "deliverable.generated",
        idempotencyKey: `deliverable.generated:${artifact!.id}`,
        payload: {
          artifact_id: artifact!.id,
          kind: options.kind,
          report_id: reportRow?.id ?? null,
          valid: validation.valid,
          sha256: artifact!.sha256,
        },
      });

      return { artifact: artifact!, version: version!, report: reportRow, validation };
    },
  );
}

export async function generateAdaptiveDeliverablesForRun(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    projectTitle: string;
    runId: string;
    planVersion: number;
    plan: MasterResearchPlanJson;
    stageResults: Array<{
      stage: string;
      agentId: string;
      status: string;
      summary: string;
      sourceRefs: string[];
      artifactRefs: string[];
      warnings: string[];
      unresolvedGaps: string[];
    }>;
    daVinciNarrative?: {
      title?: string;
      sections?: Array<{ heading: string; body_markdown: string; cited_refs: string[] }>;
      acknowledged_limitations?: string[];
    };
    computeMetrics?: Array<{
      name: string;
      count: number;
      mean: number;
      std: number;
      ci_lower: number;
      ci_upper: number;
      bounds_valid: boolean;
    }>;
    newtonCode?: { language: string; entrypoint: string; code: string } | null;
    requestId?: string;
  },
) {
  const allRefs = Array.from(
    new Set(options.stageResults.flatMap((s) => [...s.sourceRefs, ...s.artifactRefs])),
  );
  if (allRefs.length === 0) {
    allRefs.push(`plan://v${options.planVersion}`);
  }

  const allLimitations = Array.from(
    new Set([
      ...(options.daVinciNarrative?.acknowledged_limitations ?? []),
      ...options.stageResults.flatMap((s) => [...s.warnings, ...s.unresolvedGaps]),
    ]),
  );
  if (allLimitations.length === 0) {
    allLimitations.push(
      "Results remain bounded to supplied project materials, verified retrieved sources, and available compute backends.",
    );
  }

  // 1. Executive Brief (<2 min concise summary for busy researchers)
  const briefMd = [
    `# Executive Research Brief — ${options.projectTitle}`,
    ``,
    `- **Run ID:** \`${options.runId}\``,
    `- **Approved Plan Version:** v${options.planVersion}`,
    `- **Objective:** ${options.plan.objective}`,
    ``,
    `## Key Findings`,
    ...options.stageResults.map(
      (s) => `- **${s.agentId} (${s.stage} · ${s.status}):** ${s.summary}`,
    ),
    ``,
    `## Evidence & Provenance References`,
    ...allRefs.map((r) => `- \`${r}\``),
    ``,
    `## Acknowledged Limitations & Uncertainty`,
    ...allLimitations.map((l) => `- ${l}`),
    ``,
  ].join("\n");

  const execBrief = await saveGeneratedDeliverableArtifact(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    runId: options.runId,
    kind: "executive_brief",
    filename: `Executive_Brief_v${options.planVersion}.md`,
    content: briefMd,
    citedRefs: allRefs,
    acknowledgedLimitations: allLimitations,
    reportType: "executive_brief",
    executiveSummary: briefMd.slice(0, 1200),
    generatedBy: "DA_VINCI",
    requestId: options.requestId,
  });

  // 2. Full Technical Research Report (Markdown + HTML preview)
  const dynamicSections =
    options.daVinciNarrative?.sections && options.daVinciNarrative.sections.length > 0
      ? options.daVinciNarrative.sections
          .map(
            (sec) =>
              `## ${sec.heading}\n\n${sec.body_markdown}\n\n*Citations:* ${sec.cited_refs.map((c) => `\`${c}\``).join(", ")}`,
          )
          .join("\n\n")
      : options.stageResults
          .map(
            (s) =>
              `## Stage: ${s.stage} (${s.agentId})\n\nStatus: **${s.status}**\n\n${s.summary}`,
          )
          .join("\n\n");

  const fullMd = [
    `# ${options.daVinciNarrative?.title ?? options.projectTitle} — Full Research Deliverable`,
    ``,
    `**Approved Plan Version:** v${options.planVersion} | **Run ID:** \`${options.runId}\``,
    ``,
    `## Research Objective & Constraints`,
    `${options.plan.objective}`,
    ``,
    options.plan.constraints.length > 0
      ? `Constraints:\n${options.plan.constraints.map((c) => `- ${c}`).join("\n")}`
      : `Constraints: None specified beyond workspace scope.`,
    ``,
    dynamicSections,
    ``,
    `## Provenance & Source Citations`,
    ...allRefs.map((r) => `- \`${r}\``),
    ``,
    `## Limitations, Blockers & Uncertainty`,
    ...allLimitations.map((l) => `- ${l}`),
    ``,
  ].join("\n");

  const fullReport = await saveGeneratedDeliverableArtifact(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    runId: options.runId,
    kind: "markdown_report",
    filename: `Research_Report_v${options.planVersion}.md`,
    content: fullMd,
    citedRefs: allRefs,
    acknowledgedLimitations: allLimitations,
    reportType: "full_report",
    executiveSummary: `${options.projectTitle}: ${options.stageResults.length} stages processed under plan v${options.planVersion}.`,
    generatedBy: "DA_VINCI",
    requestId: options.requestId,
  });

  const htmlDoc = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(options.projectTitle)} — Report v${options.planVersion}</title>`,
    `<style>body{font-family:Inter,system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1.5rem;line-height:1.6;color:#111827}h1,h2{color:#0f172a}code{background:#f1f5f9;padding:2px 6px;border-radius:4px}</style></head><body>`,
    `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(fullMd)}</pre>`,
    `<hr><p>Citations: ${escapeHtml(allRefs.join(", "))}</p>`,
    `<p>Limitations: ${escapeHtml(allLimitations.join(" | "))}</p>`,
    `</body></html>`,
  ].join("");

  const htmlArtifact = await saveGeneratedDeliverableArtifact(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    runId: options.runId,
    kind: "html_report",
    filename: `Research_Report_v${options.planVersion}.html`,
    content: htmlDoc,
    citedRefs: allRefs,
    acknowledgedLimitations: allLimitations,
    generatedBy: "DA_VINCI",
    requestId: options.requestId,
  });

  const deliverables = [execBrief, fullReport, htmlArtifact];

  // 3. Optional quantitative CSV metrics table when GAUSS/compute produced metrics
  if (options.computeMetrics && options.computeMetrics.length > 0) {
    const csvLines = [
      "metric_name,count,mean,std,ci_lower,ci_upper,bounds_valid",
      ...options.computeMetrics.map(
        (m) =>
          `${JSON.stringify(m.name)},${m.count},${m.mean},${m.std},${m.ci_lower},${m.ci_upper},${m.bounds_valid}`,
      ),
    ].join("\n");
    const csvRes = await saveGeneratedDeliverableArtifact(runtime, {
      userId: options.userId,
      projectId: options.projectId,
      runId: options.runId,
      kind: "csv_dataset",
      filename: `Quantitative_Metrics_v${options.planVersion}.csv`,
      content: csvLines,
      citedRefs: allRefs,
      acknowledgedLimitations: allLimitations,
      generatedBy: "GAUSS",
      requestId: options.requestId,
    });
    deliverables.push(csvRes);
  }

  // 4. Optional Python simulation code artifact when NEWTON generated structured code
  if (options.newtonCode?.code) {
    const codeRes = await saveGeneratedDeliverableArtifact(runtime, {
      userId: options.userId,
      projectId: options.projectId,
      runId: options.runId,
      kind: "code_artifact",
      filename: options.newtonCode.entrypoint.endsWith(".py")
        ? options.newtonCode.entrypoint
        : `simulation_v${options.planVersion}.py`,
      content: options.newtonCode.code,
      citedRefs: allRefs,
      acknowledgedLimitations: allLimitations,
      generatedBy: "NEWTON",
      requestId: options.requestId,
    });
    deliverables.push(codeRes);
  }

  // 5. Validation & provenance JSON bundle
  const bundleRes = await saveGeneratedDeliverableArtifact(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    runId: options.runId,
    kind: "validation_report",
    filename: `Validation_Bundle_v${options.planVersion}.json`,
    content: JSON.stringify(
      {
        run_id: options.runId,
        plan_version: options.planVersion,
        objective: options.plan.objective,
        stages: options.stageResults,
        citations: allRefs,
        limitations: allLimitations,
      },
      null,
      2,
    ),
    citedRefs: allRefs,
    acknowledgedLimitations: allLimitations,
    generatedBy: "GENESIS",
    requestId: options.requestId,
  });
  deliverables.push(bundleRes);

  return deliverables;
}
