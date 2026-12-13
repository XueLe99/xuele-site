"use client";

import { useEffect, useState, type ComponentType, type CSSProperties } from "react";
import { useFx } from "@/components/fx/FxProvider";
import { usePathname } from "@/i18n/navigation";
import { afterLoadIdle } from "@/lib/after-load";
import { useCapability, useReducedMotion } from "@/lib/capability";
import { useTheme } from "@/lib/prefs";

export type BackgroundTier = "poster" | "warp" | "clouds";

export interface StarfieldProps {
  /** Called after the first frame is drawn; starts the 600ms fade-in. */
  onReady: () => void;
  /** Reduced motion / effects off: one static frame, no loop, no warp. */
  still: boolean;
}

type Starfield = ComponentType<StarfieldProps>;

// Its own chunk: the canvas code is not in the first-load JS.
const load = () => import("./StarfieldWarp");

/**
 * Picks the background tier on the client and mounts it above the poster:
 *
 *   poster  SSR default; dark save-data; every page except the homepage;
 *           light theme off the homepage
 *   clouds  Homepage, light theme. No stars: the dot grid and the gold/cyan
 *           poster wash stay, and 3 CSS clouds drift on a 72s loop (static
 *           with reduced motion or effects off).
 *   warp    Canvas 2D starfield (StarfieldWarp.tsx) — homepage, dark theme.
 *           With reduced motion or effects off it is drawn once, static.
 *
 * Re-evaluated whenever the effects toggle, the theme or a media query changes.
 * The canvas is only imported after window load + requestIdleCallback.
 */
export function BackgroundLive() {
  const { fxOff } = useFx();
  const theme = useTheme();
  const capability = useCapability();
  const reduced = useReducedMotion();
  const isHome = usePathname() === "/";

  const [idle, setIdle] = useState(false);
  const [Loaded, setLoaded] = useState<Starfield | null>(null);

  // capability is "poster" for reduced motion or save-data; only save-data skips the canvas.
  const saveData = capability === "poster" && !reduced;
  const tier: BackgroundTier =
    theme === "light"
      ? isHome
        ? "clouds"
        : "poster"
      : !isHome || saveData
        ? "poster"
        : "warp";
  const still = fxOff || reduced;

  useEffect(() => afterLoadIdle(() => setIdle(true)), []);

  useEffect(() => {
    if (!idle || tier !== "warp" || Loaded) return;
    let cancelled = false;
    load().then(
      (mod) => {
        if (!cancelled) setLoaded(() => mod.default);
      },
      () => {
        // Chunk failed to load: the poster simply stays.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [idle, tier, Loaded]);

  return (
    <div className="bg-live" data-starfield-slot data-tier={tier}>
      {tier === "warp" && Loaded && <LiveLayer Starfield={Loaded} still={still} />}
      {tier === "clouds" && <DayClouds still={still} />}
    </div>
  );
}

/** Light homepage sky. Rest positions are the reduced-motion / effects-off frame. */
const DAY_CLOUDS = [
  { x: "10%", y: "8%", w: "340px", h: "108px", delay: "-16s" },
  { x: "42%", y: "18%", w: "460px", h: "140px", delay: "-40s" },
  { x: "72%", y: "11%", w: "280px", h: "92px", delay: "-62s" },
] as const;

function DayClouds({ still }: { still: boolean }) {
  return (
    <div className="bg-clouds" data-still={still ? "" : undefined}>
      {DAY_CLOUDS.map((cloud) => (
        <span
          key={cloud.delay}
          className="bg-cloud"
          style={
            {
              "--x": cloud.x,
              "--y": cloud.y,
              "--w": cloud.w,
              "--h": cloud.h,
              "--delay": cloud.delay,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function LiveLayer({ Starfield, still }: { Starfield: Starfield; still: boolean }) {
  const [on, setOn] = useState(false);
  return (
    <div className="bg-live-layer" data-on={on ? "" : undefined}>
      <Starfield onReady={() => setOn(true)} still={still} />
      {/* Readability: dark radial vignette under the text column. */}
      <div className="bg-vignette" />
    </div>
  );
}
