import React from "react";
import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/landing/PublicHeaderFooter";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[var(--genesis-bg)] text-[var(--genesis-text)]">
      <PublicHeader showSectionLinks={false} startHref="/login" />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-20 text-center">
        <div className="glass-surface w-full rounded-2xl p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--genesis-accent)]/40 bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]">
            <Compass className="h-6 w-6" />
          </div>
          <p className="mt-4 text-xs font-semibold tracking-wider text-[var(--genesis-accent)] uppercase">
            HTTP 404 — Not Found
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-[var(--genesis-text)]">
            This research route does not exist
          </h1>
          <p className="mt-2 text-sm text-[var(--genesis-muted)]">
            The requested page may have moved or belongs to a private research project requiring workspace navigation.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--genesis-cta-bg)] px-5 py-2 text-sm font-semibold text-[var(--genesis-cta-fg)]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Return Home</span>
            </Link>
            <Link
              href="/app"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-5 py-2 text-sm font-medium text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
            >
              Open Workspace
            </Link>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
