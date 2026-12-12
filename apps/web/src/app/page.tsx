"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check, Database, Layers, Search, UserCheck } from "lucide-react";
import { useGenesis } from "@/components/providers/GenesisProvider";
import {
  ParticleMorphStage,
  type ParticleSceneIndex,
} from "@/components/landing/ParticleMorphStage";
import { PublicFooter, PublicHeader } from "@/components/landing/PublicHeaderFooter";

const NARRATIVE_SCENES = [
  {
    id: "platform",
    step: "01",
    scene: 1 as ParticleSceneIndex,
    align: "right" as const,
    heading: "From Data to Understanding",
    body: "Work with diverse research inputs — papers, datasets, spreadsheets, URLs and notes — and synthesize them into traceable scientific findings.",
    bullets: [
      "Multiple input types (PDF, DOCX, CSV, XLSX, TXT, links)",
      "Large multi-source project isolation",
      "Human-approved planning before execution",
    ],
  },
  {
    id: "workflow",
    step: "02",
    scene: 2 as ParticleSceneIndex,
    align: "left" as const,
    heading: "Explore, Model and Validate",
    body: "Run reproducible calculations, isolate simulation scripts inside sandboxed execution boundaries and verify quantitative claims transparently.",
    bullets: [
      "Literature discovery and citation verification",
      "Deterministic numerical analysis and charts",
      "Sandboxed simulation code and structured artifacts",
    ],
  },
  {
    id: "resources",
    step: "03",
    scene: 3 as ParticleSceneIndex,
    align: "right" as const,
    heading: "Generate Trustworthy Research Output",
    body: "Assemble reports, intermediate calculations, versioned datasets and source citations inside one inspectable deliverables workspace.",
    bullets: [
      "Structured reports, tables and downloadable files",
      "Full version history and SHA-256 checksums",
      "Human review and sign-off at critical gates",
    ],
  },
];

export default function LandingPage() {
  const { authenticated, reduceMotion } = useGenesis();
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      const doc = document.documentElement;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      setScrollProgress(Math.min(1, Math.max(0, window.scrollY / maxScroll)));
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
    };
  }, []);

  const activeScene: ParticleSceneIndex =
    scrollProgress < 0.22
      ? 0
      : scrollProgress < 0.45
        ? 1
        : scrollProgress < 0.68
          ? 2
          : 3;

  const startResearchHref = authenticated
    ? "/app/research?new=1"
    : "/login?next=%2Fapp%2Fresearch%3Fnew%3D1";

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--genesis-bg)] text-[var(--genesis-text)]">
      <PublicHeader
        showSectionLinks
        startHref="/login"
        authenticated={authenticated}
      />

      {/* Sticky centred particle stage behind scrolling content (never blocks clicks or text) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-16 bottom-0 z-0 flex items-center justify-center opacity-75"
      >
        <div className="h-[min(74vh,640px)] w-[min(92vw,760px)]">
          <ParticleMorphStage
            scrollProgress={scrollProgress}
            activeScene={activeScene}
            reducedMotion={reduceMotion}
          />
        </div>
      </div>

      {/* Foreground narrative content */}
      <div className="relative z-10">
        {/* Hero — Black/clean hero with single primary Start Research CTA */}
        <section className="mx-auto flex min-h-[90svh] max-w-[1320px] flex-col justify-between px-4 pt-14 pb-10 sm:px-6 lg:pt-24">
          <div className="max-w-xl py-4">
            <p className="text-[11px] font-semibold tracking-[0.14em] text-[var(--genesis-accent)] uppercase">
              A General-Purpose Research Platform
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-[var(--genesis-text-strong)] sm:text-5xl">
              Organize, Analyze and Advance Your Research
            </h1>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-[var(--genesis-muted)] sm:text-base">
              Bring research documents, experimental datasets and technical references into one
              structured workspace to plan, simulate, validate and deliver verifiable work.
            </p>

            {/* Exactly ONE Start Research CTA in hero */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href={startResearchHref}
                data-testid="hero-start-research-cta"
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-6 py-2.5 text-sm font-semibold text-[#080B0A] transition-opacity hover:opacity-90"
              >
                <span>Start Research</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#platform"
                className="inline-flex min-h-[46px] items-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)]/80 px-5 py-2.5 text-sm font-medium text-[var(--genesis-text)] hover:border-[var(--genesis-muted)]"
              >
                Explore Workflow
              </a>
            </div>
          </div>

          <div className="mx-auto mt-10 flex flex-col items-center gap-1.5 text-xs text-[var(--genesis-muted)]">
            <span>Scroll to explore</span>
            <ArrowDown className="h-3.5 w-3.5" />
          </div>
        </section>

        {/* Scenes 01, 02, 03 — alternating readable cards leaving centre visual stage unobstructed */}
        <div className="mx-auto max-w-[1200px] space-y-16 px-4 py-12 sm:px-6 lg:space-y-32 lg:py-20">
          {NARRATIVE_SCENES.map((item) => (
            <section
              key={item.id}
              id={item.id}
              className={`flex min-h-[75svh] items-center ${
                item.align === "right" ? "justify-end" : "justify-start"
              }`}
            >
              <div className="glass-surface w-full max-w-md rounded-2xl p-6 sm:p-7">
                <span className="font-mono text-xs font-semibold text-[var(--genesis-accent)]">
                  {item.step}
                </span>
                <h2 className="mt-2 text-2xl font-semibold text-[var(--genesis-text-strong)]">
                  {item.heading}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[var(--genesis-muted)]">
                  {item.body}
                </p>
                <ul className="mt-4 space-y-2 text-xs text-[var(--genesis-text)]">
                  {item.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--genesis-accent)]" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ))}
        </div>

        {/* Compact Feature Strip */}
        <section className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="surface-panel rounded-xl p-5">
              <Layers className="h-4 w-4 text-[var(--genesis-accent)]" />
              <h3 className="mt-3 text-sm font-semibold text-[var(--genesis-text)]">
                Multi-Source Workspace
              </h3>
              <p className="mt-1.5 text-xs text-[var(--genesis-muted)]">
                Papers, datasets, URLs, notes and deliverables organized per project.
              </p>
            </div>
            <div className="surface-panel rounded-xl p-5">
              <Search className="h-4 w-4 text-[var(--genesis-accent)]" />
              <h3 className="mt-3 text-sm font-semibold text-[var(--genesis-text)]">
                Source Traceability
              </h3>
              <p className="mt-1.5 text-xs text-[var(--genesis-muted)]">
                Preserve provenance, file checksums and version history across outputs.
              </p>
            </div>
            <div className="surface-panel rounded-xl p-5">
              <UserCheck className="h-4 w-4 text-[var(--genesis-accent)]" />
              <h3 className="mt-3 text-sm font-semibold text-[var(--genesis-text)]">
                Human-in-the-Loop
              </h3>
              <p className="mt-1.5 text-xs text-[var(--genesis-muted)]">
                Review research plans, pause for questions and authorise key transitions.
              </p>
            </div>
            <div className="surface-panel rounded-xl p-5">
              <Database className="h-4 w-4 text-[var(--genesis-accent)]" />
              <h3 className="mt-3 text-sm font-semibold text-[var(--genesis-text)]">
                Domain Independent
              </h3>
              <p className="mt-1.5 text-xs text-[var(--genesis-muted)]">
                Designed for scientific, engineering, statistical and computational studies.
              </p>
            </div>
          </div>
        </section>

        {/* Bottom Closing CTA — Second and final Start Research CTA */}
        <section className="mx-auto max-w-[1200px] px-4 py-16 text-center sm:px-6">
          <div className="glass-surface mx-auto max-w-2xl rounded-2xl px-6 py-10">
            <h2 className="text-2xl font-semibold text-[var(--genesis-text-strong)] sm:text-3xl">
              Ready to Organize Your Research?
            </h2>
            <p className="mt-2.5 text-sm text-[var(--genesis-muted)]">
              Bring your materials, questions and constraints into an auditable research workspace.
            </p>
            <div className="mt-6 flex justify-center">
              <Link
                href={startResearchHref}
                data-testid="footer-start-research-cta"
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[var(--genesis-cta-bg)] px-6 py-2.5 text-sm font-semibold text-[var(--genesis-cta-fg)] transition-opacity hover:opacity-90"
              >
                <span>Start Research</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      </div>

      <PublicFooter />
    </div>
  );
}
