"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  GenesisApiError,
  getMe,
  signOutSession,
  updatePreferences,
} from "@/lib/api";
import type {
  AuthUserInfo,
  SavedWorkspaceLayout,
  ThemePreference,
  UserPreferencesRecord,
  UserProfileRecord,
  WorkspaceDensity,
} from "@/lib/types";

export interface ToastMessage {
  id: string;
  tone: "success" | "info" | "warning" | "error";
  title: string;
  description?: string;
}

interface GenesisContextValue {
  authLoading: boolean;
  authenticated: boolean;
  backendReachable: boolean;
  user: AuthUserInfo | null;
  profile: UserProfileRecord | null;
  preferences: UserPreferencesRecord | null;
  theme: ThemePreference;
  resolvedTheme: "dark" | "light";
  reduceMotion: boolean;
  systemReduceMotion: boolean;
  density: WorkspaceDensity;
  savedLayout: SavedWorkspaceLayout;
  setTheme: (next: ThemePreference) => Promise<void>;
  setReduceMotion: (next: boolean) => Promise<void>;
  setDensity: (next: WorkspaceDensity) => Promise<void>;
  saveLayout: (layout: SavedWorkspaceLayout) => Promise<void>;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

const GenesisContext = createContext<GenesisContextValue | null>(null);

const THEME_STORAGE_KEY = "genesis.theme";
const REDUCE_MOTION_STORAGE_KEY = "genesis.reduce_motion";
const LAYOUT_STORAGE_KEY = "genesis.workspace_layout";

export function GenesisProvider({ children }: { children: React.ReactNode }) {
  const [authLoading, setAuthLoading] = useState(true);
  const [backendReachable, setBackendReachable] = useState(true);
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [preferences, setPreferences] = useState<UserPreferencesRecord | null>(null);

  const [theme, setThemeState] = useState<ThemePreference>("dark");
  const [systemPrefersDark, setSystemPrefersDark] = useState(true);
  const [reduceMotion, setReduceMotionState] = useState(false);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);
  const [density, setDensityState] = useState<WorkspaceDensity>("comfortable");
  const [savedLayout, setSavedLayout] = useState<SavedWorkspaceLayout>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "dark" || savedTheme === "light" || savedTheme === "system") {
      setThemeState(savedTheme);
    }
    const savedMotion = window.localStorage.getItem(REDUCE_MOTION_STORAGE_KEY);
    if (savedMotion === "true" || savedMotion === "false") {
      setReduceMotionState(savedMotion === "true");
    }
    const savedLayoutRaw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (savedLayoutRaw) {
      try {
        setSavedLayout(JSON.parse(savedLayoutRaw) as SavedWorkspaceLayout);
      } catch {
        // Ignore malformed local layout
      }
    }

    const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setSystemPrefersDark(darkMq.matches);
    setSystemReduceMotion(motionMq.matches);

    const onDarkChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    const onMotionChange = (e: MediaQueryListEvent) => setSystemReduceMotion(e.matches);
    darkMq.addEventListener("change", onDarkChange);
    motionMq.addEventListener("change", onMotionChange);
    return () => {
      darkMq.removeEventListener("change", onDarkChange);
      motionMq.removeEventListener("change", onMotionChange);
    };
  }, []);

  const resolvedTheme: "dark" | "light" =
    theme === "system" ? (systemPrefersDark ? "dark" : "light") : theme;

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    root.dataset.density = density;
    root.dataset.reduceMotion = reduceMotion || systemReduceMotion ? "true" : "false";
  }, [resolvedTheme, density, reduceMotion, systemReduceMotion]);

  const refreshSession = useCallback(async () => {
    setAuthLoading(true);
    try {
      const me = await getMe();
      setBackendReachable(true);
      setUser(me.user);
      setProfile(me.profile);
      setPreferences(me.preferences);
      if (me.preferences) {
        if (
          me.preferences.theme === "dark" ||
          me.preferences.theme === "light" ||
          me.preferences.theme === "system"
        ) {
          setThemeState(me.preferences.theme);
          window.localStorage.setItem(THEME_STORAGE_KEY, me.preferences.theme);
        }
        setReduceMotionState(Boolean(me.preferences.reduceMotion));
        window.localStorage.setItem(
          REDUCE_MOTION_STORAGE_KEY,
          String(Boolean(me.preferences.reduceMotion)),
        );
        if (
          me.preferences.workspaceDensity === "compact" ||
          me.preferences.workspaceDensity === "comfortable"
        ) {
          setDensityState(me.preferences.workspaceDensity);
        }
        if (me.preferences.savedLayoutJson) {
          setSavedLayout(me.preferences.savedLayoutJson);
          window.localStorage.setItem(
            LAYOUT_STORAGE_KEY,
            JSON.stringify(me.preferences.savedLayoutJson),
          );
        }
      }
    } catch (err) {
      if (err instanceof GenesisApiError && err.isNetworkError) {
        setBackendReachable(false);
      } else {
        setBackendReachable(true);
      }
      setUser(null);
      setProfile(null);
      setPreferences(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const setTheme = useCallback(
    async (next: ThemePreference) => {
      setThemeState(next);
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
      if (!user) return;
      try {
        const updated = await updatePreferences({ theme: next });
        setPreferences(updated);
      } catch (err) {
        pushToast({
          tone: "warning",
          title: "Theme applied locally",
          description:
            err instanceof Error
              ? err.message
              : "Could not save theme preference to backend.",
        });
      }
    },
    [user, pushToast],
  );

  const setReduceMotion = useCallback(
    async (next: boolean) => {
      setReduceMotionState(next);
      window.localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, String(next));
      if (!user) return;
      try {
        const updated = await updatePreferences({ reduce_motion: next });
        setPreferences(updated);
      } catch (err) {
        pushToast({
          tone: "warning",
          title: "Motion setting applied locally",
          description: err instanceof Error ? err.message : "Failed to save preference.",
        });
      }
    },
    [user, pushToast],
  );

  const setDensity = useCallback(
    async (next: WorkspaceDensity) => {
      setDensityState(next);
      if (!user) return;
      try {
        const updated = await updatePreferences({ workspace_density: next });
        setPreferences(updated);
      } catch (err) {
        pushToast({
          tone: "warning",
          title: "Density applied locally",
          description: err instanceof Error ? err.message : "Failed to save density.",
        });
      }
    },
    [user, pushToast],
  );

  const saveLayout = useCallback(
    async (nextLayout: SavedWorkspaceLayout) => {
      const merged = { ...savedLayout, ...nextLayout };
      setSavedLayout(merged);
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(merged));
      if (!user) return;
      try {
        const updated = await updatePreferences({
          saved_layout_json: merged as Record<string, unknown>,
        });
        setPreferences(updated);
      } catch {
        // Non-blocking layout persistence fallback
      }
    },
    [savedLayout, user],
  );

  const logout = useCallback(async () => {
    try {
      await signOutSession();
    } catch {
      // Clear local session state even if cookie already expired
    }
    setUser(null);
    setProfile(null);
    setPreferences(null);
  }, []);

  const value = useMemo<GenesisContextValue>(
    () => ({
      authLoading,
      authenticated: Boolean(user),
      backendReachable,
      user,
      profile,
      preferences,
      theme,
      resolvedTheme,
      reduceMotion: reduceMotion || systemReduceMotion,
      systemReduceMotion,
      density,
      savedLayout,
      setTheme,
      setReduceMotion,
      setDensity,
      saveLayout,
      refreshSession,
      logout,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      authLoading,
      user,
      backendReachable,
      profile,
      preferences,
      theme,
      resolvedTheme,
      reduceMotion,
      systemReduceMotion,
      density,
      savedLayout,
      setTheme,
      setReduceMotion,
      setDensity,
      saveLayout,
      refreshSession,
      logout,
      toasts,
      pushToast,
      dismissToast,
    ],
  );

  return <GenesisContext.Provider value={value}>{children}</GenesisContext.Provider>;
}

export function useGenesis(): GenesisContextValue {
  const ctx = useContext(GenesisContext);
  if (!ctx) {
    throw new Error("useGenesis must be used within GenesisProvider.");
  }
  return ctx;
}
