"use client";

import { useEffect, useRef } from "react";
import type { StarfieldProps } from "./BackgroundLive";
import { mulberry32, startFrameLoop } from "./star-utils";
import { SECTION_LOOKS } from "@/lib/section-looks";
import { sky, subscribeSky } from "@/lib/sky-store";

/**
 * Light-mode homepage sky: flying through clouds. Same scroll store as the
 * night starfield (sky.z / warp / tint / dim / gather / hero / heroScroll).
 *
 * Motes are gold dust (200, 80 below 768px), #E8C56B, 2–3px, twinkling
 * 0.15–0.6 on the starfield's 3–5s rhythm. While sky.warp is up they stretch
 * into streaks of at most 12px. Clouds (40, 20 below 768px) are cumulus
 * puffs, 60–240px by depth, about 2.2–2.5× as wide as they are tall, and
 * only drift at rest; during a warp
 * the near ones scale up, fade and leave through the edges. A flock of 3–5 birds
 * crosses on each section transition (scrolling down → they fly upward) and
 * is absent otherwise. The contact transition sends that flock to
 * `[data-contact-target]`, fading out as it arrives.
 *
 * sky.tint mixes into motes and clouds, at most 20%. sky.dim (lab preview)
 * is overcast. sky.gather eases the motes into a 120px disc in about 1.2s.
 * The page background (CSS `--sky-warp` on `.bg-root`) shifts #F6F5F1 → #EEF1F2
 * at the warp peak.
 *
 * devicePixelRatio ≤ 1.5. The loop pauses while the tab is hidden.
 * `still` (reduced motion / effects off): one static frame, no birds, no loop.
 */

interface Mote {
  x: number;
  y: number;
  d: number;
  diam: number;
  omega: number;
  phase: number;
  gatherAngle: number;
  gatherDist: number;
}

/** Side puff. x/y are fractions of the main diameter; y is downward. s is a fraction of the main diameter. */
interface Lobe {
  x: number;
  y: number;
  s: number;
}

interface CloudSprite {
  canvas: HTMLCanvasElement;
  /** Main-circle centre inside the sprite, CSS px. */
  ax: number;
  ay: number;
  cssW: number;
  cssH: number;
  diameter: number;
  dpr: number;
}

interface Cloud {
  x: number;
  y: number;
  d: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  phase: number;
  lobes: Lobe[];
  /** Finished cloud is this many times as wide as it is tall (2.2–2.5). */
  aspect: number;
  sprite: CloudSprite | null;
  spriteFar: CloudSprite | null;
  /** Diameter the cached sprites were painted for. */
  builtFor: number;
  builtDpr: number;
}

interface Bird {
  lag: number;
  lane: number;
  trail: number;
  flap: number;
}

interface Flock {
  birds: Bird[];
  /** +1 flies toward the right. */
  dirX: number;
  /** -1 flies up the screen (user scrolling down). */
  dirY: number;
  toButton: boolean;
  born: number;
  duration: number;
  /** 0–1 fade used when a crossing is cut short. */
  out: number;
}

const NEAR = 0.08;
const SPAN = 1 - NEAR;
const NEAR_HIDE = 0.35;
const HERO_LIFT = 0.1;
const TINT_MIX = 0.2;
const STREAK_MAX = 12;
const GATHER_RADIUS = 120;
/** Time for a full 0→1 gather to cover ~98% of the distance (ease-out). */
const GATHER_TAU = 1.2 / 3.91;
const NARROW = "(max-width: 767.98px)";
const MOTE = [0xe8, 0xc5, 0x6b] as const;
const CONTACT_TINT = (SECTION_LOOKS.find((s) => s.id === "act-5")?.color ?? "#A78BFA").toLowerCase();

type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  if (!Number.isFinite(n) || hex.length < 7) return [255, 255, 255];
  return [n >> 16, (n >> 8) & 255, n & 255];
};

const mixRgb = (a: readonly [number, number, number], b: Rgb, t: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

const CLOUD_REST_ALPHA = 0.85;
const CLOUD_OVERCAST_ALPHA = 0.9;
const SHADOW_BLUR = 12;
const FAR_BLUR = 2;
/** Depth past this draws the extra-soft sprite. */
const FAR_DEPTH = 0.5;
const TEXT_COLUMN = 860;
const COLUMN_ALPHA = 0.6;

/**
 * Two side puffs under the main circle. One side sits 40–60% of the diameter
 * out and is 0.55–0.7×; the other sits 30–50% out and is 0.65–0.8×. Both drop
 * 10–25% of the main height so the top stays round.
 */
function makeLobes(rand: () => number): Lobe[] {
  const wideOnLeft = rand() < 0.5;
  const wide = { offset: 0.4 + rand() * 0.2, s: 0.55 + rand() * 0.15, y: 0.1 + rand() * 0.15 };
  const narrow = { offset: 0.3 + rand() * 0.2, s: 0.65 + rand() * 0.15, y: 0.1 + rand() * 0.15 };
  const left = wideOnLeft ? wide : narrow;
  const right = wideOnLeft ? narrow : wide;
  return [
    { x: -left.offset, y: left.y, s: left.s },
    { x: right.offset, y: right.y, s: right.s },
  ];
}

interface Puff {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

/**
 * One cloud, painted once. The #E8E2D4 shadow is the only layer blurred by
 * 12px. White circles are sharp (far clouds: those circles alone get 2px).
 * ctx.filter runs here only, never on the frame loop.
 *
 * White stops are stored at full coverage. Blitting at 0.85 (0.9 while
 * overcast) is rgba(255,255,255,.85) from 0% through 45%, transparent at 70%.
 * The shadow is stored a little stronger so that same blit leaves it at 0.25.
 */
function renderCloudSprite(
  lobes: Lobe[],
  diameter: number,
  dpr: number,
  far: boolean,
  aspect: number,
): CloudSprite {
  const radius = diameter / 2;
  const circles: Puff[] = [{ x: 0, y: 0, rx: radius, ry: radius }];
  for (const lobe of lobes) {
    circles.push({
      x: lobe.x * diameter,
      y: lobe.y * diameter,
      rx: lobe.s * radius,
      ry: lobe.s * radius,
    });
  }
  // Flat base: 1.8× wide, 0.5× tall, bottom aligned with the lowest puff so the dips fill in.
  let baseLine = radius;
  for (const puff of circles) baseLine = Math.max(baseLine, puff.y + puff.ry);
  const ellipse: Puff = {
    x: 0,
    y: baseLine - diameter * 0.25,
    rx: diameter * 0.9,
    ry: diameter * 0.25,
  };
  const parts = [...circles, ellipse];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const puff of parts) {
    minX = Math.min(minX, puff.x - puff.rx);
    maxX = Math.max(maxX, puff.x + puff.rx);
    minY = Math.min(minY, puff.y - puff.ry);
    maxY = Math.max(maxY, puff.y + puff.ry);
  }
  const ratio = (maxX - minX) / Math.max(1, maxY - minY);
  const scaleX = aspect / ratio;
  for (const puff of parts) {
    puff.x *= scaleX;
    puff.rx *= scaleX;
  }
  const drop = diameter * 0.08;
  minX = Infinity;
  maxX = -Infinity;
  minY = Infinity;
  maxY = -Infinity;
  for (const puff of parts) {
    minX = Math.min(minX, puff.x - puff.rx);
    maxX = Math.max(maxX, puff.x + puff.rx);
    minY = Math.min(minY, puff.y - puff.ry);
    maxY = Math.max(maxY, puff.y + puff.ry + drop);
  }
  const pad = 48;
  const cssW = Math.ceil(maxX - minX + pad * 2);
  const cssH = Math.ceil(maxY - minY + pad * 2);
  const ax = pad - minX;
  const ay = pad - minY;

  const make = () => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const g = canvas.getContext("2d");
    if (!g) throw new Error("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { canvas, g };
  };

  const paintBlob = (g: CanvasRenderingContext2D, puff: Puff, dy: number, solid: string | null) => {
    g.save();
    g.translate(ax + puff.x, ay + puff.y + dy);
    g.scale(puff.rx, puff.ry);
    if (solid) {
      g.fillStyle = solid;
    } else {
      const fill = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      fill.addColorStop(0, "rgba(255,255,255,1)");
      fill.addColorStop(0.45, "rgba(255,255,255,1)");
      fill.addColorStop(0.7, "rgba(255,255,255,0)");
      fill.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = fill;
    }
    g.beginPath();
    g.arc(0, 0, 1, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };

  const paintWhite = (g: CanvasRenderingContext2D) => {
    g.filter = "none";
    for (const puff of parts) paintBlob(g, puff, 0, null);
  };

  const shadow = make();
  shadow.g.filter = "none";
  const shadowInk = `rgba(232,226,212,${0.25 / CLOUD_REST_ALPHA})`;
  for (const puff of parts) paintBlob(shadow.g, puff, drop, shadowInk);
  const shadowSoft = make();
  shadowSoft.g.filter = `blur(${SHADOW_BLUR}px)`;
  shadowSoft.g.drawImage(shadow.canvas, 0, 0, cssW, cssH);
  shadowSoft.g.filter = "none";

  const whites = make();
  paintWhite(whites.g);
  let whiteCanvas = whites.canvas;
  if (far) {
    const soft = make();
    soft.g.filter = `blur(${FAR_BLUR}px)`;
    soft.g.drawImage(whites.canvas, 0, 0, cssW, cssH);
    soft.g.filter = "none";
    whiteCanvas = soft.canvas;
  }

  const body = make();
  body.g.filter = "none";
  body.g.drawImage(shadowSoft.canvas, 0, 0, cssW, cssH);
  body.g.drawImage(whiteCanvas, 0, 0, cssW, cssH);

  return { canvas: body.canvas, ax, ay, cssW, cssH, diameter, dpr };
}

function snapDiameter(px: number) {
  const step = 24;
  return Math.max(step, Math.min(360, Math.round(px / step) * step));
}

function spawnMote(m: Mote, rand: () => number) {
  m.x = (rand() * 2 - 1) * m.d;
  m.y = (rand() * 2 - 1) * m.d;
}

function makeMotes(count: number): Mote[] {
  const rand = mulberry32(20261214);
  return Array.from({ length: count }, () => {
    const m: Mote = {
      x: 0,
      y: 0,
      d: NEAR + rand() * SPAN,
      diam: rand() < 0.55 ? 2 : 3,
      omega: (Math.PI * 2) / (3 + rand() * 2),
      phase: rand() * Math.PI * 2,
      gatherAngle: rand() * Math.PI * 2,
      gatherDist: Math.sqrt(rand()) * GATHER_RADIUS,
    };
    spawnMote(m, rand);
    return m;
  });
}

/** Far-biased depth so the resting sky stays open; size is 240px near → 60px far. */
function placeCloud(c: Cloud, rand: () => number) {
  c.d = NEAR + Math.sqrt(rand()) * SPAN;
  c.x = (rand() * 2 - 1) * c.d;
  c.y = (rand() * 2 - 1) * c.d;
  c.ox = 0;
  c.oy = 0;
}

function makeClouds(count: number): Cloud[] {
  const rand = mulberry32(20261215);
  return Array.from({ length: count }, () => {
    const c: Cloud = {
      x: 0,
      y: 0,
      d: 1,
      ox: 0,
      oy: 0,
      vx: (rand() < 0.5 ? -1 : 1) * (8 + rand() * 10),
      vy: (rand() * 2 - 1) * 3,
      phase: rand() * Math.PI * 2,
      lobes: makeLobes(rand),
      aspect: 2.2 + rand() * 0.3,
      sprite: null,
      spriteFar: null,
      builtFor: 0,
      builtDpr: 0,
    };
    placeCloud(c, rand);
    return c;
  });
}

function makeFlock(time: number, dirX: number, dirY: number, toButton: boolean): Flock {
  const count = 3 + Math.floor(Math.random() * 3);
  const birds: Bird[] = [];
  for (let i = 0; i < count; i++) {
    const rank = Math.ceil(i / 2);
    const side = i === 0 ? 0 : i % 2 === 0 ? 1 : -1;
    birds.push({
      lag: rank * 0.18,
      lane: side * (16 + rank * 12),
      trail: rank * 12,
      flap: Math.random() * 0.7,
    });
  }
  return {
    birds,
    dirX,
    dirY,
    toButton,
    born: time,
    duration: toButton ? 1.8 : 2.6,
    out: 0,
  };
}

/** Wing flap, 0.7s ease-in-out: scaleY 1 ↔ 0.55, same as the hero chevrons. */
function flapScale(time: number, phase: number) {
  const cos = Math.cos(((time + phase) / 0.7) * Math.PI * 2);
  return 0.55 + 0.45 * (0.5 + 0.5 * cos);
}

function drawChevron(ctx: CanvasRenderingContext2D, x: number, y: number, scaleY: number, alpha: number) {
  if (alpha < 0.02) return;
  ctx.save();
  ctx.translate(x, y + 2.8);
  ctx.scale(1, scaleY);
  ctx.translate(0, -2.8);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#5E574B";
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  // Hero mark: M1.25 4.75 L11 10.25 L20.75 4.75 in a 22×14 box, centred.
  ctx.moveTo(-9.75, -2.25);
  ctx.lineTo(0, 3.25);
  ctx.lineTo(9.75, -2.25);
  ctx.stroke();
  ctx.restore();
}

export default function DayWarp({ onReady, still }: StarfieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const root = canvas.closest(".bg-root");
    let shiftCss = "";
    const setShift = (warp: number) => {
      if (!(root instanceof HTMLElement)) return;
      const next = warp.toFixed(3);
      if (next === shiftCss) return;
      shiftCss = next;
      root.style.setProperty("--sky-warp", next);
    };

    let narrow = window.matchMedia(NARROW).matches;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let motes = makeMotes(narrow ? 80 : 200);
    let clouds = makeClouds(narrow ? 20 : 40);
    const tintScratch = document.createElement("canvas");
    const tintCtx = tintScratch.getContext("2d");
    let width = 0;
    let height = 0;
    let time = 0;
    let ready = false;
    let lastZ = sky.z;
    let scrollDir = 1;
    let streakBack = 1;
    let fromRight = false;
    let armed = true;
    let flock: Flock | null = null;
    let dimShown = sky.dim;
    let gatherShown = sky.gather;
    let nearVis = 1 - sky.hero;
    let target: Element | null = null;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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
        motes = makeMotes(narrow ? 80 : 200);
        clouds = makeClouds(narrow ? 20 : 40);
      }
      return true;
    };

    const draw = (dt: number) => {
      time += dt;

      const dz = still ? 0 : sky.z - lastZ;
      lastZ = sky.z;
      if (dz > 0.00005) {
        scrollDir = 1;
        streakBack = 1;
      } else if (dz < -0.00005) {
        scrollDir = -1;
        streakBack = -1;
      }

      if (dz) {
        for (const m of motes) {
          m.d -= dz;
          while (m.d < NEAR) {
            m.d += SPAN;
            spawnMote(m, Math.random);
          }
          while (m.d > 1) {
            m.d -= SPAN;
            spawnMote(m, Math.random);
          }
        }
        for (const c of clouds) {
          c.d -= dz;
          while (c.d < NEAR) {
            c.d += SPAN;
            placeCloud(c, Math.random);
          }
          while (c.d > 1) {
            c.d -= SPAN;
            placeCloud(c, Math.random);
          }
        }
      }

      if (still) {
        dimShown = sky.dim;
        gatherShown = sky.gather;
        nearVis = 1 - sky.hero;
      } else {
        const k = Math.min(1, dt * 6);
        dimShown += (sky.dim - dimShown) * k;
        gatherShown += (sky.gather - gatherShown) * (1 - Math.exp(-dt / GATHER_TAU));
        nearVis += (1 - sky.hero - nearVis) * k;
        for (const c of clouds) {
          c.ox += c.vx * dt;
          c.oy += (c.vy + Math.sin(time * 0.15 + c.phase) * 2) * dt;
        }
      }

      const tint = hexToRgb(sky.tint);
      const mix = TINT_MIX * sky.warp;
      const moteRgb = mixRgb(MOTE, tint, mix);
      const moteColor = `rgb(${moteRgb[0]} ${moteRgb[1]} ${moteRgb[2]})`;
      const dimFactor = 1 - 0.7 * dimShown;
      const streak = (Math.max(Math.min(Math.abs(dz) * 700, STREAK_MAX), sky.warp * STREAK_MAX) * (1 - gatherShown));

      setShift(still ? 0 : sky.warp);

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.max(width, height) / 2;
      const lift = sky.heroScroll * HERO_LIFT;

      ctx.clearRect(0, 0, width, height);

      // Content column: x 0–860px of `.container-site`. Clouds in that band
      // are quieter so they don't sit under the words.
      const column = document.querySelector("#main .container-site");
      let columnLeft = (width - Math.min(1152, width)) / 2;
      let columnRight = columnLeft + Math.min(TEXT_COLUMN, Math.min(1152, width));
      if (column) {
        const box = column.getBoundingClientRect();
        columnLeft = box.left;
        columnRight = box.left + Math.min(TEXT_COLUMN, box.width);
      }

      // Far clouds first so nearer ones pass in front.
      const order = clouds.slice().sort((a, b) => b.d - a.d);
      for (const c of order) {
        const depthT = (c.d - NEAR) / SPAN;
        const nearness = 1 - depthT;
        const pass = (still ? 0 : sky.warp) * nearness;
        const scale = 1 + pass * 1.85;
        const fade = 1 - Math.min(0.94, pass * 1.05);
        const overcast = CLOUD_REST_ALPHA + (CLOUD_OVERCAST_ALPHA - CLOUD_REST_ALPHA) * dimShown;
        let alpha = overcast * fade;
        if (alpha < 0.03) continue;

        let sx = cx + (c.x / c.d) * radius + c.ox;
        let sy = cy + (c.y / c.d) * radius + c.oy;
        const display = (60 + nearness * 180) * scale;
        const reach = display * 1.25;

        // Wrap the resting drift only. Hero parallax is applied after, so a
        // scroll through the hero does not get baked into the cloud's offset.
        if (sky.warp < 0.08) {
          const pad = reach + 24;
          if (sx < -pad) {
            c.ox += width + pad * 2;
            sx += width + pad * 2;
          } else if (sx > width + pad) {
            c.ox -= width + pad * 2;
            sx -= width + pad * 2;
          }
          if (sy < -pad) {
            c.oy += height + pad * 2;
            sy += height + pad * 2;
          } else if (sy > height + pad) {
            c.oy -= height + pad * 2;
            sy -= height + pad * 2;
          }
        }
        if (lift) sy -= sky.heroScroll * 0.04 * nearness;
        if (sx < -reach * 2 || sx > width + reach * 2 || sy < -reach * 2 || sy > height + reach * 2) continue;
        if (sx + reach > columnLeft && sx - reach < columnRight) alpha *= COLUMN_ALPHA;

        const built = snapDiameter(display);
        if (c.builtFor !== built || c.builtDpr !== dpr) {
          c.sprite = null;
          c.spriteFar = null;
          c.builtFor = built;
          c.builtDpr = dpr;
        }
        const far = depthT >= FAR_DEPTH;
        if (far) {
          if (!c.spriteFar) c.spriteFar = renderCloudSprite(c.lobes, built, dpr, true, c.aspect);
        } else if (!c.sprite) {
          c.sprite = renderCloudSprite(c.lobes, built, dpr, false, c.aspect);
        }
        const sprite = far ? c.spriteFar : c.sprite;
        if (!sprite) continue;
        const drawScale = display / sprite.diameter;
        const dw = sprite.cssW * drawScale;
        const dh = sprite.cssH * drawScale;
        const dx = sx - sprite.ax * drawScale;
        const dy = sy - sprite.ay * drawScale;

        ctx.save();
        ctx.globalAlpha = alpha;
        if (mix > 0.02 && tintCtx) {
          const sw = sprite.canvas.width;
          const sh = sprite.canvas.height;
          if (tintScratch.width < sw || tintScratch.height < sh) {
            tintScratch.width = Math.max(tintScratch.width, sw);
            tintScratch.height = Math.max(tintScratch.height, sh);
          }
          tintCtx.setTransform(1, 0, 0, 1, 0, 0);
          tintCtx.clearRect(0, 0, sw, sh);
          tintCtx.drawImage(sprite.canvas, 0, 0);
          tintCtx.globalCompositeOperation = "source-atop";
          tintCtx.fillStyle = `rgba(${tint[0]},${tint[1]},${tint[2]},${mix})`;
          tintCtx.fillRect(0, 0, sw, sh);
          tintCtx.globalCompositeOperation = "source-over";
          ctx.drawImage(tintScratch, 0, 0, sw, sh, dx, dy, dw, dh);
        } else {
          ctx.drawImage(sprite.canvas, dx, dy, dw, dh);
        }
        ctx.restore();
      }

      let tx = 0;
      let ty = 0;
      const gathering = gatherShown > 0.001;
      if (gathering || (flock?.toButton ?? false)) {
        if (!target?.isConnected) target = document.querySelector("[data-contact-target]");
        const rect = target?.getBoundingClientRect();
        if (rect && rect.width > 0) {
          tx = rect.left + rect.width / 2;
          ty = rect.top + rect.height / 2;
        } else if (gathering) {
          tx = cx;
          ty = cy;
        }
      }
      const pull = Boolean(target) && gathering;

      ctx.fillStyle = moteColor;
      ctx.strokeStyle = moteColor;
      ctx.lineCap = "round";
      const pad = 24;
      for (const m of motes) {
        const near = m.d < NEAR_HIDE ? nearVis : 1;
        if (near < 0.01) continue;
        let sx = cx + (m.x / m.d) * radius;
        let sy = cy + (m.y / m.d) * radius;
        if (lift) {
          const span = height + pad * 2;
          sy = ((((sy - lift * (1 - m.d) + pad) % span) + span) % span) - pad;
        }
        if (pull) {
          const destX = tx + Math.cos(m.gatherAngle) * m.gatherDist;
          const destY = ty + Math.sin(m.gatherAngle) * m.gatherDist;
          sx += (destX - sx) * gatherShown;
          sy += (destY - sy) * gatherShown;
        }
        if (sx < -pad || sx > width + pad || sy < -pad || sy > height + pad) continue;

        const twinkle = 0.375 + 0.225 * Math.sin(time * m.omega + m.phase);
        ctx.globalAlpha = twinkle * dimFactor * near;
        if (streak > 0.6 && !still) {
          let ux = sx - cx;
          let uy = sy - cy;
          const len = Math.hypot(ux, uy) || 1;
          ux /= len;
          uy /= len;
          ctx.lineWidth = m.diam;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - ux * streak * streakBack, sy - uy * streak * streakBack);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, m.diam / 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      if (!still && width > 0) {
        if (sky.warp < 0.05) armed = true;
        if (armed && sky.warp > 0.12 && !flock) {
          armed = false;
          fromRight = !fromRight;
          const dirX = fromRight ? -1 : 1;
          const dirY = scrollDir > 0 ? -1 : 1;
          const toButton = dirY < 0 && sky.tint.toLowerCase() === CONTACT_TINT;
          flock = makeFlock(time, dirX, dirY, toButton && Boolean(target?.isConnected || document.querySelector("[data-contact-target]")));
          if (flock.toButton && !target?.isConnected) {
            target = document.querySelector("[data-contact-target]");
          }
          if (flock.toButton && !target) flock.toButton = false;
        }

        if (flock) {
          const age = time - flock.born;
          if (!flock.toButton && sky.warp < 0.05) flock.out = Math.min(1, flock.out + dt * 4.5);
          const button = flock.toButton && target?.isConnected ? target.getBoundingClientRect() : null;
          const bx = button ? button.left + button.width / 2 : tx;
          const by = button ? button.top + button.height / 2 : ty;

          for (const bird of flock.birds) {
            const raw = (age - bird.lag) / flock.duration;
            if (raw <= 0) continue;
            const p = Math.min(raw, 1);
            let x: number;
            let y: number;
            let fade: number;
            if (flock.toButton && button) {
              const e = 1 - (1 - p) ** 3;
              const x0 = flock.dirX > 0 ? -36 : width + 36;
              const y0 = height * 0.78;
              x = x0 + (bx - x0) * e + bird.lane * (1 - e);
              y = y0 + (by - y0) * e + bird.trail * (1 - e);
              fade = e > 0.68 ? Math.max(0, 1 - (e - 0.68) / 0.32) : Math.min(1, raw * 8);
            } else {
              const x0 = flock.dirX > 0 ? -36 : width + 36;
              const x1 = flock.dirX > 0 ? width + 36 : -36;
              const y0 = flock.dirY < 0 ? height * 0.74 : height * 0.16;
              const y1 = flock.dirY < 0 ? height * 0.16 : height * 0.74;
              x = x0 + (x1 - x0) * p + bird.lane;
              y = y0 + (y1 - y0) * p + (flock.dirY < 0 ? bird.trail : -bird.trail);
              y += Math.sin((age + bird.flap) * 2.4) * 3;
              fade = p > 0.9 ? (1 - p) / 0.1 : Math.min(1, raw * 6);
            }
            fade *= 1 - flock.out;
            drawChevron(ctx, x, y, flapScale(time, bird.flap), 0.75 * fade);
          }

          if (flock.out >= 1 || age > flock.duration + 0.55) flock = null;
        }
      }

      if (dimShown > 0.004) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgba(120,128,140,${0.08 * dimShown})`;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.globalAlpha = 1;

      if (!ready) {
        ready = true;
        onReadyRef.current();
      }
    };

    resize();
    setShift(0);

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
        if (root instanceof HTMLElement) root.style.removeProperty("--sky-warp");
      };
    }

    window.addEventListener("resize", resize);
    const stop = startFrameLoop(draw);
    return () => {
      stop();
      window.removeEventListener("resize", resize);
      if (root instanceof HTMLElement) root.style.removeProperty("--sky-warp");
    };
  }, [still]);

  return <canvas ref={canvasRef} className="absolute inset-0 size-full" />;
}
