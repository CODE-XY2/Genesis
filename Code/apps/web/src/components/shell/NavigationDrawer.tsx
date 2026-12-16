"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Database,
  FolderKanban,
  HelpCircle,
  Home,
  PlusCircle,
  Search,
  Settings,
  X,
} from "lucide-react";
import { listGlobalArtifacts, listProjects } from "@/lib/api";
import type { ArtifactRecord, ProjectRecord } from "@/lib/types";
import { BrandMark } from "@/components/ui/BrandMark";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AccountPopover } from "./AccountPopover";

export function NavigationDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.allSettled([
      listProjects({ limit: 30 }),
      listGlobalArtifacts({ limit: 20 }),
    ]).then(([projRes, artRes]) => {
      if (!active) return;
      if (projRes.status === "fulfilled") setProjects(projRes.value.items);
      if (artRes.status === "fulfilled") setArtifacts(artRes.value.items);
    });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="menu"]')) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects.slice(0, 8);
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.researchDomain ?? "").toLowerCase().includes(q),
    );
  }, [projects, query]);

  const filteredArtifacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return artifacts
      .filter(
        (a) =>
          a.originalFilename.toLowerCase().includes(q) ||
          (a.projectTitle ?? "").toLowerCase().includes(q),
      )
      .slice(0, 5);
  }, [artifacts, query]);

  if (!open) return null;

  const navItems = [
    { href: "/app", label: "Home", icon: <Home className="h-4 w-4" /> },
    { href: "/app/research?new=1", label: "New Research", icon: <PlusCircle className="h-4 w-4" /> },
    { href: "/app/research", label: "My Research", icon: <FolderKanban className="h-4 w-4" /> },
    { href: "/app/storage", label: "Data Storage", icon: <Database className="h-4 w-4" /> },
    { href: "/app/settings", label: "Settings", icon: <Settings className="h-4 w-4" /> },
    { href: "/contact", label: "Help / Support", icon: <HelpCircle className="h-4 w-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Global navigation drawer">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="glass-surface relative z-10 flex h-full w-full max-w-[280px] flex-col border-r border-[var(--genesis-border)]">
        <div className="flex h-14 items-center justify-between border-b border-[var(--genesis-border)] px-4">
          <Link
            href="/app"
            onClick={onClose}
            className="flex items-center gap-2 text-sm font-semibold text-[var(--genesis-text)]"
          >
            <BrandMark className="h-5 w-5" />
            <span>Genesis Lab</span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation drawer"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--genesis-muted)] hover:bg-[var(--genesis-surface-elevated)] hover:text-[var(--genesis-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[var(--genesis-border)] p-3">
          <label htmlFor="global-drawer-search" className="sr-only">
            Search projects and resources
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--genesis-muted)]" />
            <input
              id="global-drawer-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects & resources..."
              className="h-9 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] pr-3 pl-8 text-xs text-[var(--genesis-text)] placeholder:text-[var(--genesis-muted)]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <nav aria-label="Primary application navigation" className="space-y-1">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  className={`flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                      : "text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
                  }`}
                >
                  <span className="shrink-0 text-current">{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-5">
            <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
              Recent Research Threads
            </p>
            <div className="mt-2 space-y-1">
              {filteredProjects.length === 0 ? (
                <p className="px-2 py-2 text-xs text-[var(--genesis-muted)]">
                  {query.trim() ? "No matching projects." : "No recent research projects yet."}
                </p>
              ) : (
                filteredProjects.map((project) => (
                  <Link
                    key={project.id}
                    href={`/app/research/${project.id}`}
                    onClick={onClose}
                    className={`flex min-h-[42px] items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      pathname === `/app/research/${project.id}`
                        ? "bg-[var(--genesis-surface-elevated)] text-[var(--genesis-accent)]"
                        : "text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
                    }`}
                  >
                    <span className="truncate font-medium">{project.title}</span>
                    <StatusBadge status={project.status} />
                  </Link>
                ))
              )}
            </div>
          </div>

          {filteredArtifacts.length > 0 && (
            <div className="mt-4">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
                Matching Files
              </p>
              <div className="mt-1.5 space-y-1">
                {filteredArtifacts.map((art) => (
                  <Link
                    key={art.id}
                    href={`/app/storage?q=${encodeURIComponent(art.originalFilename)}`}
                    onClick={onClose}
                    className="flex min-h-[38px] items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--genesis-muted)] hover:bg-[var(--genesis-surface-elevated)] hover:text-[var(--genesis-text)]"
                  >
                    <span className="truncate text-[var(--genesis-text)]">
                      {art.originalFilename}
                    </span>
                    <span className="shrink-0 text-[10px]">v{art.currentVersion}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-[var(--genesis-border)] p-3">
          <AccountPopover placement="bottom-up" onNavigate={onClose} />
        </div>
      </aside>
    </div>
  );
}
