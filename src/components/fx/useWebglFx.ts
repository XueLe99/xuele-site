"use client";

import { useEffect, useState } from "react";
import { useFx } from "@/components/fx/FxProvider";
import { afterLoadIdle } from "@/lib/after-load";
import { useCapability, useDesktopPointer, useWebGL2 } from "@/lib/capability";

/**
 * Shared gate for the React Bits WebGL layers (hero Antigravity, Lab GridScan).
 *
 * `enabled` is false — the layer is not rendered and its chunk is never
 * requested — on the server, before window load + idle, with
 * prefers-reduced-motion or save-data, with the site's "Effects off" toggle,
 * and without WebGL2. The page then keeps what it had: starfield, day sky, or
 * the static poster. Light and dark both pass; each layer picks its own palette.
 *
 * `desktop` is ≥768px with a fine pointer; phones get the lighter,
 * non-interactive settings.
 */
export function useWebglFx(): { enabled: boolean; desktop: boolean } {
  const { fxOff } = useFx();
  const capability = useCapability();
  const webgl2 = useWebGL2();
  const desktop = useDesktopPointer();

  const [idle, setIdle] = useState(false);
  useEffect(() => afterLoadIdle(() => setIdle(true)), []);

  return {
    enabled: idle && !fxOff && capability !== "poster" && webgl2,
    desktop,
  };
}
