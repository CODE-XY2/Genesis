import React from "react";
import { PublicInfoLayout } from "@/components/landing/PublicHeaderFooter";

export default function AcceptableUsePage() {
  return (
    <PublicInfoLayout
      title="Acceptable Use"
      intro="Practical operational rules covering uploads, source licensing, execution sandboxes and account security."
      lastUpdated="December 2026"
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          1. Uploaded Materials &amp; File Limits
        </h2>
        <p>
          Uploads are validated server-side against content headers and capped at 50 MB per file.
          Only upload sources you have rights to inspect inside your research workspace.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          2. Execution &amp; Sandbox Rules
        </h2>
        <p>
          Generated research code must run exclusively inside authorised isolated sandbox containers
          and never attempt to bypass tenant boundaries or host security policies.
        </p>
      </section>
    </PublicInfoLayout>
  );
}
