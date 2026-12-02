/**
 * LOCAL WATER (lakes, ponds, canals read from a satellite view): public/data/patches/<id>.json, class 2 cells (10 m, see make_patch_from_image.py).
 * The 250 m river raster cannot hold a 40 m wide lake, so these cells are carved into the terrain and given a water surface, exactly like a river
 * (BdTerrain.sampleBase). Each connected water body gets ONE flat water level: the lowest real (DEM) ground height on its cells minus `below`, so a lake is never tilted.
 * The image is not in the game, only the digit rows. Water bodies of fewer than `minCells` cells are noise and are dropped.
 */
export interface LocalWaterSample { f: number; level: number }

interface WPatch { cell: number; cols: number; rows: number; x0: number; z0: number; f: Float32Array; lvl: Float32Array }

export class LocalWater {
  constructor(private patches: WPatch[]) {}

  /** Water coverage 0..1 (soft edge) and the flat water level (m) at (x, z). False where there is no water near the point. */
  sample(x: number, z: number, out: LocalWaterSample): boolean {
    for (const p of this.patches) {
      const u = (x - p.x0) / p.cell - 0.5, v = (z - p.z0) / p.cell - 0.5;
      if (u < -1 || v < -1 || u > p.cols || v > p.rows) continue;
      const c0 = Math.floor(u), r0 = Math.floor(v), fu = u - c0, fv = v - r0;
      const at = (c: number, r: number): number => (c < 0 || r < 0 || c >= p.cols || r >= p.rows ? 0 : p.f[r * p.cols + c]);
      const f = (at(c0, r0) * (1 - fu) + at(c0 + 1, r0) * fu) * (1 - fv) + (at(c0, r0 + 1) * (1 - fu) + at(c0 + 1, r0 + 1) * fu) * fv;
      if (f < 0.01) continue;
      let best = 0, lvl = NaN;
      for (let dr = 0; dr <= 1; dr++) for (let dc = 0; dc <= 1; dc++) {
        const c = c0 + dc, r = r0 + dr;
        if (c < 0 || r < 0 || c >= p.cols || r >= p.rows) continue;
        const i = r * p.cols + c, l = p.lvl[i];
        if (!Number.isNaN(l) && p.f[i] >= best) { best = p.f[i]; lvl = l; }
      }
      if (Number.isNaN(lvl)) continue;
      out.f = f; out.level = lvl;
      return true;
    }
    return false;
  }
}

/** Build one patch: label the water cells, give every water body its level, blur the coverage a little (soft banks). */
export function buildWaterPatch(j: { cell: number; cols: number; rows: number; x0: number; z0: number; c: string[] }, ground: (x: number, z: number) => number, below = 0.5, minCells = 8): WPatch {
  const { cols, rows, cell, x0, z0 } = j;
  const w = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) w[r * cols + c] = j.c[r][c] === '2' ? 1 : 0;
  const lab = new Int32Array(cols * rows), lvl = new Float32Array(cols * rows).fill(NaN);
  let n = 0;
  const stack: number[] = [];
  for (let s = 0; s < w.length; s++) {
    if (!w[s] || lab[s]) continue;
    n++; lab[s] = n; stack.push(s);
    const cells: number[] = [];
    while (stack.length) {
      const i = stack.pop()!; cells.push(i);
      const c = i % cols, r = (i - c) / cols;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        const k = rr * cols + cc;
        if (w[k] && !lab[k]) { lab[k] = n; stack.push(k); }
      }
    }
    if (cells.length < minCells) { for (const i of cells) w[i] = 0; continue; }
    let lo = Infinity;
    for (const i of cells) {
      const c = i % cols, r = (i - c) / cols;
      const h = ground(x0 + (c + 0.5) * cell, z0 + (r + 0.5) * cell);
      if (h < lo) lo = h;
    }
    for (const i of cells) lvl[i] = lo - below;
  }
  // soft coverage: 3 x 3 box blur of the water cells
  const f = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let a = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const cc = c + dc, rr = r + dr;
      if (cc >= 0 && rr >= 0 && cc < cols && rr < rows) a += w[rr * cols + cc];
    }
    f[r * cols + c] = a / 9;
  }
  // blurred cells beside a water body get that body's level (nearest water cell)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (!Number.isNaN(lvl[i]) || f[i] <= 0) continue;
    for (let dr = -1; dr <= 1 && Number.isNaN(lvl[i]); dr++) for (let dc = -1; dc <= 1; dc++) {
      const cc = c + dc, rr = r + dr;
      if (cc >= 0 && rr >= 0 && cc < cols && rr < rows && w[rr * cols + cc] && !Number.isNaN(lvl[rr * cols + cc])) { lvl[i] = lvl[rr * cols + cc]; break; }
    }
  }
  return { cell, cols, rows, x0, z0, f, lvl };
}

/** Browser: loads patches/index.json and builds the water of every patch. `ground` = real ground height (DEM) at a point. Null when there is no water. */
export async function loadLocalWater(dir: string, ground: (x: number, z: number) => number): Promise<LocalWater | null> {
  try {
    const idx = (await (await fetch(`${dir}patches/index.json`)).json()) as { patches: string[] };
    const list: WPatch[] = [];
    for (const id of idx.patches) {
      const res = await fetch(`${dir}patches/${id}.json`);
      if (!res.ok) continue;
      list.push(buildWaterPatch((await res.json()) as { cell: number; cols: number; rows: number; x0: number; z0: number; c: string[] }, ground));
    }
    return list.length ? new LocalWater(list) : null;
  } catch {
    return null;
  }
}
