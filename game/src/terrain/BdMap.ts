/**
 * BANGLADESH MAP RASTERS (Step 1). Two small PNGs made offline by tools/preprocess/make_bd_terrain.py from the BD_Map shapefiles:
 *   bd_a.png  R land coverage, G river / water coverage, B playable signed distance (128 = edge, sdfStepM per step, > 128 inside)
 *   bd_b.png  R hill height (hillStepM per step), G signed coast distance (128 = coast, > 128 = sea side), B 255 = foreign land
 * Cell = 250 m, north-up. Game coordinates: x east, z south, (0, 0) = Khulna. All lookups are bilinear.
 */
import type { BdDem, DemMeta } from './BdDem';
import type { LocalWater } from './LocalWater';

export interface BdMeta {
  /** Real elevation raster (step DEM): file name, grid and encoding. Absent = no DEM (old approximate terrain). */
  dem?: DemMeta;
  cell: number; cols: number; rows: number;
  /** Game coordinates of the raster's top-left corner. */
  x0: number; z0: number;
  hillStepM: number; sdfStepM: number; coastStepM: number;
  /** UTM 46N easting / northing of game (0, 0). */
  originUtm46N?: [number, number];
}

type Px = Uint8Array | Uint8ClampedArray;

export class BdMap {
  /** Real elevation (Copernicus GLO-90), set by the loader; null = not loaded (the old approximate plain + hills are used). */
  dem: BdDem | null = null;
  /** Lakes / ponds read from satellite patches (public/data/patches), carved + filled by BdTerrain; null = none. */
  localWater: LocalWater | null = null;

  /** `a`, `b` = RGBA pixels (4 bytes per pixel) of bd_a.png / bd_b.png. */
  constructor(readonly meta: BdMeta, private a: Px, private b: Px) {}

  private bil(d: Px, ch: number, x: number, z: number): number {
    const m = this.meta;
    let u = (x - m.x0) / m.cell - 0.5, v = (z - m.z0) / m.cell - 0.5;
    const um = m.cols - 1.001, vm = m.rows - 1.001;
    u = u < 0 ? 0 : u > um ? um : u;
    v = v < 0 ? 0 : v > vm ? vm : v;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const w = m.cols * 4, o = j * w + i * 4 + ch;
    const p = d[o], q = d[o + 4], r = d[o + w], s = d[o + w + 4];
    return (p + (q - p) * fu) * (1 - fv) + (r + (s - r) * fu) * fv;
  }

  /** 0..1 how much of the point is Bangladesh land. */
  land(x: number, z: number): number { return this.bil(this.a, 0, x, z) / 255; }
  /** 0..1 river / water coverage. */
  river(x: number, z: number): number { return this.bil(this.a, 1, x, z) / 255; }
  /** Metres inside (+) / outside (-) the playable area. Saturates at about -2.5 km far outside. */
  sdf(x: number, z: number): number { return (this.bil(this.a, 2, x, z) - 128) * this.meta.sdfStepM; }
  /** Hill height above the plain (m), approximate. */
  hill(x: number, z: number): number { return this.bil(this.b, 0, x, z) * this.meta.hillStepM; }
  /** Signed distance to the coast (m): > 0 on the sea side, < 0 inland. */
  coast(x: number, z: number): number { return (this.bil(this.b, 1, x, z) - 128) * this.meta.coastStepM; }
  /** 0..1 foreign land (outside Bangladesh). */
  foreign(x: number, z: number): number { return this.bil(this.b, 2, x, z) / 255; }

  /**
   * Fast nearest-pixel sea test for the horizon sea (Step T2): distance to the coast (m, >= 0) if the point is open sea, -1 if it is land
   * (Bangladesh, foreign land or river). Outside the raster the nearest edge pixel is used, so the sea goes on beyond the map edge.
   */
  seaCoast(x: number, z: number): number {
    const m = this.meta;
    let i = Math.floor((x - m.x0) / m.cell), j = Math.floor((z - m.z0) / m.cell);
    i = i < 0 ? 0 : i >= m.cols ? m.cols - 1 : i;
    j = j < 0 ? 0 : j >= m.rows ? m.rows - 1 : j;
    const o = (j * m.cols + i) * 4;
    if (this.a[o] > 76 || this.b[o + 2] > 76) return -1; // Bangladesh land or foreign land
    const c = this.b[o + 1];
    if (c <= 128) return -1;
    return (c - 128) * m.coastStepM;
  }
}

let current: BdMap | null = null;
export function setBdMap(m: BdMap | null): void { current = m; }
export function getBdMap(): BdMap | null { return current; }
