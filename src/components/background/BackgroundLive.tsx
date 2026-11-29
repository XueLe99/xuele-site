"use client";

import { useEffect, useState, type ComponentType } from "react";
import { useFx } from "@/components/fx/FxProvider";
import { usePathname } from "@/i18n/navigation";
import { afterLoadIdle } from "@/lib/after-load";
import { useCapability, useReducedMotion } from "@/lib/capability";
import { useTheme } from "@/lib/prefs";

export type BackgroundTier = "poster" | "warp";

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
 *   poster  SSR default; save-data, light theme (dot grid), and every page
 *           except the homepage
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
  const tier: BackgroundTier = theme === "light" || !isHome || saveData ? "poster" : "warp";
  const still = fxOff || reduced;

  useEffect(() => afterLoadIdle(() => setIdle(true)), []);

  useEffect(() => {
    if (!idle || tier === "poster" || Loaded) return;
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
