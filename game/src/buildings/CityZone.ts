/**
 * CITY WEIGHT 0..1 (public/data/roads/city_zone.png, 500 m cells, made by tools/preprocess/make_road_zones.py from the OSM road density + named discs).
 * 0 = open country / village, 1 = dense city. The placement of buildings uses it to choose between village houses, town houses and city blocks.
 * Same sampling as make_road_profiles.py: bilinear between cell centres, north-up from (x0, z0).
 */
export class CityZone {
  constructor(
    private px: ArrayLike<number>,
    readonly cols: number,
    readonly rows: number,
    readonly x0: number,
    readonly z0: number,
    /** Values per pixel in `px` (4 for RGBA data; the first one is the weight). */
    private stride = 4,
    readonly cell = 500,
  ) {}

  private at(c: number, r: number): number {
    c = Math.max(0, Math.min(this.cols - 1, c));
    r = Math.max(0, Math.min(this.rows - 1, r));
    return this.px[(r * this.cols + c) * this.stride] / 255;
  }

  weight(x: number, z: number): number {
    const u = (x - this.x0) / this.cell - 0.5, v = (z - this.z0) / this.cell - 0.5;
    const c0 = Math.floor(u), r0 = Math.floor(v), fu = u - c0, fv = v - r0;
    const a = this.at(c0, r0), b = this.at(c0 + 1, r0), c = this.at(c0, r0 + 1), d = this.at(c0 + 1, r0 + 1);
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
  }
}

/** Browser: loads roads/city_zone.json + city_zone.png. Null when the files are missing (everything then counts as village). */
export async function loadCityZone(): Promise<CityZone | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const meta = (await (await fetch(`${base}data/roads/city_zone.json`)).json()) as { cell: number; cols: number; rows: number; x0: number; z0: number };
    const res = await fetch(`${base}data/roads/city_zone.png`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(bmp, 0, 0);
    const data = g.getImageData(0, 0, bmp.width, bmp.height).data;
    bmp.close();
    return new CityZone(data, bmp.width, bmp.height, meta.x0, meta.z0, 4, meta.cell);
  } catch {
    return null;
  }
}
