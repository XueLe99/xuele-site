"use client";

import { useEffect, useRef } from "react";
import type { StarfieldProps } from "./BackgroundLive";
import { STAR_COLORS, mulberry32, pickColorIndex, startFrameLoop } from "./star-utils";
import { sky, subscribeSky } from "@/lib/sky-store";

/**
 * The homepage starfield: one page-wide Canvas 2D under the section glows.
 *
 * Every star has a depth d (NEAR … 1) and is projected from the screen
 * centre. The camera only moves while a section transition scrubs `sky.z`
 * (motion/SectionBackdrop.tsx); there is no idle drift, only twinkle (each
 * star 0.6 ↔ 1 over its own 3–5s period). Stars that pass the camera
 * respawn at the far end (and the other way round when scrolling back).
 *
 * While the camera moves each star is a radial streak, length = this frame's
 * Δz × 900px (≤18px; <768px: × 450, ≤9px), round caps; still camera = dots.
 * Star colour mixes up to 30% of `sky.tint` and the canvas dips from
 * `sky.base` to 2/3 of it with `sky.warp`.
 *
 * 600 stars (250 below 768px), devicePixelRatio ≤ 1.5, one rAF loop that
 * stops while the tab is hidden. `still` (reduced motion / effects off): no
 * loop — one static frame, redrawn on resize and notifySky().
 */

interface Star {
  x: number; // projected position at depth d: screen = centre + x / d × R
  y: number;
  d: number;
  size: number; // radius at mid depth, CSS px
  color: 0 | 1 | 2;
  omega: number; // twinkle, rad/s
  phase: number;
  pull: number; // act 5 gather amount
}

const NEAR = 0.08;
const SPAN = 1 - NEAR;
/** Stars nearer than this step aside under the hero particles. */
const NEAR_HIDE = 0.35;
const DIM_BRIGHTNESS = 0.4; // act 4
const TINT_MIX = 0.3;
const HERO_LIFT = 0.1;
const NARROW = "(max-width: 767.98px)";

const hexToRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const PALETTE = STAR_COLORS.map(hexToRgb);

/** Place a star uniformly over the screen at depth d. */
function spawn(s: Star, rand: () => number) {
  s.x = (rand() * 2 - 1) * s.d;
  s.y = (rand() * 2 - 1) * s.d;
}

function makeStars(count: number): Star[] {
  const rand = mulberry32(20261129);
  return Array.from({ length: count }, () => {
    const s: Star = {
      x: 0,
      y: 0,
      d: NEAR + rand() * SPAN,
      size: 0.45 + rand() * 0.55,
      color: pickColorIndex(rand()),
      omega: (Math.PI * 2) / (3 + rand() * 2),
      phase: rand() * Math.PI * 2,
      pull: 0.2 + rand() * 0.4,
    };
    spawn(s, rand);
    return s;
  });
}

export default function StarfieldWarp({ onReady, still }: StarfieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let narrow = window.matchMedia(NARROW).matches;
    let stars = makeStars(narrow ? 250 : 600);
    let width = 0;
    let height = 0;
    let time = 0;
    let ready = false;
    let lastZ = sky.z;
    let brightness = 1 - (1 - DIM_BRIGHTNESS) * sky.dim;
    let nearVis = 1 - sky.hero;
    let target: Element | null = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      // The mobile URL bar resizes the viewport while scrolling: ignore height-only jitter.
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === width && Math.abs(h - height) < 120) return false;
      width = w;
      height = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = window.matchMedia(NARROW).matches;
      if (n !== narrow) {
        narrow = n;
        stars = makeStars(narrow ? 250 : 600);
      }
      return true;
    };

    const draw = (dt: number) => {
      time += dt;

      // Camera: move every star by this frame's Δz and recycle what leaves.
      const dz = still ? 0 : sky.z - lastZ;
      lastZ = sky.z;
      if (dz) {
        for (const s of stars) {
          s.d -= dz;
          while (s.d < NEAR) {
            s.d += SPAN;
            spawn(s, Math.random);
          }
          while (s.d > 1) {
            s.d -= SPAN;
            spawn(s, Math.random);
          }
        }
      }
      const streak = Math.min(Math.abs(dz) * (narrow ? 450 : 900), narrow ? 9 : 18);
      const back = dz < 0 ? -1 : 1;

      // Smoothed scene state (exact in the static frame).
      const k = still ? 1 : Math.min(1, dt * 6);
      brightness += (1 - (1 - DIM_BRIGHTNESS) * sky.dim - brightness) * k;
      nearVis += (1 - sky.hero - nearVis) * k;
      const opacity = sky.base * (1 - sky.warp / 3) * brightness;

      // Colours: the 3 star colours mixed toward the next section's glow.
      const mix = TINT_MIX * sky.warp;
      const tint = hexToRgb(sky.tint);
      const colors = PALETTE.map(
        (c) =>
          `rgb(${c.map((v, i) => Math.round(v + (tint[i] - v) * mix)).join(" ")})`,
      );

      // Act 5: where the contact button is right now.
      let tx = 0;
      let ty = 0;
      const gather = sky.gather;
      if (gather > 0.001) {
        if (!target?.isConnected) target = document.querySelector("[data-contact-target]");
        const rect = target?.getBoundingClientRect();
        if (rect) {
          tx = rect.left + rect.width / 2;
          ty = rect.top + rect.height / 2;
        }
      }
      const pullOn = gather > 0.001 && target;

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.max(width, height) / 2;
      const lift = sky.heroScroll * HERO_LIFT;
      const pad = 24;

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";
      for (const s of stars) {
        const near = s.d < NEAR_HIDE ? nearVis : 1;
        if (near < 0.01) continue;
        let sx = cx + (s.x / s.d) * radius;
        let sy = cy + (s.y / s.d) * radius;
        if (sx < -pad || sx > width + pad || sy < -pad || sy > height + pad) continue;
        // Hero parallax: nearer stars rise faster and wrap around.
        if (lift) {
          const span = height + pad * 2;
          sy = ((((sy - lift * (1 - s.d) + pad) % span) + span) % span) - pad;
        }
        if (pullOn) {
          const p = gather * s.pull;
          sx += (tx - sx) * p;
          sy += (ty - sy) * p;
        }
        const twinkle = 0.8 + 0.2 * Math.sin(time * s.omega + s.phase); // 0.6–1.0
        const depthLight = 0.35 + 0.65 * (1 - s.d);
        const r = s.size * (0.6 + 1.2 * (1 - s.d));
        ctx.globalAlpha = opacity * twinkle * depthLight * near;
        const color = colors[s.color];

        if (streak > 0.5) {
          let ux = sx - cx;
          let uy = sy - cy;
          const len = Math.hypot(ux, uy) || 1;
          ux /= len;
          uy /= len;
          ctx.strokeStyle = color;
          ctx.lineWidth = r * 2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - ux * streak * back, sy - uy * streak * back);
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      if (!ready) {
        ready = true;
        onReadyRef.current();
      }
    };

    resize();

    if (still) {
      draw(0);
      const onResize = () => {
        if (resize()) draw(0);
      };
      const unsubscribe = subscribeSky(() => draw(0));
      window.addEventListener("resize", onResize);
      return () => {
        unsubscribe();
        window.removeEventListener("resize", onResize);
      };
    }

    window.addEventListener("resize", resize);
    const stop = startFrameLoop(draw);
    return () => {
      stop();
      window.removeEventListener("resize", resize);
    };
  }, [still]);

  return <canvas ref={canvasRef} className="absolute inset-0 size-full" />;
}
