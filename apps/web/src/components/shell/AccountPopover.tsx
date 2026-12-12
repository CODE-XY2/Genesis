"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronUp,
  Database,
  HelpCircle,
  LogOut,
  Settings,
  User,
} from "lucide-react";
import { useGenesis } from "@/components/providers/GenesisProvider";

export function AccountPopover({
  placement = "bottom-up",
  onNavigate,
}: {
  placement?: "bottom-up" | "top-down";
  onNavigate?: () => void;
}) {
  const { user, profile, logout, pushToast } = useGenesis();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const displayName = profile?.displayName || user?.name || "Researcher";
  const email = user?.email || "";
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "R";

  const handleLogout = async () => {
    setOpen(false);
    await logout();
    pushToast({ tone: "info", title: "Signed out cleanly" });
    onNavigate?.();
    router.push("/login");
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[40px] w-full items-center justify-between gap-2.5 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 py-1.5 text-left text-sm transition-colors hover:border-[var(--genesis-accent)]/50"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--genesis-accent-soft)] text-xs font-semibold text-[var(--genesis-accent)]">
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-medium text-[var(--genesis-text)]">
              {displayName}
            </span>
            {placement === "bottom-up" && (
              <span className="block truncate text-[11px] text-[var(--genesis-muted)]">
                {email}
              </span>
            )}
          </span>
        </span>
        <ChevronUp
          className={`h-3.5 w-3.5 shrink-0 text-[var(--genesis-muted)] transition-transform ${
            placement === "top-down" ? (open ? "" : "rotate-180") : open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Researcher account options"
          className={`glass-surface absolute z-50 w-64 rounded-xl p-1.5 text-sm ${
            placement === "bottom-up" ? "bottom-full left-0 mb-2" : "top-full right-0 mt-2"
          }`}
        >
          <div className="border-b border-[var(--genesis-border)] px-3 py-2">
            <p className="truncate text-xs font-semibold text-[var(--genesis-text)]">
              {displayName}
            </p>
            <p className="truncate text-[11px] text-[var(--genesis-muted)]">{email}</p>
          </div>
          <div className="py-1">
            <Link
              role="menuitem"
              href="/app/storage"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className="flex min-h-[38px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
            >
              <Database className="h-3.5 w-3.5 text-[var(--genesis-muted)]" />
              <span>Stored Data</span>
            </Link>
            <Link
              role="menuitem"
              href="/app/settings?section=account"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className="flex min-h-[38px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
            >
              <User className="h-3.5 w-3.5 text-[var(--genesis-muted)]" />
              <span>Account / Profile</span>
            </Link>
            <Link
              role="menuitem"
              href="/app/settings"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className="flex min-h-[38px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
            >
              <Settings className="h-3.5 w-3.5 text-[var(--genesis-muted)]" />
              <span>Settings</span>
            </Link>
            <Link
              role="menuitem"
              href="/contact"
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              className="flex min-h-[38px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[var(--genesis-muted)]" />
              <span>Help &amp; Support</span>
            </Link>
          </div>
          <div className="border-t border-[var(--genesis-border)] pt-1">
            <button
              role="menuitem"
              type="button"
              onClick={() => void handleLogout()}
              className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-[var(--genesis-error)] hover:bg-[var(--genesis-error-soft)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
