/**
 * REGION NAMES (division now, district when its shapefile arrives). Made offline by tools/preprocess/make_bd_regions.py:
 * simplified polygons in game metres (borders good to ~100 m: a label, not a gameplay border). Lookup = bounding box + even-odd point-in-polygon.
 */
interface Part { minX: number; maxX: number; minZ: number; maxZ: number; rings: Float64Array[] }
export interface RegionFile { level: string; names: string[]; polys: number[][][][] }

export class BdRegions {
  readonly level: string;
  private names: string[];
  private parts: { name: number; part: Part }[] = [];

  constructor(f: RegionFile) {
    this.level = f.level;
    this.names = f.names;
    f.polys.forEach((parts, ni) => {
      for (const rings of parts) {
        const rs = rings.map((r) => Float64Array.from(r));
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        const ex = rs[0];
        for (let i = 0; i < ex.length; i += 2) { minX = Math.min(minX, ex[i]); maxX = Math.max(maxX, ex[i]); minZ = Math.min(minZ, ex[i + 1]); maxZ = Math.max(maxZ, ex[i + 1]); }
        this.parts.push({ name: ni, part: { minX, maxX, minZ, maxZ, rings: rs } });
      }
    });
  }

  private static inRing(r: Float64Array, x: number, z: number): boolean {
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Name of the region that holds (x, z), or null (sea, foreign land, a gap between simplified borders). */
  at(x: number, z: number): string | null {
    for (const { name, part } of this.parts) {
      if (x < part.minX || x > part.maxX || z < part.minZ || z > part.maxZ) continue;
      if (!BdRegions.inRing(part.rings[0], x, z)) continue;
      let hole = false;
      for (let k = 1; k < part.rings.length && !hole; k++) hole = BdRegions.inRing(part.rings[k], x, z);
      if (!hole) return this.names[name];
    }
    return null;
  }
}

let divisions: BdRegions | null = null;
let districts: BdRegions | null = null;
export function setBdRegions(d: BdRegions | null, dist: BdRegions | null): void { divisions = d; districts = dist; }
export function getBdDivisions(): BdRegions | null { return divisions; }
export function getBdDistricts(): BdRegions | null { return districts; }
