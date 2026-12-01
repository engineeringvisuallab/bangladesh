/**
 * REAL ELEVATION (step DEM, v0.23): Copernicus GLO-90 heights on the game grid. Made offline by tools/preprocess/make_bd_dem.py -> public/data/bd_dem.bin.
 *
 * Grid: cell = BdMeta.dem.cell (125 m), same top-left corner (x0, z0) as bd_a.png / bd_b.png, north-up; cell (i, j) is centred at (x0 + (i + .5) * cell, z0 + (j + .5) * cell).
 * File: zlib stream of two byte planes (all high bytes, then all low bytes) of int16 2D differences of q = round((h + offset) * scale) (see `decodeDem`).
 * `height(x, z)` = Catmull-Rom bicubic (smooth slopes, no 125 m facets), metres above sea level. Outside the grid the nearest edge value is used.
 */
export interface DemMeta { file: string; cell: number; cols: number; rows: number; offset: number; scale: number }

/** Undoes the 2D differences and the byte planes: `bytes` (2 * cols * rows, already inflated) -> uint16 q values. */
export function decodeDem(bytes: Uint8Array, cols: number, rows: number): Uint16Array {
  const n = cols * rows;
  if (bytes.length !== 2 * n) throw new Error(`DEM data has ${bytes.length} bytes, expected ${2 * n}`);
  const q = new Uint16Array(n);
  for (let k = 0; k < n; k++) q[k] = (bytes[k] << 8) | bytes[n + k];
  const e = new Uint16Array(cols); // running column sums of the differences = the horizontal difference of the row
  for (let j = 0; j < rows; j++) {
    const o = j * cols;
    let acc = 0;
    for (let i = 0; i < cols; i++) {
      const ee = (e[i] + q[o + i]) & 0xffff;
      e[i] = ee;
      acc = (acc + ee) & 0xffff;
      q[o + i] = acc;
    }
  }
  return q;
}

export class BdDem {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cell: number;
  private readonly off: number;
  private readonly inv: number;

  constructor(info: DemMeta, private q: Uint16Array, private x0: number, private z0: number) {
    this.cols = info.cols; this.rows = info.rows; this.cell = info.cell;
    this.off = info.offset; this.inv = 1 / info.scale;
  }

  private at(i: number, j: number): number {
    i = i < 0 ? 0 : i >= this.cols ? this.cols - 1 : i;
    j = j < 0 ? 0 : j >= this.rows ? this.rows - 1 : j;
    return this.q[j * this.cols + i] * this.inv - this.off;
  }

  /** Ground height (m) at game coordinates (x east, z south). */
  height(x: number, z: number): number {
    const u = (x - this.x0) / this.cell - 0.5, v = (z - this.z0) / this.cell - 0.5;
    const i = Math.floor(u), j = Math.floor(v);
    const fu = u - i, fv = v - j;
    // Catmull-Rom weights
    const u2 = fu * fu, u3 = u2 * fu, v2 = fv * fv, v3 = v2 * fv;
    const a0 = 0.5 * (-u3 + 2 * u2 - fu), a1 = 0.5 * (3 * u3 - 5 * u2 + 2), a2 = 0.5 * (-3 * u3 + 4 * u2 + fu), a3 = 0.5 * (u3 - u2);
    const b0 = 0.5 * (-v3 + 2 * v2 - fv), b1 = 0.5 * (3 * v3 - 5 * v2 + 2), b2 = 0.5 * (-3 * v3 + 4 * v2 + fv), b3 = 0.5 * (v3 - v2);
    let r = 0;
    for (let k = 0; k < 4; k++) {
      const jj = j - 1 + k;
      const w = k === 0 ? b0 : k === 1 ? b1 : k === 2 ? b2 : b3;
      r += w * (a0 * this.at(i - 1, jj) + a1 * this.at(i, jj) + a2 * this.at(i + 1, jj) + a3 * this.at(i + 2, jj));
    }
    return r;
  }
}
