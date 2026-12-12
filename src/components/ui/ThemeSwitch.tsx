"use client";

import { useEffect, useRef, useState } from "react";
import { setTheme, useTheme, type Theme } from "@/lib/prefs";
import "./theme-switch.css";

/**
 * Pixel theme switch. Reuses the site theme store (`setTheme` / `<html class>`).
 * Dark: knob left, moon. Light: knob right, sun. On toggle the glyph breaks
 * into 2px squares, scatters, and reassembles as the other glyph.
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
const SCATTER_MS = 120;
const ASSEMBLE_MS = 160;
const TOTAL_MS = SCATTER_MS + ASSEMBLE_MS;

const KNOB_X: Record<Theme, number> = {
  dark: INSET,
  light: TRACK_W - KNOB - INSET,
};

/** Crescent opening to the right, 21 cells. */
const MOON: readonly (readonly [number, number])[] = [
  [2, 0], [3, 0], [4, 0],
  [1, 1], [2, 1], [3, 1],
  [0, 2], [1, 2], [2, 2],
  [0, 3], [1, 3], [2, 3],
  [0, 4], [1, 4], [2, 4],
  [1, 5], [2, 5], [3, 5],
  [2, 6], [3, 6], [4, 6],
];

/** Sun with cardinal and diagonal rays, 21 cells. */
const SUN: readonly (readonly [number, number])[] = [
  [3, 0],
  [1, 1], [3, 1], [5, 1],
  [2, 2], [3, 2], [4, 2],
  [0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3],
  [2, 4], [3, 4], [4, 4],
  [1, 5], [3, 5], [5, 5],
  [3, 6],
];

const GLYPH: Record<Theme, readonly (readonly [number, number])[]> = {
  dark: MOON,
  light: SUN,
};

type Pt = { x: number; y: number };

type Particle = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  appear: boolean;
  vanish: boolean;
};

function readTheme(): Theme {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

function iconOrigin(theme: Theme): Pt {
  return {
    x: KNOB_X[theme] + (KNOB - ICON) / 2,
    y: INSET + (KNOB - ICON) / 2,
  };
}

function glyphPixels(theme: Theme): Pt[] {
  const o = iconOrigin(theme);
  return GLYPH[theme].map(([col, row]) => ({
    x: o.x + col * CELL,
    y: o.y + row * CELL,
  }));
}

function iconCenter(theme: Theme): Pt {
  const o = iconOrigin(theme);
  return { x: o.x + ICON / 2, y: o.y + ICON / 2 };
}

function scatterTo(p: Pt, center: Pt): Pt {
  let dx = p.x + CELL / 2 - center.x;
  let dy = p.y + CELL / 2 - center.y;
  let len = Math.hypot(dx, dy);
  if (len < 0.5) {
    const angle = Math.random() * Math.PI * 2;
    dx = Math.cos(angle);
    dy = Math.sin(angle);
    len = 1;
  }
  const dist = 4 + Math.random() * 2;
  return {
    x: p.x + (dx / len) * dist,
    y: p.y + (dy / len) * dist,
  };
}

function buildParticles(from: Theme, to: Theme): Particle[] {
  const src = glyphPixels(from);
  const dst = glyphPixels(to);
  const srcCenter = iconCenter(from);
  const scattered = src.map((p) => ({ ...p, ...scatterTo(p, srcCenter) }));
  const pairs: { si: number; di: number; d: number }[] = [];
  for (let si = 0; si < scattered.length; si++) {
    for (let di = 0; di < dst.length; di++) {
      const dx = scattered[si].x - dst[di].x;
      const dy = scattered[si].y - dst[di].y;
      pairs.push({ si, di, d: dx * dx + dy * dy });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const srcUsed = new Array<boolean>(scattered.length).fill(false);
  const dstUsed = new Array<boolean>(dst.length).fill(false);
  const match = new Array<number>(scattered.length).fill(-1);
  for (const pair of pairs) {
    if (srcUsed[pair.si] || dstUsed[pair.di]) continue;
    srcUsed[pair.si] = true;
    dstUsed[pair.di] = true;
    match[pair.si] = pair.di;
    if (srcUsed.every(Boolean) || dstUsed.every(Boolean)) break;
  }

  const particles: Particle[] = scattered.map((p, si) => {
    const di = match[si];
    if (di >= 0) {
      return {
        x0: src[si].x,
        y0: src[si].y,
        x1: p.x,
        y1: p.y,
        x2: dst[di].x,
        y2: dst[di].y,
        appear: false,
        vanish: false,
      };
    }
    return {
      x0: src[si].x,
      y0: src[si].y,
      x1: p.x,
      y1: p.y,
      x2: p.x,
      y2: p.y,
      appear: false,
      vanish: true,
    };
  });

  const dstCenter = iconCenter(to);
  for (let di = 0; di < dst.length; di++) {
    if (dstUsed[di]) continue;
    const blown = scatterTo(dst[di], dstCenter);
    particles.push({
      x0: blown.x,
      y0: blown.y,
      x1: blown.x,
      y1: blown.y,
      x2: dst[di].x,
      y2: dst[di].y,
      appear: true,
      vanish: false,
    });
  }
  return particles;
}

function parseColor(input: string): [number, number, number] {
  const value = input.trim();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
    return [
      parseInt(full.slice(0, 2), 16),
      parseInt(full.slice(2, 4), 16),
      parseInt(full.slice(4, 6), 16),
    ];
  }
  const channels = value.match(/[\d.]+/g);
  if (!channels || channels.length < 3) return [230, 233, 242];
  return [Number(channels[0]), Number(channels[1]), Number(channels[2])];
}

function rgb(channels: [number, number, number]): string {
  return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
}

function mixColor(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): string {
  return rgb([
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ]);
}

function easeOut(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - (1 - x) * (1 - x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function setupCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(VIEW_W * dpr);
  canvas.height = Math.round(VIEW_H * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  particles: Particle[],
  elapsed: number,
  from: [number, number, number],
  to: [number, number, number],
) {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  const assembling = elapsed >= SCATTER_MS;
  const scatterT = easeOut(elapsed / SCATTER_MS);
  const assembleT = easeOut((elapsed - SCATTER_MS) / ASSEMBLE_MS);
  for (const p of particles) {
    if (!assembling && p.appear) continue;
    const t = assembling ? assembleT : scatterT;
    const x = assembling ? lerp(p.x1, p.x2, t) : lerp(p.x0, p.x1, t);
    const y = assembling ? lerp(p.y1, p.y2, t) : lerp(p.y0, p.y1, t);
    let alpha = 1;
    if (assembling && p.vanish) alpha = 1 - t;
    else if (assembling && p.appear) alpha = t;
    if (alpha <= 0.01) continue;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = assembling ? mixColor(from, to, t) : rgb(from);
    ctx.fillRect(Math.round(x + PAD), Math.round(y + PAD), CELL, CELL);
  }
  ctx.globalAlpha = 1;
}

function glyphColor(button: HTMLElement, theme: Theme): [number, number, number] {
  const raw = getComputedStyle(button)
    .getPropertyValue(theme === "dark" ? "--switch-moon" : "--switch-sun")
    .trim();
  return parseColor(raw || (theme === "dark" ? "#e6e9f2" : "#c4922a"));
}

/** Draws the scatter → reassemble flight. Returns a cancel function. */
function playParticles(
  canvas: HTMLCanvasElement,
  button: HTMLElement,
  from: Theme,
  to: Theme,
  onDone: () => void,
): () => void {
  const ctx = setupCanvas(canvas);
  if (!ctx) {
    onDone();
    return () => {};
  }
  const particles = buildParticles(from, to);
  const fromColor = glyphColor(button, from);
  const toColor = glyphColor(button, to);
  const t0 = performance.now();
  let raf = 0;
  let dead = false;
  const frame = (now: number) => {
    if (dead) return;
    const elapsed = now - t0;
    drawParticles(ctx, particles, Math.min(elapsed, TOTAL_MS), fromColor, toColor);
    if (elapsed >= TOTAL_MS) {
      onDone();
      return;
    }
    raf = requestAnimationFrame(frame);
  };
  drawParticles(ctx, particles, 0, fromColor, toColor);
  raf = requestAnimationFrame(frame);
  return () => {
    dead = true;
    cancelAnimationFrame(raf);
  };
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
        <rect
          key={`${col}-${row}`}
          x={col * CELL}
          y={row * CELL}
          width={CELL}
          height={CELL}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

export function ThemeSwitch({
  label,
  title,
  className,
}: {
  /** Accessible name. Checked state is dark theme (knob on the left). */
  label: string;
  title?: string;
  className?: string;
}) {
  const theme = useTheme();
  const [animating, setAnimating] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (animating) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, [animating]);

  const toggle = () => {
    const from = readTheme();
    const to: Theme = from === "dark" ? "light" : "dark";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    cancelRef.current?.();
    cancelRef.current = null;

    if (reduced) {
      buttonRef.current?.classList.remove("is-animating");
      setAnimating(false);
      setTheme(to);
      return;
    }

    const button = buttonRef.current;
    const canvas = canvasRef.current;
    button?.classList.add("is-animating");
    setAnimating(true);
    if (button && canvas) {
      cancelRef.current = playParticles(canvas, button, from, to, () => {
        cancelRef.current = null;
        if (mounted.current) setAnimating(false);
      });
    }
    setTheme(to);
  };

  const classes = ["theme-switch", animating ? "is-animating" : "", className]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      ref={buttonRef}
      type="button"
      className={classes}
      role="switch"
      aria-checked={theme === "dark"}
      aria-label={label}
      title={title}
      onClick={toggle}
    >
      <span className="theme-switch-knob">
        <PixelGlyph cells={MOON} className="theme-switch-icon theme-switch-icon--moon" />
        <PixelGlyph cells={SUN} className="theme-switch-icon theme-switch-icon--sun" />
      </span>
      <canvas ref={canvasRef} className="theme-switch-particles" aria-hidden="true" />
    </button>
  );
}
