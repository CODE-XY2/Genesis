"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Database,
  Layout,
  LogOut,
  Palette,
  Shield,
  User,
} from "lucide-react";
import {
  GenesisApiError,
  getSystemStatusOverview,
  listGlobalArtifacts,
  updateProfile,
} from "@/lib/api";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { AppShell } from "@/components/shell/AppShell";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { StatusBadge } from "@/components/ui/StatusBadge";

type SettingsSection =
  | "account"
  | "appearance"
  | "workspace"
  | "storage"
  | "security"
  | "diagnostics";

function SettingsInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const {
    user,
    profile,
    reduceMotion,
    density,
    savedLayout,
    setReduceMotion,
    setDensity,
    saveLayout,
    refreshSession,
    logout,
    pushToast,
  } = useGenesis();

  const initialSec = (searchParams.get("section") as SettingsSection) || "account";
  const [section, setSection] = useState<SettingsSection>(initialSec);

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [defaultLanding, setDefaultLanding] = useState<"/app" | "/app/research" | "/app/storage">(
    "/app",
  );
  const [saving, setSaving] = useState(false);

  const [storageStats, setStorageStats] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });
  const [diagnostics, setDiagnostics] = useState<{
    apiReady: boolean;
    queuesHealthy: boolean;
    scientificHealthy: boolean;
    scientificPackagesCount: number;
  } | null>(null);

  useEffect(() => {
    setDisplayName(profile?.displayName ?? user?.name ?? "");
    setBio(profile?.bio ?? "");
    if (savedLayout.defaultLandingRoute) {
      setDefaultLanding(savedLayout.defaultLandingRoute);
    }
  }, [profile, user, savedLayout.defaultLandingRoute]);

  useEffect(() => {
    if (section === "storage") {
      listGlobalArtifacts({ limit: 100 })
        .then((res) => {
          const bytes = res.items.reduce((s, a) => s + Number(a.sizeBytes || 0), 0);
          setStorageStats({ count: res.items.length, totalBytes: bytes });
        })
        .catch(() => undefined);
    } else if (section === "diagnostics") {
      getSystemStatusOverview()
        .then(setDiagnostics)
        .catch(() => undefined);
    }
  }, [section]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({
        display_name: displayName.trim() || undefined,
        bio: bio.trim() || null,
      });
      await refreshSession();
      pushToast({ tone: "success", title: "Profile updated" });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Profile save failed",
        description: err instanceof GenesisApiError ? err.message : "Could not update profile.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetLayout = async () => {
    await saveLayout({ leftWidthPct: 22, rightWidthPct: 22 });
    pushToast({ tone: "info", title: "Workspace panel widths reset to 22% / 56% / 22%" });
  };

  const handleDefaultLandingChange = async (next: "/app" | "/app/research" | "/app/storage") => {
    setDefaultLanding(next);
    await saveLayout({ defaultLandingRoute: next });
    pushToast({ tone: "success", title: "Default route saved" });
  };

  const sections: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: "account", label: "Account", icon: <User className="h-3.5 w-3.5" /> },
    { id: "appearance", label: "Appearance", icon: <Palette className="h-3.5 w-3.5" /> },
    { id: "workspace", label: "Workspace", icon: <Layout className="h-3.5 w-3.5" /> },
    { id: "storage", label: "Data & Storage", icon: <Database className="h-3.5 w-3.5" /> },
    { id: "security", label: "Privacy & Security", icon: <Shield className="h-3.5 w-3.5" /> },
    { id: "diagnostics", label: "Integrations", icon: <Activity className="h-3.5 w-3.5" /> },
  ];

  return (
    <AppShell title="Settings" breadcrumbLabel="Dashboard" breadcrumbHref="/app">
      <div className="max-w-[1080px] space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--genesis-text-strong)]">Settings</h1>
          <p className="mt-1 text-xs text-[var(--genesis-muted)]">
            Manage researcher profile, theme appearance, workspace preferences and runtime checks.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_1fr]">
          {/* Sub-navigation column */}
          <nav aria-label="Settings sections" className="space-y-1">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3.5 text-left text-xs font-medium ${
                  section === s.id
                    ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                    : "text-[var(--genesis-muted)] hover:bg-[var(--genesis-surface)] hover:text-[var(--genesis-text)]"
                }`}
              >
                {s.icon}
                <span>{s.label}</span>
              </button>
            ))}
          </nav>

          {/* Content Panel */}
          <div className="surface-panel rounded-2xl p-6">
            {section === "account" && (
              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-5">
                <h2 className="text-base font-semibold text-[var(--genesis-text)]">
                  Researcher Account
                </h2>
                <div>
                  <label
                    htmlFor="settings-display-name"
                    className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
                  >
                    Display name
                  </label>
                  <input
                    id="settings-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-email"
                    className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
                  >
                    Account email
                  </label>
                  <input
                    id="settings-email"
                    type="email"
                    disabled
                    value={user?.email ?? ""}
                    className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface-elevated)] px-3 text-sm text-[var(--genesis-muted)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-bio"
                    className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
                  >
                    Research bio / affiliation (optional)
                  </label>
                  <textarea
                    id="settings-bio"
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--genesis-border)] pt-4">
                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                      router.push("/login");
                    }}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--genesis-error)]/40 px-4 text-xs font-medium text-[var(--genesis-error)]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] rounded-lg bg-[var(--genesis-accent)] px-5 text-xs font-semibold text-[#080B0A]"
                  >
                    {saving ? "Saving..." : "Save Profile"}
                  </button>
                </div>
              </form>
            )}

            {section === "appearance" && (
              <div className="space-y-6">
                <h2 className="text-base font-semibold text-[var(--genesis-text)]">
                  Theme &amp; Motion
                </h2>
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--genesis-border)] pb-5">
                  <div>
                    <p className="text-sm font-medium text-[var(--genesis-text)]">Color theme</p>
                    <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
                      Saved to your researcher profile across sessions.
                    </p>
                  </div>
                  <ThemeToggle />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[var(--genesis-text)]">
                      Reduce motion &amp; landing particles
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
                      Switches the scroll-driven particle scene to static SVG illustrations and
                      minimizes transitions.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={reduceMotion}
                    onClick={() => void setReduceMotion(!reduceMotion)}
                    className={`min-h-[36px] min-w-[78px] rounded-lg border px-3 text-xs font-semibold ${
                      reduceMotion
                        ? "border-[var(--genesis-accent)] bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                        : "border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                    }`}
                  >
                    {reduceMotion ? "Enabled" : "Off"}
                  </button>
                </div>
              </div>
            )}

            {section === "workspace" && (
              <div className="space-y-6">
                <h2 className="text-base font-semibold text-[var(--genesis-text)]">
                  Workspace Preferences
                </h2>

                <div className="flex items-center justify-between gap-4 border-b border-[var(--genesis-border)] pb-5">
                  <div>
                    <p className="text-sm font-medium text-[var(--genesis-text)]">
                      Workspace density
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
                      Adjust spacing in panels and artifact tables.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {(["comfortable", "compact"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => void setDensity(d)}
                        className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium capitalize ${
                          density === d
                            ? "border-[var(--genesis-accent)] bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                            : "border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-b border-[var(--genesis-border)] pb-5">
                  <div>
                    <p className="text-sm font-medium text-[var(--genesis-text)]">
                      Saved panel proportions
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
                      Left: {savedLayout.leftWidthPct ?? 22}% • Centre:{" "}
                      {100 - (savedLayout.leftWidthPct ?? 22) - (savedLayout.rightWidthPct ?? 22)}% •
                      Right: {savedLayout.rightWidthPct ?? 22}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleResetLayout()}
                    className="min-h-[36px] rounded-lg border border-[var(--genesis-border)] px-3.5 text-xs font-medium hover:border-[var(--genesis-accent)]"
                  >
                    Reset to 22 / 56 / 22
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[var(--genesis-text)]">
                      Default landing page
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
                      Initial authenticated route after sign-in.
                    </p>
                  </div>
                  <select
                    aria-label="Default landing route"
                    value={defaultLanding}
                    onChange={(e) =>
                      void handleDefaultLandingChange(
                        e.target.value as "/app" | "/app/research" | "/app/storage",
                      )
                    }
                    className="h-9 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-xs"
                  >
                    <option value="/app">Dashboard</option>
                    <option value="/app/research">My Research</option>
                    <option value="/app/storage">Data Storage</option>
                  </select>
                </div>
              </div>
            )}

            {section === "storage" && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-[var(--genesis-text)]">
                  Data &amp; Storage Overview
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-4">
                    <p className="text-xs text-[var(--genesis-muted)]">Indexed Project Files</p>
                    <p className="mt-1 font-mono text-xl font-semibold text-[var(--genesis-text)]">
                      {storageStats.count}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-4">
                    <p className="text-xs text-[var(--genesis-muted)]">Total Stored Size</p>
                    <p className="mt-1 font-mono text-xl font-semibold text-[var(--genesis-accent)]">
                      {(storageStats.totalBytes / (1024 * 1024)).toFixed(2)} MB
                    </p>
                  </div>
                </div>
                <p className="text-xs text-[var(--genesis-muted)]">
                  Per-file upload cap is 50 MB. File versions are preserved automatically across
                  updates.
                </p>
                <Link
                  href="/app/storage"
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-[var(--genesis-accent)] px-4 text-xs font-semibold text-[var(--genesis-accent)]"
                >
                  Open Global Data Storage
                </Link>
              </div>
            )}

            {section === "security" && (
              <div className="space-y-4 text-xs leading-relaxed text-[var(--genesis-muted)]">
                <h2 className="text-base font-semibold text-[var(--genesis-text)]">
                  Privacy &amp; Session Controls
                </h2>
                <p>
                  Your session uses HTTP-only cookie authentication validated by the Genesis
                  backend against PostgreSQL. Cross-project isolation is enforced both by backend
                  RBAC middleware and PostgreSQL Row-Level Security.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Link href="/privacy" className="text-[var(--genesis-accent)] hover:underline">
                    Privacy Policy
                  </Link>
                  <Link href="/terms" className="text-[var(--genesis-accent)] hover:underline">
                    Terms of Use
                  </Link>
                  <Link href="/content-policy" className="text-[var(--genesis-accent)] hover:underline">
                    Content Policy
                  </Link>
                </div>
              </div>
            )}

            {section === "diagnostics" && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-[var(--genesis-text)]">
                  System &amp; Local Model Status
                </h2>
                <p className="text-xs text-[var(--genesis-muted)]">
                  Read-only operational status. Internal endpoints, ports and provider identifiers
                  are omitted intentionally.
                </p>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-4 py-3">
                    <span>Application API &amp; Database</span>
                    <StatusBadge status={diagnostics?.apiReady ? "ready" : "pending"} />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-4 py-3">
                    <span>Job Queue Scheduler (Single-Slot Invariant)</span>
                    <StatusBadge status={diagnostics?.queuesHealthy ? "ready" : "pending"} />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-4 py-3">
                    <span>
                      Scientific Service ({diagnostics?.scientificPackagesCount ?? 0} packages)
                    </span>
                    <StatusBadge status={diagnostics?.scientificHealthy ? "ready" : "pending"} />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-4 py-3">
                    <span>Planned Primary Local Models</span>
                    <span className="font-medium text-[var(--genesis-text)]">
                      Qwen 3.5 4B • Qwen 2.5 Coder 7B • Gemma 4 E4B
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--genesis-bg)]" />}>
      <SettingsInner />
    </Suspense>
  );
}
