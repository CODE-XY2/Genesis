"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import { PublicInfoLayout } from "@/components/landing/PublicHeaderFooter";

export default function ContactPage() {
  const [category, setCategory] = useState("technical_support");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    if (honeypot.trim().length > 0) {
      return;
    }
    const cleanEmail = email.trim();
    const cleanMessage = message.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Enter a valid institutional or researcher email address.");
      return;
    }
    if (cleanMessage.length < 10) {
      setErrorMsg("Please include at least 10 characters describing your inquiry.");
      return;
    }
    setSubmitting(true);
    setSubmitted(true);
    setSubmitting(false);
  };

  return (
    <PublicInfoLayout
      title="Contact & Support"
      intro="Workspace support routing, access administration guidance and technical issue reporting for Genesis Research Lab."
      lastUpdated="December 2026"
    >
      <div className="surface-panel rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--genesis-text)]">
            <Mail className="h-4 w-4 text-[var(--genesis-accent)]" />
            <a
              href="mailto:support@genesis-research.local"
              className="underline decoration-[var(--genesis-border)] underline-offset-4 hover:text-[var(--genesis-accent)]"
            >
              support@genesis-research.local
            </a>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--genesis-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
            <span>Local-first workspace deployment</span>
          </span>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div className="hidden" aria-hidden="true">
            <label htmlFor="contact-website">Leave blank</label>
            <input
              id="contact-website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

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

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-[var(--genesis-error)]/40 bg-[var(--genesis-error)]/10 p-3 text-xs text-[var(--genesis-error)]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[var(--genesis-accent)] px-5 py-2 text-sm font-semibold text-[#080B0A] disabled:opacity-60"
          >
            {submitting ? "Preparing Inquiry..." : "Prepare Support Inquiry"}
          </button>
        </form>

        {submitted && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--genesis-accent)]/40 bg-[var(--genesis-accent-soft)] p-3.5 text-xs text-[var(--genesis-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--genesis-accent)]" />
            <span>
              Support summary prepared for <strong className="font-medium">{category.replace(/_/g, " ")}</strong>. Send or attach local diagnostic logs from{" "}
              <a href="mailto:support@genesis-research.local" className="underline">
                support@genesis-research.local
              </a>{" "}
              for workspace administrator review.
            </span>
          </div>
        )}
      </div>
    </PublicInfoLayout>
  );
}
