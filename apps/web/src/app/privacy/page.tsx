import React from "react";
import { PublicInfoLayout } from "@/components/landing/PublicHeaderFooter";

export default function PrivacyPolicyPage() {
  return (
    <PublicInfoLayout
      title="Privacy Policy"
      intro="Draft operational privacy outline describing local account data, uploaded research files, local model execution and retention controls."
      lastUpdated="December 2026"
      sections={[
        { id: "collection", heading: "Account & Project Data" },
        { id: "storage", heading: "Research File Storage" },
        { id: "local-vs-external", heading: "Local Processing vs External Access" },
        { id: "rights", heading: "Retention & User Rights" },
      ]}
    >
      <section id="collection" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          1. Account &amp; Project Data
        </h2>
        <p>
          Genesis Research Lab stores your researcher account name, email address, hashed session
          metadata and workspace preferences in the application PostgreSQL database.
        </p>
      </section>

      <section id="storage" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          2. Research File Storage
        </h2>
        <p>
          Uploaded PDFs, datasets, notes and generated artifacts remain strictly scoped to their
          owning project unless explicitly shared with authorised project collaborators. Private
          uploads are never promoted automatically to shared public indices.
        </p>
      </section>

      <section id="local-vs-external" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          3. Local Processing vs External Access
        </h2>
        <p>
          By default, model inference and embeddings run locally against your workstation runtime.
          External research connectors (when configured in later deployment stages) only run under
          backend policy controls.
        </p>
      </section>

      <section id="rights" className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--genesis-text)]">
          4. Retention &amp; Deletion
        </h2>
        <p>
          Project owners may archive or delete projects and remove uploaded files directly from
          workspace resources or the Data Storage library. Final legal policy text should be
          reviewed prior to public release.
        </p>
      </section>
    </PublicInfoLayout>
  );
}
