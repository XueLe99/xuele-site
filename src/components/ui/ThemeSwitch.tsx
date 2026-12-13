"use client";

import { useEffect, useRef, useState } from "react";
import { setTheme, syncProgressInk, themeTransition, useTheme, type Theme } from "@/lib/prefs";
import "./theme-switch.css";

/**
 * Draggable theme switch. Progress lives in `--tp` on <html> (0 night, 1 day).
 * The .light / .dark class and localStorage update only after a snap or click
 * animation arrives. Pixel squares scatter by sin(πp) while p is in between.
 */

const CELL = 2;
const GRID = 7;
const ICON = GRID * CELL;
const KNOB = 28;
const INSET = 2;
const TRACK_W = 64;
const PAD = 8;
const VIEW_W = TRACK_W + PAD * 2;
const VIEW_H = 32 + PAD * 2;
const TRAVEL = TRACK_W - KNOB - INSET * 2;
const CLICK_SLOP = 4;
const SNAP_MS = 240;
const CLICK_MS = 450;

const MOON: readonly (readonly [number, number])[] = [
  [2, 0], [3, 0], [4, 0],
  [1, 1], [2, 1], [3, 1],
  [0, 2], [1, 2], [2, 2],
  [0, 3], [1, 3], [2, 3],
  [0, 4], [1, 4], [2, 4],
  [1, 5], [2, 5], [3, 5],
  [2, 6], [3, 6], [4, 6],
];

const SUN: readonly (readonly [number, number])[] = [
  [3, 0],
  [1, 1], [3, 1], [5, 1],
  [2, 2], [3, 2], [4, 2],
  [0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3],
  [2, 4], [3, 4], [4, 4],
  [1, 5], [3, 5], [5, 5],
  [3, 6],
];

type Dot = {
  x: number;
  y: number;
  ox: number;
  oy: number;
  dist: number;
  moon: boolean;
};

function clamp01(n: number) {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function readTp(): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--tp");
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? clamp01(n) : 0;
}

function dotsFor(
  cells: readonly (readonly [number, number])[],
  knobX: number,
  moon: boolean,
): Dot[] {
  const originX = knobX + (KNOB - ICON) / 2;
  const originY = INSET + (KNOB - ICON) / 2;
  const cx = originX + ICON / 2;
  const cy = originY + ICON / 2;
  return cells.map(([col, row]) => {
    const x = originX + col * CELL;
    const y = originY + row * CELL;
    let dx = x + CELL / 2 - cx;
    let dy = y + CELL / 2 - cy;
    let len = Math.hypot(dx, dy);
    if (len < 0.5) {
      const angle = ((col * 3 + row) % 8) * 0.78;
      dx = Math.cos(angle);
      dy = Math.sin(angle);
      len = 1;
    }
    return { x, y, ox: dx / len, oy: dy / len, dist: 4 + ((col + row) % 3), moon };
  });
}

const DOTS: Dot[] = [
  ...dotsFor(MOON, INSET, true),
  ...dotsFor(SUN, TRACK_W - KNOB - INSET, false),
];

function drawScatter(canvas: HTMLCanvasElement, p: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(VIEW_W * dpr);
  const h = Math.round(VIEW_H * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  const scatter = Math.sin(p * Math.PI);
  for (const dot of DOTS) {
    const alpha = dot.moon ? 1 - p : p;
    if (alpha < 0.02) continue;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = dot.moon ? "#e6e9f2" : "#c4922a";
    ctx.fillRect(
      Math.round(dot.x + dot.ox * dot.dist * scatter + PAD),
      Math.round(dot.y + dot.oy * dot.dist * scatter + PAD),
      CELL,
      CELL,
    );
  }
  ctx.globalAlpha = 1;
}

function PixelGlyph({
  cells,
  className,
}: {
  cells: readonly (readonly [number, number])[];
  className: string;
}) {
  return (
    <svg
      className={className}
      width={ICON}
      height={ICON}
      viewBox={`0 0 ${ICON} ${ICON}`}
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
    >
      {cells.map(([col, row]) => (
        <rect key={`${col}-${row}`} x={col * CELL} y={row * CELL} width={CELL} height={CELL} fill="currentColor" />
      ))}
    </svg>
  );
}

export function ThemeSwitch({
  label,
  title,
  className,
}: {
  /** Accessible name. Checked means the committed theme is dark. */
  label: string;
  title?: string;
  className?: string;
}) {
  const theme = useTheme();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const drag = useRef({
    id: -1,
    x: 0,
    y: 0,
    p: 0,
    moved: 0,
    active: false,
    horizontal: false,
  });
  const suppressClick = useRef(false);
  const raf = useRef(0);
  const endHandler = useRef<((event: TransitionEvent) => void) | null>(null);
  const api = useRef<{
    animateTo: (target: 0 | 1, ms: number) => void;
    toggle: () => void;
    clearAnim: () => void;
  }>({
    animateTo: () => {},
    toggle: () => {},
    clearAnim: () => {},
  });

  const stopLoop = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
  };

  const clearAnim = () => {
    stopLoop();
    const root = document.documentElement;
    if (endHandler.current) {
      root.removeEventListener("transitionend", endHandler.current);
      endHandler.current = null;
    }
  };

  useEffect(() => () => api.current.clearAnim(), []);

  const paint = (p: number) => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion()) return;
    drawScatter(canvas, p);
  };

  const follow = () => {
    const p = readTp();
    syncProgressInk(p, false);
    paint(p);
    raf.current = requestAnimationFrame(follow);
  };

  const commit = (next: Theme) => {
    clearAnim();
    setLive(false);
    setTheme(next);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const animateTo = (target: 0 | 1, ms: number) => {
    clearAnim();
    const current = readTp();
    const committed: 0 | 1 = document.documentElement.classList.contains("light") ? 1 : 0;
    if (Math.abs(current - target) < 0.001 && committed === target) return;
    if (reducedMotion() || ms <= 0) {
      commit(target === 1 ? "light" : "dark");
      return;
    }
    setLive(true);
    const root = document.documentElement;
    root.style.transition = "none";
    root.style.setProperty("--tp", String(readTp()));
    syncProgressInk(readTp(), false);
    void root.offsetWidth;
    root.style.transition = themeTransition(`${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)`);
    root.style.setProperty("--tp", target === 1 ? "1" : "0");
    raf.current = requestAnimationFrame(follow);
    const handler = (event: TransitionEvent) => {
      if (event.propertyName !== "--tp" || event.target !== root) return;
      commit(target === 1 ? "light" : "dark");
    };
    endHandler.current = handler;
    root.addEventListener("transitionend", handler);
    window.setTimeout(() => {
      if (endHandler.current === handler) commit(target === 1 ? "light" : "dark");
    }, ms + 80);
  };

  const toggle = () => {
    const next: 0 | 1 = document.documentElement.classList.contains("light") ? 0 : 1;
    animateTo(next, CLICK_MS);
  };

  useEffect(() => {
    api.current = { animateTo, toggle, clearAnim };
  });

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;

    const move = (event: PointerEvent) => {
      const d = drag.current;
      if (!d.active || event.pointerId !== d.id) return;
      const dx = event.clientX - d.x;
      const dy = event.clientY - d.y;
      d.moved = Math.max(d.moved, Math.hypot(dx, dy));
      if (d.moved < CLICK_SLOP) return;
      if (!d.horizontal) {
        if (Math.abs(dy) > Math.abs(dx)) {
          d.active = false;
          return;
        }
        d.horizontal = true;
        setLive(true);
      }
      if (event.cancelable) event.preventDefault();
      const p = clamp01(d.p + dx / TRAVEL);
      const root = document.documentElement;
      root.style.transition = themeTransition(null);
      root.style.setProperty("--tp", String(p));
      syncProgressInk(p, false);
      if (!reducedMotion()) paint(p);
    };

    const up = (event: PointerEvent) => {
      const d = drag.current;
      if (event.pointerId !== d.id) return;
      const dragged = d.horizontal;
      const moved = d.moved;
      d.active = false;
      d.horizontal = false;
      suppressClick.current = true;
      if (dragged) api.current.animateTo(readTp() > 0.5 ? 1 : 0, SNAP_MS);
      else if (moved < CLICK_SLOP) api.current.toggle();
    };

    button.addEventListener("pointermove", move, { passive: false });
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
    return () => {
      button.removeEventListener("pointermove", move);
      button.removeEventListener("pointerup", up);
      button.removeEventListener("pointercancel", up);
    };
  }, []);

  const classes = ["theme-switch", live ? "is-live" : "", className].filter(Boolean).join(" ");

  return (
    <button
      ref={buttonRef}
      type="button"
      className={classes}
      role="switch"
      aria-checked={theme === "dark"}
      aria-label={label}
      title={title}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        clearAnim();
        const d = drag.current;
        d.id = event.pointerId;
        d.x = event.clientX;
        d.y = event.clientY;
        d.p = readTp();
        d.moved = 0;
        d.active = true;
        d.horizontal = false;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        toggle();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          animateTo(0, CLICK_MS);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          animateTo(1, CLICK_MS);
        }
      }}
    >
      <span className="theme-switch-knob">
        <PixelGlyph cells={MOON} className="theme-switch-icon theme-switch-icon--moon" />
        <PixelGlyph cells={SUN} className="theme-switch-icon theme-switch-icon--sun" />
      </span>
      <canvas ref={canvasRef} className="theme-switch-particles" aria-hidden="true" />
    </button>
  );
}
