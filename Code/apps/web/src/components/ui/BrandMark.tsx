import React from "react";

export function BrandMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="5.5" r="2.2" fill="var(--genesis-accent)" />
      <circle cx="6.2" cy="12" r="2.2" fill="var(--genesis-accent)" fillOpacity="0.82" />
      <circle cx="17.8" cy="12" r="2.2" fill="var(--genesis-accent)" fillOpacity="0.82" />
      <circle cx="12" cy="18.5" r="2.2" fill="var(--genesis-accent)" fillOpacity="0.68" />
      <circle cx="12" cy="12" r="1.5" fill="var(--genesis-text)" />
    </svg>
  );
}
