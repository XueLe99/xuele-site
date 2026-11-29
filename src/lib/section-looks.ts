/**
 * Per-section glow + warp settings for the homepage (effect 12). Shared by the
 * server-rendered glow layer (home/SectionGlows.tsx) and the client choreography
 * (motion/SectionBackdrop.tsx). Page order; sections that are not rendered
 * (projects with SHOW_PROJECTS off) are skipped at runtime.
 */
export interface SectionLook {
  /** The section's element id. */
  id: string;
  /** Glow hue (main and secondary glow share it). */
  color: string;
  /** Main glow centre, % of the viewport. */
  x: number;
  y: number;
  /** Secondary glow centre, % of the viewport (offset from the main one). */
  sx: number;
  sy: number;
  /** Camera travel while warping into this section (desktop; halved <768px). */
  dz: number;
}

export const SECTION_LOOKS: readonly SectionLook[] = [
  { id: "act-1", color: "#6EE7F2", x: 20, y: 30, sx: 46, sy: 64, dz: 0.3 }, // WhoIAm
  { id: "act-2", color: "#7C8CFF", x: 80, y: 40, sx: 56, sy: 72, dz: 0.35 }, // Skills
  { id: "act-3", color: "#F5B961", x: 15, y: 60, sx: 40, sy: 26, dz: 0.35 }, // Experience
  { id: "projects", color: "#34D399", x: 75, y: 25, sx: 50, sy: 58, dz: 0.35 }, // Projects
  { id: "act-4", color: "#8B7CFF", x: 50, y: 50, sx: 24, sy: 24, dz: 0.45 }, // Lab
  { id: "act-5", color: "#A78BFA", x: 50, y: 85, sx: 78, sy: 60, dz: 0.3 }, // Contact
];
