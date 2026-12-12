"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Mail } from "lucide-react";
import { PublicInfoLayout } from "@/components/landing/PublicHeaderFooter";

export default function ContactPage() {
  const [category, setCategory] = useState("technical_support");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !message.trim()) return;
    setSubmitted(true);
  };

  return (
    <PublicInfoLayout
      title="Contact & Support"
      intro="Support routing and placeholder contact details for Genesis Research Lab."
      lastUpdated="December 2026"
    >
      <div className="flex items-start gap-3 rounded-xl border border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] p-4 text-xs text-[var(--genesis-warning)]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">Temporary Demo Contact Placeholder</p>
          <p className="mt-1">
            <code>testmail@gmail.com</code> is a temporary placeholder address shown during
            development. It is not a live monitored support mailbox. Replace with a verified team
            support address before public release.
          </p>
        </div>
      </div>

      <div className="surface-panel rounded-2xl p-6">
        <div className="flex items-center gap-2 text-sm font-medium text-[var(--genesis-text)]">
          <Mail className="h-4 w-4 text-[var(--genesis-accent)]" />
          <span>Direct Placeholder Email: testmail@gmail.com</span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="contact-category"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
            >
              Issue category
            </label>
            <select
              id="contact-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-sm text-[var(--genesis-text)]"
            >
              <option value="technical_support">Workspace &amp; Technical Support</option>
              <option value="access_permissions">Access &amp; Permissions</option>
              <option value="policy_inquiry">Privacy &amp; Policy Inquiry</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="contact-email"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
            >
              Your email
            </label>
            <input
              id="contact-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="researcher@institution.org"
              className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-sm text-[var(--genesis-text)]"
            />
          </div>

          <div>
            <label
              htmlFor="contact-message"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
            >
              Message
            </label>
            <textarea
              id="contact-message"
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe your research workspace question or technical issue..."
              className="w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-sm text-[var(--genesis-text)]"
            />
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[var(--genesis-accent)] px-5 py-2 text-sm font-semibold text-[#080B0A]"
          >
            Preview Support Inquiry
          </button>
        </form>

        {submitted && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--genesis-info)]/40 bg-[var(--genesis-info-soft)] p-3.5 text-xs text-[var(--genesis-info)]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Support inquiry preview prepared locally ({category}). Mail delivery is disabled in
              local development; placeholder contact remains testmail@gmail.com.
            </span>
          </div>
        )}
      </div>
    </PublicInfoLayout>
  );
}
