import React, { Suspense } from "react";
import { AuthGlassCard } from "@/components/auth/AuthGlassCard";

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--genesis-bg)]" />}>
      <AuthGlassCard initialMode="signup" />
    </Suspense>
  );
}
