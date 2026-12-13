"use client";

import { useSyncExternalStore } from "react";
import { STORAGE, THEME_COLOR } from "@/config";

/**
 * Client-side preference stores (theme + effects). The DOM (<html> class /
 * data-fx, written pre-paint by the no-flash script) is the source of truth;
 * localStorage only persists it. Components subscribe via useSyncExternalStore,
 * so the server render uses the defaults and hydration never mismatches.
 *
 * First visit (no stored theme) follows prefers-color-scheme in the no-flash
 * script. An explicit choice is what gets written to localStorage.
 */

export type Theme = "dark" | "light";

/**
 * Progress where color-mix(in oklab, #070a12, #f6f5f1 p) crosses relative
 * luminance 0.18. Measured in Chrome (p = 0.5073, sRGB 116,118,121, L = 0.1805).
 * Below this, foreground stays light-on-dark; at and above it, dark-on-light.
 */
export const INK_P = 0.5073;

const INK_TRANSITION =
  "--text 120ms ease, --muted 120ms ease, --primary 120ms ease, --accent 120ms ease, --on-primary 120ms ease";

/** Inline transition that keeps the 120ms ink swap and optionally animates --tp. */
export function themeTransition(tp: string | null) {
  return tp ? `--tp ${tp}, ${INK_TRANSITION}` : INK_TRANSITION;
}

export function syncProgressInk(p: number, settled: boolean) {
  const root = document.documentElement;
  const onLight = p >= INK_P;
  root.dataset.ink = onLight ? "on-light" : "on-dark";
  if (settled) root.dataset.settled = onLight ? "light" : "dark";
  else delete root.dataset.settled;
}

const EVENT = "prefs:change";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", syncFromStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", syncFromStorage);
  };
}

function emit() {
  window.dispatchEvent(new Event(EVENT));
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode / storage disabled: the choice lasts for this page only.
  }
}

/* ---------------------------------- theme --------------------------------- */

function readTheme(): Theme {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  /* Snap the progress variable without replaying its transition. The switch
     animates --tp first and only then commits the class. */
  root.style.transition = "none";
  root.style.setProperty("--tp", theme === "light" ? "1" : "0");
  root.classList.toggle("light", theme === "light");
  root.classList.toggle("dark", theme === "dark");
  syncProgressInk(theme === "light" ? 1 : 0, true);
  void root.offsetWidth;
  root.style.transition = "";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLOR[theme]);
}

export function setTheme(theme: Theme) {
  applyTheme(theme);
  store(STORAGE.theme, theme);
  emit();
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, readTheme, () => "dark");
}

/* --------------------------------- effects -------------------------------- */

function readFxOff(): boolean {
  return document.documentElement.dataset.fx === "off";
}

function applyFxOff(off: boolean) {
  if (off) document.documentElement.dataset.fx = "off";
  else delete document.documentElement.dataset.fx;
}

export function setFxOff(off: boolean) {
  applyFxOff(off);
  store(STORAGE.fxOff, off ? "1" : "0");
  emit();
}

export function useFxOffStore(): boolean {
  return useSyncExternalStore(subscribe, readFxOff, () => false);
}

/* ------------------------- cross-tab synchronisation ----------------------- */

function syncFromStorage(event: StorageEvent) {
  if (event.key === STORAGE.theme) {
    applyTheme(event.newValue === "light" ? "light" : "dark");
    emit();
  } else if (event.key === STORAGE.fxOff) {
    applyFxOff(event.newValue === "1");
    emit();
  }
}
