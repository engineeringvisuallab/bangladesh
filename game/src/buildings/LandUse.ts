/**
 * LAND USE (public/data/roads/land_use.png, 500 m cells, made by tools/preprocess/make_land_use.py from the OSM road MIX).
 * There is no land-use polygon layer, so "residential" (abasik) is ESTIMATED: R = housing streets, G = main roads, B = other roads (km per km2, 255 = `scale`).
 * share(x, z) = R / (R + G + 0.5 B): 1 = a neighbourhood of housing streets, 0 = only main roads. Where there are no roads it returns `empty`.
 * Same grid as city_zone.png (north-up from x0, z0).
 */
export class LandUse {
  constructor(
    private px: ArrayLike<number>,
    readonly cols: number,
    readonly rows: number,
    readonly x0: number,
    readonly z0: number,
    private stride = 4,
    readonly cell = 500,
    readonly scale = 30,
    readonly empty = 0.6,
  ) {}

  private at(c: number, r: number, ch: number): number {
    c = Math.max(0, Math.min(this.cols - 1, c));
    r = Math.max(0, Math.min(this.rows - 1, r));
    return this.px[(r * this.cols + c) * this.stride + ch] / 255;
  }

  private bil(x: number, z: number, ch: number): number {
    const u = (x - this.x0) / this.cell - 0.5, v = (z - this.z0) / this.cell - 0.5;
    const c0 = Math.floor(u), r0 = Math.floor(v), fu = u - c0, fv = v - r0;
    return (this.at(c0, r0, ch) * (1 - fu) + this.at(c0 + 1, r0, ch) * fu) * (1 - fv) + (this.at(c0, r0 + 1, ch) * (1 - fu) + this.at(c0 + 1, r0 + 1, ch) * fu) * fv;
  }

  /** Residential share 0..1 around (x, z). */
  share(x: number, z: number): number {
    const r = this.bil(x, z, 0), g = this.bil(x, z, 1), b = this.bil(x, z, 2);
    if ((r + g + b) * this.scale < 0.5) return this.empty;
    return r / (r + g + 0.5 * b);
  }
}

/** Browser: loads roads/land_use.json + land_use.png. Null when missing (the planner then behaves as before). */
export async function loadLandUse(): Promise<LandUse | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const meta = (await (await fetch(`${base}data/roads/land_use.json`)).json()) as { cell: number; cols: number; rows: number; x0: number; z0: number; scale: number };
    const res = await fetch(`${base}data/roads/land_use.png`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(bmp, 0, 0);
    const data = g.getImageData(0, 0, bmp.width, bmp.height).data;
    bmp.close();
    return new LandUse(data, bmp.width, bmp.height, meta.x0, meta.z0, 4, meta.cell, meta.scale);
  } catch {
    return null;
  }
}
