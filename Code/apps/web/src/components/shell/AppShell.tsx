"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu, Search, WifiOff } from "lucide-react";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { BrandMark } from "@/components/ui/BrandMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { AccountPopover } from "./AccountPopover";
import { NavigationDrawer } from "./NavigationDrawer";

export function AppShell({
  title,
  breadcrumbHref = "/app",
  breadcrumbLabel = "Workspace",
  fullBleed = false,
  headerActions,
  children,
}: {
  title: string;
  breadcrumbHref?: string;
  breadcrumbLabel?: string;
  fullBleed?: boolean;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { authLoading, authenticated, backendReachable, refreshSession } = useGenesis();
  const router = useRouter();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!authLoading && !authenticated && backendReachable) {
      const next = encodeURIComponent(pathname || "/app");
      router.replace(`/login?next=${next}`);
    }
  }, [authLoading, authenticated, backendReachable, pathname, router]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--genesis-bg)] px-4">
        <div className="surface-panel flex items-center gap-3 rounded-xl px-5 py-4 text-sm text-[var(--genesis-muted)]">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--genesis-accent)]" />
          <span>Verifying researcher session...</span>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--genesis-bg)] px-4">
        <div className="glass-surface max-w-md rounded-2xl p-6 text-center">
          <BrandMark className="mx-auto h-7 w-7" />
          <h1 className="mt-3 text-lg font-semibold text-[var(--genesis-text)]">
            {backendReachable ? "Authentication Required" : "Genesis API Disconnected"}
          </h1>
          <p className="mt-2 text-sm text-[var(--genesis-muted)]">
            {backendReachable
              ? "Please sign in with your Genesis researcher account to access projects, workspaces and stored files."
              : "The Genesis backend service could not be reached. Start the backend server or retry connection."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {!backendReachable && (
              <button
                type="button"
                onClick={() => void refreshSession()}
                className="min-h-[42px] rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-4 py-2 text-sm font-medium text-[var(--genesis-text)]"
              >
                Retry Connection
              </button>
            )}
            <Link
              href={`/login?next=${encodeURIComponent(pathname || "/app")}`}
              className="inline-flex min-h-[42px] items-center rounded-lg bg-[var(--genesis-accent)] px-5 py-2 text-sm font-semibold text-[#080B0A]"
            >
              Go to Log In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--genesis-bg)] text-[var(--genesis-text)]">
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--genesis-border)] bg-[var(--genesis-surface-glass)] px-3 backdrop-blur-md sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open global navigation"
            aria-expanded={drawerOpen}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]/60"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link
            href="/app"
            className="flex shrink-0 items-center gap-2 text-sm font-semibold text-[var(--genesis-text)]"
          >
            <BrandMark className="h-5 w-5" />
            <span className="hidden sm:inline">Genesis</span>
          </Link>

          <span className="hidden text-[var(--genesis-muted)] sm:inline" aria-hidden="true">
            /
          </span>

          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
            <Link
              href={breadcrumbHref}
              className="hidden shrink-0 text-[var(--genesis-muted)] hover:text-[var(--genesis-text)] md:inline"
            >
              {breadcrumbLabel}
            </Link>
            <span className="hidden text-[var(--genesis-muted)] md:inline" aria-hidden="true">
              /
            </span>
            <span className="truncate font-medium text-[var(--genesis-text)]">{title}</span>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {headerActions}

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Search projects and files"
            className="hidden h-9 items-center gap-2 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-3 text-xs text-[var(--genesis-muted)] hover:text-[var(--genesis-text)] lg:flex"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search...</span>
          </button>

          <ThemeToggle compact />

          <div className="hidden sm:block">
            <AccountPopover placement="top-down" />
          </div>
        </div>
      </header>

      {!backendReachable && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] px-4 py-2 text-xs text-[var(--genesis-warning)]"
        >
          <span className="flex items-center gap-2 font-medium">
            <WifiOff className="h-3.5 w-3.5" />
            <span>Connection to Genesis API interrupted. Unsaved inputs remain intact locally.</span>
          </span>
          <button
            type="button"
            onClick={() => void refreshSession()}
            className="rounded border border-current px-2.5 py-1 text-[11px] font-semibold"
          >
            Reconnect
          </button>
        </div>
      )}

      <NavigationDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />

      <main className={fullBleed ? "flex min-h-0 flex-1 flex-col" : "mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-6"}>
        {children}
      </main>
    </div>
  );
}
