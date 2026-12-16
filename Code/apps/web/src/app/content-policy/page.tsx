import React from "react";
import { PublicInfoLayout } from "@/components/landing/PublicHeaderFooter";

export default function ContentPolicyPage() {
  return (
    <PublicInfoLayout
      title="Content Policy"
      intro="Rules governing safe scientific inquiry, prohibited hazardous workflows and platform integrity."
      lastUpdated="December 2026"
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          1. Permitted Scientific Research
        </h2>
        <p>
          Genesis supports lawful academic, industrial and computational research across diverse
          disciplines using verified source documents and reproducible methods.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          2. Prohibited Material &amp; Conduct
        </h2>
        <p>
          Users may not submit malicious executables disguised as research documents, attempt
          unauthorized cross-project access or use the platform for unlawful harmful activities.
        </p>
      </section>
    </PublicInfoLayout>
  );
}
