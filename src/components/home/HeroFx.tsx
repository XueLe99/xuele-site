"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useWebglFx } from "@/components/fx/useWebglFx";
import { setHeroIntro } from "@/lib/hero-intro";
import { useTheme } from "@/lib/prefs";
import { sky } from "@/lib/sky-store";

// React Bits Antigravity (src/components/Antigravity.tsx): its own chunk,
// client-only, requested after window load + idle and only while the hero is
// on screen.
const Antigravity = dynamic(() => import("@/components/Antigravity"), { ssr: false });

const NIGHT_COLORS = ["#6EE7F2", "#E8C56B", "#CFE8FF"];
/** Daytime dust. Passed as-is (no Antigravity lightMode remap). */
const DAY_COLOR = "#9A6B12";
/** Night specks are 0.7. Day is 60% of that so the dust stays behind the birds. */
const DAY_PARTICLE_SIZE = 0.7 * 0.6;

/**
 * Hero-only particle layer, stacked above the starfield (never replacing it).
 *
 * - Unmounted (WebGL context released) as soon as the hero scrolls out of view.
 * - While it is up the starfield hides its nearest stars (`sky.hero`), so the
 *   two layers do not compete.
 * - Not rendered at all when useWebglFx() says no; the starfield / poster stays.
 * - Light theme: gold dust (#9A6B12, 35% opacity, half the count, 60% size). No stars.
 * - Listens on `window`, so the layer itself stays `pointer-events: none`.
 */
export function HeroFx() {
  const { enabled, desktop } = useWebglFx();
  const light = useTheme() === "light";
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  // The intro plays on the first mount only, not every time the hero returns.
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const io = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      setInView(visible);
      if (visible) return;
      setSeen((prev) => prev || el.childElementCount > 0);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      setInView(false);
    };
  }, [enabled]);

  const active = enabled && inView;

  useEffect(() => {
    if (!active) return;
    sky.hero = 1;
    return () => {
      sky.hero = 0;
    };
  }, [active]);

  // Pointer effects (motion/usePointerFx) stay detached while the intro plays.
  // The timeout covers a canvas that never starts (chunk error, lost context).
  const introPlaying = active && !seen;
  useEffect(() => {
    if (!introPlaying) return;
    setHeroIntro(true);
    const timer = window.setTimeout(() => setHeroIntro(false), 8000);
    return () => {
      window.clearTimeout(timer);
      setHeroIntro(false);
    };
  }, [introPlaying]);

  if (!enabled) return null;

  const nightCount = desktop ? 900 : 300;
  const dayCount = desktop ? 450 : 150;

  return (
    <div ref={ref} className="hero-fx" aria-hidden="true" data-hero-fx>
      {active && (
        <>
          <div className="hero-fx-night">
            <div className="hero-fx-canvas">
              <Antigravity
                colors={NIGHT_COLORS}
                count={nightCount}
                particleSize={0.7}
                ringRadius={6}
                magnetRadius={8}
                opacity={0.7}
                maxDevicePixelRatio={1.5}
                clickBurst
                intro={!seen && !light}
                onIntroEnd={() => setHeroIntro(false)}
                interactive={desktop}
              />
            </div>
            <div className="hero-fx-vignette" />
          </div>
          <div className="hero-fx-day" data-day-extra>
            <div className="hero-fx-canvas">
              <Antigravity
                colors={[DAY_COLOR]}
                count={dayCount}
                particleSize={DAY_PARTICLE_SIZE}
                ringRadius={6}
                magnetRadius={8}
                opacity={0.35}
                maxDevicePixelRatio={1.5}
                clickBurst={false}
                intro={false}
                interactive={desktop}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
