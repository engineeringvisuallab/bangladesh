import type { Noise2D } from './Noise';

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * SEA BED SHAPE (Step T2). The noise recipe of the old city game's sea floor (regional depth, shelves, shallow banks, ridges, trenches, sandbars),
 * a pure function of (x, z) and the world seed: chunks, LODs, colliders and the test all see the same floor.
 * Returns an abstract depth 1..140 m (NOT used as a real depth: the Bangladesh sea is a shallow shelf, see seabedFactor()).
 */
export function seabedShape(n: Noise2D, x: number, z: number): number {
  const sm = smoothstep;
  const reg = n.fbm(x * 0.00021 + 311.7, z * 0.00021 - 87.3, 3);
  let depth = 28 + 102 * sm(-0.3, 0.38, reg);
  depth += 9 * n.fbm(x * 0.0011 + 5.5, z * 0.0011 + 71.2, 2);
  const rg = n.ridged(x * 0.00055 + 40.1, z * 0.00055 + 12.9, 3);
  depth -= 40 * sm(0.45, 0.95, rg) * sm(40, 90, depth);
  const tr = n.ridged(x * 0.0007 - 140.4, z * 0.0007 + 66.6, 2);
  depth += 45 * sm(0.5, 0.95, tr) * sm(35, 80, depth);
  const shelfN = n.fbm(x * 0.00034 - 55.5, z * 0.00034 + 9.1, 3);
  const shelf = sm(-0.06, 0.3, shelfN);
  const shelfDepth = 8 + 12 * (0.5 + 0.5 * n.fbm(x * 0.0016 + 3.3, z * 0.0016 - 8.8, 2));
  depth += (shelfDepth - depth) * shelf;
  const bankN = n.fbm(x * 0.0011 + 90.9, z * 0.0011 - 21.4, 3);
  const bank = sm(0.12, 0.3, bankN) * shelf;
  const bankDepth = 1.5 + 3.5 * (0.5 + 0.5 * n.fbm(x * 0.004 + 1.1, z * 0.004 + 2.2, 2));
  depth += (bankDepth - depth) * bank;
  const bx = x * 0.0009 + 0.35 * n.fbm(x * 0.0007, z * 0.0007, 2), bz = z * 0.0003;
  const bar = sm(0.4, 0.97, n.ridged(bx + 17.7, bz + 4.4, 1)) * sm(0.05, 0.25, shelfN) * sm(-0.1, 0.2, n.fbm(x * 0.0015 - 9.9, z * 0.0015 + 6.1, 2));
  const barDepth = 2 + 3 * (0.5 + 0.5 * n.fbm(x * 0.005, z * 0.005, 2));
  depth -= Math.min(20, Math.max(0, depth - barDepth)) * bar;
  return Math.min(140, Math.max(1, depth));
}

/**
 * Multiplier (0.35 .. 1.35) for the sloping sea floor depth: shallow banks / sandbars come out at x0.35, deep patches at x1.35.
 * The Bangladesh shelf is shallow, so the shape only varies the depth around the sloped floor; it never makes a trench.
 */
export function seabedFactor(n: Noise2D, x: number, z: number): number {
  return 0.35 + (seabedShape(n, x, z) - 1) / 139;
}
