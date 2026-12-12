import {
  CANONICAL_CONNECTION_IDS,
  CONTRACT_SCHEMA_VERSION,
} from "@genesis/contracts";
import {
  GLOBAL_INFERENCE_CONCURRENCY,
  MAX_UPLOAD_FILE_BYTES,
} from "@genesis/shared";

export default function StageOneFoundationPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-12">
      <div className="rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-6">
        <p className="text-xs font-medium tracking-wider text-[var(--genesis-accent)] uppercase">
          Stage 1 — Repository &amp; Project Foundation
        </p>
        <h1 className="mt-2 text-2xl font-semibold">Genesis Research Lab</h1>
        <p className="mt-2 text-sm text-[var(--genesis-muted)]">
          Engineering shell verified. Full researcher UI screens belong to Stage 3.
        </p>
        <dl className="mt-6 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--genesis-border)] p-3">
            <dt className="text-xs text-[var(--genesis-muted)]">Contract Version</dt>
            <dd className="mt-1 font-mono font-medium">
              {CONTRACT_SCHEMA_VERSION}
            </dd>
          </div>
          <div className="rounded-lg border border-[var(--genesis-border)] p-3">
            <dt className="text-xs text-[var(--genesis-muted)]">
              Global Inference Limit
            </dt>
            <dd className="mt-1 font-mono font-medium">
              {GLOBAL_INFERENCE_CONCURRENCY}
            </dd>
          </div>
          <div className="rounded-lg border border-[var(--genesis-border)] p-3">
            <dt className="text-xs text-[var(--genesis-muted)]">
              Registered Edges / Max Upload
            </dt>
            <dd className="mt-1 font-mono font-medium">
              {CANONICAL_CONNECTION_IDS.length} edges /{" "}
              {Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB
            </dd>
          </div>
        </dl>
      </div>
    </main>
  );
}
