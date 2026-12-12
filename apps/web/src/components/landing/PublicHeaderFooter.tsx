import React from "react";
import Link from "next/link";
import { BrandMark } from "@/components/ui/BrandMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export function PublicHeader({
  showSectionLinks = false,
  startHref = "/login",
  authenticated = false,
}: {
  showSectionLinks?: boolean;
  startHref?: string;
  authenticated?: boolean;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--genesis-border)] bg-[var(--genesis-surface-glass)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="flex min-h-[44px] items-center gap-2.5 text-sm font-semibold text-[var(--genesis-text)]"
        >
          <BrandMark className="h-5 w-5" />
          <span>Genesis Research Lab</span>
        </Link>

        {showSectionLinks && (
          <nav
            aria-label="Landing sections"
            className="hidden items-center gap-6 text-xs font-medium text-[var(--genesis-muted)] md:flex"
          >
            <a href="#platform" className="hover:text-[var(--genesis-text)]">
              Platform
            </a>
            <a href="#workflow" className="hover:text-[var(--genesis-text)]">
              Workflow
            </a>
            <a href="#resources" className="hover:text-[var(--genesis-text)]">
              Resources
            </a>
            <Link href="/contact" className="hover:text-[var(--genesis-text)]">
              Contact
            </Link>
          </nav>
        )}

        <div className="flex items-center gap-2.5">
          <ThemeToggle compact />
          <Link
            href={authenticated ? "/app" : startHref}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-4 text-xs font-semibold text-[var(--genesis-text)] transition-colors hover:border-[var(--genesis-accent)]"
          >
            {authenticated ? "Open App" : "Log in"}
          </Link>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="border-t border-[var(--genesis-border)] bg-[var(--genesis-bg)] py-12">
      <div className="mx-auto grid max-w-[1320px] grid-cols-1 gap-8 px-4 sm:grid-cols-3 sm:px-6">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--genesis-text)]">
            <BrandMark className="h-5 w-5" />
            <span>Genesis Research Lab</span>
          </div>
          <p className="mt-2.5 max-w-xs text-xs leading-relaxed text-[var(--genesis-muted)]">
            General-purpose scientific research workspace built for multi-source evidence,
            human-approved planning and traceable deliverables.
          </p>
        </div>

        <div>
          <h2 className="text-xs font-semibold tracking-wider text-[var(--genesis-text)] uppercase">
            Platform
          </h2>
          <ul className="mt-3 space-y-2 text-xs text-[var(--genesis-muted)]">
            <li>
              <Link href="/#platform" className="hover:text-[var(--genesis-text)]">
                Platform
              </Link>
            </li>
            <li>
              <Link href="/#workflow" className="hover:text-[var(--genesis-text)]">
                Workflow
              </Link>
            </li>
            <li>
              <Link href="/#resources" className="hover:text-[var(--genesis-text)]">
                Documentation / Resources
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-xs font-semibold tracking-wider text-[var(--genesis-text)] uppercase">
            Legal &amp; Support
          </h2>
          <ul className="mt-3 space-y-2 text-xs text-[var(--genesis-muted)]">
            <li>
              <Link href="/privacy" className="hover:text-[var(--genesis-text)]">
                Privacy Policy
              </Link>
            </li>
            <li>
              <Link href="/terms" className="hover:text-[var(--genesis-text)]">
                Terms of Use
              </Link>
            </li>
            <li>
              <Link href="/content-policy" className="hover:text-[var(--genesis-text)]">
                Content Policy
              </Link>
            </li>
            <li>
              <Link href="/acceptable-use" className="hover:text-[var(--genesis-text)]">
                Acceptable Use
              </Link>
            </li>
            <li>
              <Link href="/contact" className="hover:text-[var(--genesis-text)]">
                Contact / Support
              </Link>
            </li>
          </ul>
          <p className="mt-4 text-[11px] text-[var(--genesis-muted)]">
            Support placeholder:{" "}
            <a
              href="mailto:testmail@gmail.com"
              className="underline decoration-[var(--genesis-border)] underline-offset-4 hover:text-[var(--genesis-text)]"
            >
              testmail@gmail.com
            </a>{" "}
            (temporary demo address — not monitored)
          </p>
        </div>
      </div>

      <div className="mx-auto mt-10 flex max-w-[1320px] flex-wrap items-center justify-between gap-2 border-t border-[var(--genesis-border)] px-4 pt-6 text-xs text-[var(--genesis-muted)] sm:px-6">
        <span>&copy; 2026 Genesis Research Lab. All rights reserved.</span>
        <span>Local-first architecture</span>
      </div>
    </footer>
  );
}

export function PublicInfoLayout({
  title,
  intro,
  lastUpdated,
  sections,
  children,
}: {
  title: string;
  intro: string;
  lastUpdated: string;
  sections?: Array<{ id: string; heading: string }>;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--genesis-bg)] text-[var(--genesis-text)]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-[780px] flex-1 px-4 py-12 sm:px-6">
        <p className="text-xs font-medium tracking-wider text-[var(--genesis-accent)] uppercase">
          Genesis Documentation &amp; Policy
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--genesis-text)]">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--genesis-muted)]">{intro}</p>
        <p className="mt-2 text-xs text-[var(--genesis-muted)]">Last updated: {lastUpdated}</p>

        {sections && sections.length > 0 && (
          <nav
            aria-label="Section contents"
            className="surface-panel mt-6 rounded-xl p-4"
          >
            <p className="text-xs font-semibold text-[var(--genesis-text)]">Contents</p>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[var(--genesis-accent)]">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="hover:underline">
                    {s.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <article className="mt-8 space-y-7 text-sm leading-relaxed text-[var(--genesis-muted)]">
          {children}
        </article>
      </main>
      <PublicFooter />
    </div>
  );
}
