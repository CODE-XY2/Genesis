"use client";

import React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useGenesis } from "@/components/providers/GenesisProvider";
import type { ThemePreference } from "@/lib/types";

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useGenesis();
  const options: Array<{ value: ThemePreference; label: string; icon: React.ReactNode }> = [
    { value: "light", label: "Light theme", icon: <Sun className="h-3.5 w-3.5" /> },
    { value: "dark", label: "Dark theme", icon: <Moon className="h-3.5 w-3.5" /> },
    { value: "system", label: "System theme", icon: <Monitor className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      role="group"
      aria-label="Theme mode"
      className="inline-flex items-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-0.5"
    >
      {options.map((opt) => {
        const active = theme === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-label={opt.label}
            aria-pressed={active}
            onClick={() => void setTheme(opt.value)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              compact ? "min-h-[30px]" : "min-h-[34px] px-2.5"
            } ${
              active
                ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                : "text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
            }`}
          >
            {opt.icon}
            {!compact && <span className="capitalize">{opt.value}</span>}
          </button>
        );
      })}
    </div>
  );
}
