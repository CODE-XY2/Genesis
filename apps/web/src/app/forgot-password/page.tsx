"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Mail } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [checked, setChecked] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setChecked(true);
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center bg-[var(--genesis-bg)] px-4 py-12">
      <div className="fixed top-4 right-4 left-4 z-20 mx-auto flex max-w-6xl items-center justify-between">
        <Link
          href="/"
          className="flex min-h-[40px] items-center gap-2 text-sm font-semibold text-[var(--genesis-text)]"
        >
          <BrandMark className="h-5 w-5" />
          <span>Genesis Research Lab</span>
        </Link>
        <ThemeToggle compact />
      </div>

      <main className="glass-surface w-[min(calc(100vw-32px),440px)] rounded-2xl p-6 sm:p-7">
        <h1 className="text-lg font-semibold text-[var(--genesis-text)]">Password Recovery</h1>
        <p className="mt-1.5 text-xs text-[var(--genesis-muted)]">
          Local development mode runs without outbound SMTP email delivery configured.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="recovery-email"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-muted)]"
            >
              Researcher email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--genesis-muted)]" />
              <input
                id="recovery-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@institution.org"
                className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/85 pr-3 pl-9 text-sm text-[var(--genesis-text)]"
              />
            </div>
          </div>

          <button
            type="submit"
            className="flex h-11 w-full items-center justify-center rounded-lg bg-[var(--genesis-cta-bg)] px-4 text-sm font-semibold text-[var(--genesis-cta-fg)]"
          >
            Check Recovery Availability
          </button>
        </form>

        {checked && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] p-3.5 text-xs text-[var(--genesis-warning)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Email recovery mailer is deferred / unavailable</p>
              <p className="mt-1 opacity-90">
                No fake reset email was sent for {email || "this account"}. In this local
                deployment, ask an instance administrator to reset credentials directly or sign
                in with your existing password.
              </p>
            </div>
          </div>
        )}

        <div className="mt-5 border-t border-[var(--genesis-border)] pt-4">
          <Link
            href="/login"
            className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-medium text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Log In</span>
          </Link>
        </div>
      </main>
    </div>
  );
}
