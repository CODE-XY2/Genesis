"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { GenesisApiError, signInEmail, signUpEmail } from "@/lib/api";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { BrandMark } from "@/components/ui/BrandMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

const ENABLED_OAUTH = {
  google: process.env.NEXT_PUBLIC_OAUTH_GOOGLE === "true",
  github: process.env.NEXT_PUBLIC_OAUTH_GITHUB === "true",
  microsoft: process.env.NEXT_PUBLIC_OAUTH_MICROSOFT === "true",
};

export function AuthGlassCard({ initialMode }: { initialMode: "login" | "signup" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");
  const safeNext = nextPath && nextPath.startsWith("/app") ? nextPath : "/app";

  const { authenticated, authLoading, refreshSession, pushToast } = useGenesis();

  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && authenticated) {
      router.replace(safeNext);
    }
  }, [authLoading, authenticated, router, safeNext]);

  const anySocialConfigured =
    ENABLED_OAUTH.google || ENABLED_OAUTH.github || ENABLED_OAUTH.microsoft;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg("Please enter both your email address and password.");
      return;
    }

    if (mode === "signup") {
      if (name.trim().length < 2) {
        setErrorMsg("Please enter your full name (at least 2 characters).");
        return;
      }
      if (password.length < 8) {
        setErrorMsg("Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg("Passwords do not match.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        await signInEmail({ email: trimmedEmail, password, rememberMe });
      } else {
        await signUpEmail({ name: name.trim(), email: trimmedEmail, password });
      }
      await refreshSession();
      pushToast({
        tone: "success",
        title: mode === "login" ? "Signed in to Genesis" : "Researcher account created",
      });
      router.push(safeNext);
    } catch (err) {
      if (err instanceof GenesisApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Authentication failed. Please verify your credentials and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-x-hidden bg-[var(--genesis-bg)] px-4 py-12">
      {/* Subtle Reference-B green orbital lines in corners */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 800"
        preserveAspectRatio="none"
        className="pointer-events-none fixed inset-0 h-full w-full opacity-35"
      >
        <path
          d="M-60,210 C220,40 420,20 620,-40 M-40,260 C240,85 450,55 680,-20 M700,840 C920,660 1050,520 1260,360 M760,840 C970,680 1100,560 1280,430"
          fill="none"
          stroke="var(--genesis-accent)"
          strokeOpacity="0.22"
          strokeWidth="1.2"
        />
        <radialGradient id="auth-glow-tl" cx="12%" cy="15%" r="36%">
          <stop offset="0%" stopColor="#28C76F" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#28C76F" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="auth-glow-br" cx="88%" cy="85%" r="36%">
          <stop offset="0%" stopColor="#28C76F" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#28C76F" stopOpacity="0" />
        </radialGradient>
        <rect width="1200" height="800" fill="url(#auth-glow-tl)" />
        <rect width="1200" height="800" fill="url(#auth-glow-br)" />
      </svg>

      {/* Top corner bar: Back to Landing + Theme toggle */}
      <div className="fixed top-4 right-4 left-4 z-20 mx-auto flex max-w-6xl items-center justify-between">
        <Link
          href="/"
          className="flex min-h-[40px] items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-[var(--genesis-text)]"
        >
          <BrandMark className="h-5 w-5" />
          <span>Genesis Research Lab</span>
        </Link>
        <ThemeToggle compact />
      </div>

      {/* Centred Frosted Glass Card (400-440 px desktop, calc(100vw - 32px) mobile) */}
      <main className="glass-surface relative z-10 w-[min(calc(100vw-32px),440px)] rounded-2xl p-6 sm:p-7">
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-2 border-b border-[var(--genesis-border)] pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
            className={`min-h-[42px] border-b-2 pb-2 text-sm font-semibold transition-colors ${
              mode === "login"
                ? "border-[var(--genesis-text)] text-[var(--genesis-text)]"
                : "border-transparent text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            onClick={() => {
              setMode("signup");
              setErrorMsg(null);
            }}
            className={`min-h-[42px] border-b-2 pb-2 text-sm font-semibold transition-colors ${
              mode === "signup"
                ? "border-[var(--genesis-text)] text-[var(--genesis-text)]"
                : "border-transparent text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
            }`}
          >
            Sign Up
          </button>
        </div>

        <div className="mt-5">
          <h1 className="text-lg font-semibold text-[var(--genesis-text)]">
            {mode === "login" ? "Welcome back" : "Create your researcher account"}
          </h1>
          <p className="mt-1 text-xs text-[var(--genesis-muted)]">
            {mode === "login"
              ? "Sign in to access your research projects, evidence and outputs."
              : "Start organizing datasets, literature and reproducible research workflows."}
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] px-3.5 py-2.5 text-xs text-[var(--genesis-error)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3.5" noValidate>
          {mode === "signup" && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1.5 block text-xs font-medium text-[var(--genesis-muted)]"
              >
                Full name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--genesis-muted)]" />
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Dr. Ada Lovelace"
                  className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/85 pr-3 pl-9 text-sm text-[var(--genesis-text)] placeholder:text-[var(--genesis-muted)]/70"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-muted)]"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--genesis-muted)]" />
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@institution.org"
                className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/85 pr-3 pl-9 text-sm text-[var(--genesis-text)] placeholder:text-[var(--genesis-muted)]/70"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-muted)]"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--genesis-muted)]" />
              <input
                id="auth-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/85 pr-11 pl-9 text-sm text-[var(--genesis-text)] placeholder:text-[var(--genesis-muted)]/70"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === "signup" && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="mb-1.5 block text-xs font-medium text-[var(--genesis-muted)]"
              >
                Confirm password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--genesis-muted)]" />
                <input
                  id="auth-confirm-password"
                  name="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/85 pr-3 pl-9 text-sm text-[var(--genesis-text)] placeholder:text-[var(--genesis-muted)]/70"
                />
              </div>
            </div>
          )}

          {mode === "login" && (
            <div className="flex items-center justify-between pt-0.5 text-xs">
              <label className="flex cursor-pointer items-center gap-2 text-[var(--genesis-muted)]">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border border-[var(--genesis-border)] accent-[var(--genesis-accent)]"
                />
                <span>Remember me</span>
              </label>
              <Link
                href="/forgot-password"
                className="text-[var(--genesis-muted)] underline-offset-4 hover:text-[var(--genesis-text)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex h-11 w-full items-center justify-center rounded-lg bg-[var(--genesis-cta-bg)] px-4 text-sm font-semibold text-[var(--genesis-cta-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting
              ? mode === "login"
                ? "Signing in..."
                : "Creating account..."
              : mode === "login"
                ? "Log In"
                : "Create Account"}
          </button>
        </form>

        {anySocialConfigured && (
          <div className="mt-5">
            <div className="relative flex items-center justify-center">
              <span className="w-full border-t border-[var(--genesis-border)]" />
              <span className="bg-[var(--genesis-surface)] px-3 text-[11px] text-[var(--genesis-muted)]">
                Or continue with
              </span>
            </div>
            <div className="mt-3.5 flex items-center justify-center gap-3">
              {ENABLED_OAUTH.google && (
                <a
                  href="/api/auth/signin/google"
                  aria-label="Continue with Google"
                  className="flex h-11 w-12 items-center justify-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/80 hover:border-[var(--genesis-muted)]"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                    <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.2 14.6 2.3 12 2.3A9.7 9.7 0 0 0 2.3 12a9.7 9.7 0 0 0 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.7H12Z" />
                  </svg>
                </a>
              )}
              {ENABLED_OAUTH.github && (
                <a
                  href="/api/auth/signin/github"
                  aria-label="Continue with GitHub"
                  className="flex h-11 w-12 items-center justify-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/80 hover:border-[var(--genesis-muted)]"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                    <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.4-3.4-1.4-.4-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.6 1 1.6 1 .9 1.6 2.4 1.1 3 .8.1-.6.3-1.1.6-1.4-2.2-.2-4.6-1.1-4.6-4.9 0-1.1.4-2 1-2.7-.1-.2-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.4 9.4 0 0 1 5 0c2-1.3 2.8-1 2.8-1 .5 1.4.2 2.5.1 2.7.6.7 1 1.6 1 2.7 0 3.8-2.4 4.7-4.6 4.9.4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2Z" />
                  </svg>
                </a>
              )}
              {ENABLED_OAUTH.microsoft && (
                <a
                  href="/api/auth/signin/microsoft"
                  aria-label="Continue with Microsoft"
                  className="flex h-11 w-12 items-center justify-center rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/80 hover:border-[var(--genesis-muted)]"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                    <path fill="#F25022" d="M3 3h8.5v8.5H3z" />
                    <path fill="#7FBA00" d="M12.5 3H21v8.5h-8.5z" />
                    <path fill="#00A4EF" d="M3 12.5h8.5V21H3z" />
                    <path fill="#FFB900" d="M12.5 12.5H21V21h-8.5z" />
                  </svg>
                </a>
              )}
            </div>
          </div>
        )}

        <p className="mt-5 text-center text-xs text-[var(--genesis-muted)]">
          {mode === "login" ? (
            <>
              Need an account?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setErrorMsg(null);
                }}
                className="font-medium text-[var(--genesis-accent)] hover:underline"
              >
                Sign up
              </button>
            </>
          ) : (
            <>
              Already registered?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setErrorMsg(null);
                }}
                className="font-medium text-[var(--genesis-accent)] hover:underline"
              >
                Log in
              </button>
            </>
          )}
        </p>
      </main>
    </div>
  );
}
