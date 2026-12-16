import React from "react";
import { PublicInfoLayout } from "@/components/landing/PublicHeaderFooter";

export default function TermsOfUsePage() {
  return (
    <PublicInfoLayout
      title="Terms of Use"
      intro="Baseline terms governing account responsibilities, research workspaces, verification disclaimers and platform availability."
      lastUpdated="December 2026"
      sections={[
        { id: "accounts", heading: "Accounts & Permissions" },
        { id: "scientific-verification", heading: "Scientific Verification" },
        { id: "availability", heading: "Availability & Changes" },
      ]}
    >
      <section id="accounts" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          1. Accounts &amp; Project Authority
        </h2>
        <p>
          Researchers are responsible for safeguarding login credentials and assigning appropriate
          project roles (Owner, Admin, Researcher, Viewer) across collaborative threads.
        </p>
      </section>

      <section id="scientific-verification" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          2. Scientific Verification
        </h2>
        <p>
          Genesis provides structured assistance, deterministic computations and traceable artifact
          organization. Researchers remain responsible for independent scientific verification of
          generated hypotheses, simulations and deliverables before real-world application.
        </p>
      </section>

      <section id="availability" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          3. Deployment Governance
        </h2>
        <p>
          Workspace administrators govern project membership, external provider credentials, and
          isolated sandbox execution policies for their deployment environment.
        </p>
      </section>
    </PublicInfoLayout>
  );
}
