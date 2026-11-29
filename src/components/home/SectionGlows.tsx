import type { CSSProperties } from "react";
import { SECTION_LOOKS } from "@/lib/section-looks";

/**
 * Effect 12 — the fixed glow layer (z -9: above the starfield canvas, below
 * all content). Two radial glows per section in its hue, main + secondary;
 * all start at opacity 0 and are cross-faded / drifted (opacity + transform
 * only) by motion/SectionBackdrop.tsx. Without it the layer stays invisible.
 */
export function SectionGlows() {
  return (
    <div className="section-glows" aria-hidden="true" data-section-glows>
      {SECTION_LOOKS.map((look) => (
        <div key={look.id} data-glow-for={look.id}>
          <div
            className="section-glow section-glow-main"
            data-glow="main"
            style={{ "--c": look.color, left: `${look.x}%`, top: `${look.y}%` } as CSSProperties}
          />
          <div
            className="section-glow section-glow-secondary"
            data-glow="secondary"
            style={{ "--c": look.color, left: `${look.sx}%`, top: `${look.sy}%` } as CSSProperties}
          />
        </div>
      ))}
    </div>
  );
}
