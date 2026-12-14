"use client";

import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SECTION_LOOKS, type SectionLook } from "@/lib/section-looks";
import { notifySky, resetWarp, sky } from "@/lib/sky-store";
import { gsap, useGSAP } from "./gsap";
import { useMotion } from "./useMotion";

gsap.registerPlugin(ScrollTrigger);

const WIDE = "(min-width: 768px)";
const NARROW = "(max-width: 767.98px)";

/** Starfield opacity once the hero is behind us (it is 1 over the hero). */
const BASE_AFTER_HERO = 0.6;

interface Part {
  look: SectionLook;
  section: HTMLElement;
  glows: HTMLElement[]; // [main, secondary]
  heading: HTMLElement | null;
}

function findParts(): Part[] {
  return SECTION_LOOKS.flatMap((look) => {
    const section = document.getElementById(look.id);
    const group = document.querySelector<HTMLElement>(`[data-glow-for="${look.id}"]`);
    if (!section || !group) return [];
    const glows = ["main", "secondary"]
      .map((kind) => group.querySelector<HTMLElement>(`[data-glow="${kind}"]`))
      .filter((el): el is HTMLElement => !!el);
    return [{ look, section, glows, heading: section.querySelector<HTMLElement>("h2") }];
  });
}

/**
 * Effect 12 — section glows + starfield warp ("zoom to the next section").
 *
 * The page base stays #070A12; only the glows change (home/SectionGlows.tsx,
 * values in lib/section-looks.ts). Per section ONE scrubbed timeline,
 * "top 70%" → "top 30%", scrub 0.8, drives:
 *   - a progress proxy (power2.inOut) from which apply() derives the camera
 *     depth (`sky.z`, + Δz per section, halved <768px), the warp intensity
 *     (`sky.warp`, sin-shaped: peaks at peak speed), the star tint and the
 *     glow cross-fade (opacity only) from the previous section's glows;
 *   - the section heading: scale 0.92 → 1, opacity 0 → 1, power2.out (on the
 *     <h2> itself; its lines keep their own mask reveal, effect 7).
 * Outside these windows z is constant. Scrolling back reverses everything.
 * While a section is active ("top top" → "bottom top") its main glow drifts
 * y -8vh → 8vh and x ∓4vw → ±4vw (transform only).
 *
 * Reduced motion / effects off: no warp, no tweens — the glows switch
 * instantly when a section's top passes the middle of the viewport, and the
 * static sky is redrawn once at the hero edge. In the light theme the same
 * opacity cross-fade runs and CSS recolors the glows gold and cyan at 12%;
 * DayWarp reads this store instead of the night starfield.
 */
export function SectionBackdrop() {
  const { enabled } = useMotion();

  useGSAP(
    () => {
      const parts = findParts();
      if (!parts.length) return;
      const allGlows = parts.flatMap((p) => p.glows);
      const clear = () => {
        allGlows.forEach((el) => el.style.removeProperty("opacity"));
        resetWarp();
        notifySky();
      };

      if (!enabled) {
        let current = -2;
        const update = () => {
          const line = window.innerHeight * 0.5;
          let k = -1;
          parts.forEach((p, i) => {
            if (p.section.getBoundingClientRect().top <= line) k = i;
          });
          if (k === current) return;
          current = k;
          parts.forEach((p, i) => p.glows.forEach((el) => (el.style.opacity = i === k ? "1" : "0")));
          sky.base = k < 0 ? 1 : BASE_AFTER_HERO;
          notifySky();
        };
        const st = ScrollTrigger.create({
          start: 0,
          end: "max",
          onUpdate: update,
          onRefresh: update,
        });
        update();
        return () => {
          st.kill();
          clear();
        };
      }

      const mm = gsap.matchMedia();
      mm.add({ wide: WIDE, narrow: NARROW }, (context) => {
        const narrow = Boolean(context.conditions?.narrow);
        const progress = parts.map(() => ({ t: 0 }));
        const setters = parts.map((p) => p.glows.map((el) => gsap.quickSetter(el, "opacity")));

        const apply = () => {
          let z = 0;
          let warp = 0;
          let tint = sky.tint;
          progress.forEach(({ t }, i) => {
            z += parts[i].look.dz * (narrow ? 0.5 : 1) * t;
            const w = Math.sin(Math.PI * t);
            if (w > warp) {
              warp = w;
              tint = parts[i].look.color;
            }
          });
          sky.z = z;
          sky.warp = warp;
          sky.tint = tint;
          sky.base = 1 - (1 - BASE_AFTER_HERO) * progress[0].t;
          // Each section's glows fade in over the previous section's ones.
          setters.forEach((set, i) => {
            const weight = progress[i].t - (progress[i + 1]?.t ?? 0);
            set.forEach((fn) => fn(weight));
          });
        };

        parts.forEach((part, i) => {
          const tl = gsap.timeline({
            onUpdate: apply,
            scrollTrigger: {
              trigger: part.section,
              start: "top 70%",
              end: "top 30%",
              scrub: 0.8,
              // After the pinned acts (ScrollStory) so their spacing is measured.
              refreshPriority: -1,
            },
          });
          tl.to(progress[i], { t: 1, duration: 1, ease: "power2.inOut" }, 0);
          if (part.heading) {
            tl.fromTo(
              part.heading,
              { scale: 0.92, opacity: 0, transformOrigin: "0% 50%" },
              { scale: 1, opacity: 1, duration: 1, ease: "power2.out" },
              0,
            );
          }

          const main = part.glows[0];
          const dir = i % 2 ? -1 : 1;
          gsap.fromTo(
            main,
            { x: () => -dir * 0.04 * window.innerWidth, y: () => -0.08 * window.innerHeight },
            {
              x: () => dir * 0.04 * window.innerWidth,
              y: () => 0.08 * window.innerHeight,
              ease: "none",
              scrollTrigger: {
                trigger: part.section,
                start: "top top",
                end: "bottom top",
                scrub: 0.8,
                invalidateOnRefresh: true,
                refreshPriority: -1,
              },
            },
          );
        });

        apply();
        return clear;
      });

      // Restore whichever state matches the current scroll position (reload mid-page).
      ScrollTrigger.refresh();
      return () => mm.revert();
    },
    { dependencies: [enabled], revertOnUpdate: true },
  );

  return null;
}
