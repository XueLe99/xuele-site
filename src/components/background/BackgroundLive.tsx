"use client";

import { useEffect, useState, type ComponentType } from "react";
import { useFx } from "@/components/fx/FxProvider";
import { usePathname } from "@/i18n/navigation";
import { afterLoadIdle } from "@/lib/after-load";
import { useCapability, useReducedMotion } from "@/lib/capability";
import { useTheme } from "@/lib/prefs";

export type BackgroundTier = "poster" | "warp" | "daywarp";

export interface StarfieldProps {
  /** Called after the first frame is drawn; starts the 600ms fade-in. */
  onReady: () => void;
  /** Reduced motion / effects off: one static frame, no loop, no warp. */
  still: boolean;
}

type Starfield = ComponentType<StarfieldProps>;

// Own chunks: neither canvas is in the first-load JS.
const loadWarp = () => import("./StarfieldWarp");
const loadDay = () => import("./DayWarp");

/**
 * Picks the background tier on the client and mounts it above the poster:
 *
 *   poster   SSR default; save-data; every page except the homepage
 *   daywarp  Canvas 2D day sky (DayWarp.tsx) — homepage, light theme.
 *            With reduced motion or effects off it is drawn once, static.
 *   warp     Canvas 2D starfield (StarfieldWarp.tsx) — homepage, dark theme.
 *            With reduced motion or effects off it is drawn once, static.
 *
 * Re-evaluated whenever the effects toggle, the theme or a media query changes.
 * Each canvas is only imported after window load + requestIdleCallback, and
 * only for its own tier.
 */
export function BackgroundLive() {
  const { fxOff } = useFx();
  const theme = useTheme();
  const capability = useCapability();
  const reduced = useReducedMotion();
  const isHome = usePathname() === "/";

  const [idle, setIdle] = useState(false);
  const [Warp, setWarp] = useState<Starfield | null>(null);
  const [Day, setDay] = useState<Starfield | null>(null);

  // capability is "poster" for reduced motion or save-data; only save-data skips the canvas.
  const saveData = capability === "poster" && !reduced;
  const tier: BackgroundTier = !isHome || saveData ? "poster" : theme === "light" ? "daywarp" : "warp";
  const still = fxOff || reduced;

  useEffect(() => afterLoadIdle(() => setIdle(true)), []);

  useEffect(() => {
    if (!idle || tier !== "warp" || Warp) return;
    let cancelled = false;
    loadWarp().then(
      (mod) => {
        if (!cancelled) setWarp(() => mod.default);
      },
      () => {
        // Chunk failed to load: the poster simply stays.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [idle, tier, Warp]);

  useEffect(() => {
    if (!idle || tier !== "daywarp" || Day) return;
    let cancelled = false;
    loadDay().then(
      (mod) => {
        if (!cancelled) setDay(() => mod.default);
      },
      () => {
        // Chunk failed to load: the poster simply stays.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [idle, tier, Day]);

  return (
    <div className="bg-live" data-starfield-slot data-tier={tier}>
      {tier === "warp" && Warp && <LiveLayer Starfield={Warp} still={still} />}
      {tier === "daywarp" && Day && <LiveLayer Starfield={Day} still={still} day />}
    </div>
  );
}

function LiveLayer({
  Starfield,
  still,
  day = false,
}: {
  Starfield: Starfield;
  still: boolean;
  /** Light homepage sky. Night keeps the dark vignette; day does not. */
  day?: boolean;
}) {
  const [on, setOn] = useState(false);
  return (
    <div className="bg-live-layer" data-on={on ? "" : undefined} data-day={day ? "" : undefined}>
      <Starfield onReady={() => setOn(true)} still={still} />
      {/* Readability: dark radial vignette under the text column. */}
      {day ? null : <div className="bg-vignette" />}
    </div>
  );
}
