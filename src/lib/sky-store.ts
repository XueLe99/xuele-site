/**
 * Tiny shared store linking the scroll choreography (GSAP ScrollTrigger, see
 * motion/SectionBackdrop.tsx and components/home/HomeFx.tsx) to the warp
 * starfield (background/StarfieldWarp.tsx). Plain mutable object: written by
 * ScrollTrigger, read once per rendered frame — no React re-renders.
 */
export const sky = {
  /** Camera depth. Constant outside section transitions; the warp moves it. */
  z: 0,
  /** Warp intensity 0 → 1 → 0 across a transition (peaks at peak speed). */
  warp: 0,
  /** Glow colour of the section being warped into (stars mix 30% of it at warp 1). */
  tint: "#FFFFFF",
  /** Starfield opacity outside the warp dip: 1 over the hero, 0.6 after it. */
  base: 1,
  /** Act 4: 1 while the lab preview is on screen (stars at 40%). */
  dim: 0,
  /** Act 5 progress 0→1: stars drift toward `[data-contact-target]`. */
  gather: 0,
  /**
   * 1 while the hero particle layer (Antigravity) is on screen: the nearest
   * stars step aside so the two layers do not compete. Owned by HeroFx.tsx.
   */
  hero: 0,
  /**
   * Hero parallax: px scrolled through the hero scene (0 → its height). Stars
   * rise by up to 0.1x of it, nearer ones more. Owned by motion/ParallaxHero.tsx.
   */
  heroScroll: 0,
};

const listeners = new Set<() => void>();

/**
 * The static starfield (reduced motion / effects off) has no frame loop; it
 * redraws when a writer calls notifySky() after changing a value.
 */
export function subscribeSky(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function notifySky() {
  listeners.forEach((fn) => fn());
}

export function resetSky() {
  sky.dim = 0;
  sky.gather = 0;
}

export function resetWarp() {
  sky.z = 0;
  sky.warp = 0;
  sky.tint = "#FFFFFF";
  sky.base = 1;
}
