/**
 * Daytime hero sky: sunlight glints and a small flock.
 * Positions are deterministic so the server HTML and the client match.
 * Dark starfield counts (StarfieldWarp): 600 desktop, 250 below 768px.
 */

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One third of the dark starfield. Narrow keeps the nearest third of these. */
export const GLINT_COUNT = 200;
export const GLINT_COUNT_NARROW = 83;

const SUN_X = 72;
const SUN_Y = 36;

export interface DayGlint {
  x: number;
  y: number;
  /** Diameter, px. */
  s: number;
  /** Twinkle period, seconds (3–6). */
  dur: number;
  /** Negative so the twinkle is already underway. */
  delay: number;
  /** Resting opacity when motion is reduced (0.15–0.6). */
  o: number;
}

export function daylightGlints(): DayGlint[] {
  const rand = mulberry32(20261212);
  const pts: DayGlint[] = [];
  const sigma = 16;
  let guard = 0;
  while (pts.length < GLINT_COUNT && guard < 20000) {
    guard += 1;
    const u1 = Math.max(rand(), 1e-9);
    const u2 = rand();
    const mag = Math.sqrt(-2 * Math.log(u1));
    const ang = Math.PI * 2 * u2;
    const x = SUN_X + mag * Math.cos(ang) * sigma;
    const y = SUN_Y + mag * Math.sin(ang) * sigma * 0.72;
    if (x < 0 || x > 100 || y < 2 || y > 62) continue;
    // Outside the sun disk, so the glints ring it instead of hiding under it.
    const nx = (x - SUN_X) / 7;
    const ny = (y - SUN_Y) / 11;
    if (nx * nx + ny * ny < 1) continue;
    pts.push({
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      s: rand() < 0.65 ? 2 : 3,
      dur: Math.round((3 + rand() * 3) * 10) / 10,
      delay: Math.round(-rand() * 6 * 10) / 10,
      o: Math.round((0.15 + rand() * 0.45) * 100) / 100,
    });
  }
  // Nearest first, so the narrow layout keeps the tightest cluster.
  pts.sort((a, b) => {
    const da = (a.x - SUN_X) ** 2 + (a.y - SUN_Y) ** 2;
    const db = (b.x - SUN_X) ** 2 + (b.y - SUN_Y) ** 2;
    return da - db;
  });
  return pts;
}

export const DAY_GLINTS = daylightGlints();

/** Upper sky only, clear of the name. Same 20s pass, slight stagger. */
export const DAY_BIRDS = [
  { y: "14%", delay: "0s", flap: "0s" },
  { y: "18%", delay: "-0.7s", flap: "-0.2s" },
  { y: "22%", delay: "-1.5s", flap: "-0.45s" },
  { y: "16%", delay: "-2.1s", flap: "-0.15s" },
] as const;
