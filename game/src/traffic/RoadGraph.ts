import type { TrafficLine } from '../roads/RoadLines';

/**
 * TRAFFIC ROAD GRAPH (lean version, Step 2a). There is no global graph: every road line is added as its tile streams in
 * (RoadLines.setTrafficSink). Two grids make it cheap:
 *  - a coarse grid (250 m) of lines, to find a road near a random spot (spawning),
 *  - a fine grid (6 m) of line vertices, to find the other roads that share a node (junctions: OSM splits ways at crossings).
 * Only roads a car can drive on are kept (no footpath / cycleway / steps).
 */

/** OSM highway types that carry cars, with a cruise speed (m/s). */
const CAR_SPEED: Record<string, number> = {
  motorway: 22, motorway_link: 14, trunk: 20, trunk_link: 13, primary: 17, primary_link: 12, secondary: 14, secondary_link: 11,
  tertiary: 12, tertiary_link: 10, unclassified: 9, residential: 8, living_street: 5, service: 5, road: 8, track: 4,
};
/** No highway type in the file: use the class (0 primary, 1 secondary, 2 other road, 3 trail). */
const CLASS_SPEED = [17, 14, 9];

export interface GLine {
  id: number;
  /** Class 0..2 (3 = trail, never kept). */
  c: number;
  /** OSM highway type (secondary, residential ...) when the tile has it; the building planner tells main roads from housing streets with it. */
  hn?: string;
  /** Cruise speed (m/s). */
  speed: number;
  halfWidth: number;
  divided: boolean;
  bridge: boolean;
  xs: number[];
  zs: number[];
  length: number;
}

export interface VertexRef { line: GLine; i: number }

export interface RoadSpot { line: GLine; i: number; x: number; z: number; dx: number; dz: number }

/** Size (m) of the coarse grid cells: `cellLines` / the building placer use the same cells. */
export const GRAPH_CELL = 250;
const COARSE = GRAPH_CELL;
const FINE = 6;

export class RoadGraph {
  readonly lines = new Map<number, GLine>();
  private coarse = new Map<number, GLine[]>();
  private fine = new Map<number, VertexRef[]>();

  get count(): number { return this.lines.size; }

  /** Lines that touch the coarse cell (cx, cz) (cell = GRAPH_CELL m). */
  cellLines(cx: number, cz: number): GLine[] {
    return this.coarse.get(key(cx, cz)) ?? [];
  }

  /** Smallest (distance to a road centre line - its half width) over the roads within `maxD` m of (x, z); `maxD` if none. Negative = on a road. */
  clearance(x: number, z: number, maxD = 40): number {
    let best = maxD;
    const c0x = Math.floor((x - maxD) / COARSE), c1x = Math.floor((x + maxD) / COARSE);
    const c0z = Math.floor((z - maxD) / COARSE), c1z = Math.floor((z + maxD) / COARSE);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      const cell = this.coarse.get(key(cx, cz));
      if (!cell) continue;
      for (const L of cell) {
        for (let i = 0; i + 1 < L.xs.length; i++) {
          const ax = L.xs[i], az = L.zs[i], sx = L.xs[i + 1] - ax, sz = L.zs[i + 1] - az;
          const sl2 = sx * sx + sz * sz;
          if (sl2 < 0.01) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / sl2));
          const d = Math.hypot(ax + sx * t - x, az + sz * t - z) - L.halfWidth;
          if (d < best) best = d;
        }
      }
    }
    return best;
  }

  /** The point of a road nearest to (x, z) within `maxD` m (bridges and fast roads excluded), or null. */
  nearestSpot(x: number, z: number, maxD: number): RoadSpot | null {
    let best: RoadSpot | null = null, bd = maxD;
    const c0x = Math.floor((x - maxD) / COARSE), c1x = Math.floor((x + maxD) / COARSE);
    const c0z = Math.floor((z - maxD) / COARSE), c1z = Math.floor((z + maxD) / COARSE);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      for (const L of this.coarse.get(key(cx, cz)) ?? []) {
        if (L.bridge || L.speed >= 20) continue;
        for (let i = 0; i + 1 < L.xs.length; i++) {
          const ax = L.xs[i], az = L.zs[i], sx = L.xs[i + 1] - ax, sz = L.zs[i + 1] - az, sl = Math.hypot(sx, sz);
          if (sl < 0.5) continue;
          const t = Math.max(0, Math.min(sl, ((x - ax) * sx + (z - az) * sz) / sl));
          const px = ax + (sx / sl) * t, pz = az + (sz / sl) * t;
          const d = Math.hypot(px - x, pz - z);
          if (d < bd) { bd = d; best = { line: L, i, x: px, z: pz, dx: sx / sl, dz: sz / sl }; }
        }
      }
    }
    return best;
  }

  /** Called for every line of a new tile. */
  add(t: TrafficLine): void {
    let speed: number | undefined;
    if (t.hn !== undefined) speed = CAR_SPEED[t.hn];
    else if (t.c <= 2) speed = CLASS_SPEED[t.c];
    if (speed === undefined || this.lines.has(t.id) || t.xs.length < 2) return;
    const line: GLine = { id: t.id, c: t.c, hn: t.hn, speed, halfWidth: t.halfWidth, divided: t.median > 0, bridge: t.bridge, xs: t.xs, zs: t.zs, length: t.length };
    this.lines.set(t.id, line);
    const seen = new Set<number>();
    for (let i = 0; i < line.xs.length; i++) {
      const ck = key(Math.floor(line.xs[i] / COARSE), Math.floor(line.zs[i] / COARSE));
      if (!seen.has(ck)) { seen.add(ck); const a = this.coarse.get(ck); if (a) a.push(line); else this.coarse.set(ck, [line]); }
      const fk = key(Math.floor(line.xs[i] / FINE), Math.floor(line.zs[i] / FINE));
      const f = this.fine.get(fk);
      if (f) f.push({ line, i }); else this.fine.set(fk, [{ line, i }]);
    }
  }

  /** Vertices of OTHER lines within `r` m of (x, z): the roads that join here. */
  joins(x: number, z: number, exclude: GLine, r = 3.5, out: VertexRef[] = []): VertexRef[] {
    out.length = 0;
    const cx = Math.floor(x / FINE), cz = Math.floor(z / FINE);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const f = this.fine.get(key(cx + a, cz + b));
      if (!f) continue;
      for (const v of f) {
        if (v.line === exclude) continue;
        if (Math.hypot(v.line.xs[v.i] - x, v.line.zs[v.i] - z) <= r) out.push(v);
      }
    }
    return out;
  }

  /**
   * A random point on a road between `rMin` and `rMax` metres from (px, pz), or null (tries a few random bearings).
   * `ok` can reject a spot (for example no ground collider there yet).
   */
  randomSpot(px: number, pz: number, rMin: number, rMax: number, ok: (x: number, z: number) => boolean, tries = 10): RoadSpot | null {
    for (let n = 0; n < tries; n++) {
      const ang = Math.random() * Math.PI * 2;
      const r = rMin + Math.random() * (rMax - rMin);
      const qx = px + Math.cos(ang) * r, qz = pz + Math.sin(ang) * r;
      const cell = this.coarse.get(key(Math.floor(qx / COARSE), Math.floor(qz / COARSE)));
      if (!cell) continue;
      let best: RoadSpot | null = null, bd = 45;
      for (const L of cell) {
        for (let i = 0; i + 1 < L.xs.length; i++) {
          const ax = L.xs[i], az = L.zs[i], bx = L.xs[i + 1], bz = L.zs[i + 1];
          const sx = bx - ax, sz = bz - az, sl = Math.hypot(sx, sz);
          if (sl < 0.5) continue;
          const t = Math.max(0, Math.min(sl, ((qx - ax) * sx + (qz - az) * sz) / sl));
          const x = ax + (sx / sl) * t, z = az + (sz / sl) * t;
          const d = Math.hypot(x - qx, z - qz);
          if (d < bd) { bd = d; best = { line: L, i, x, z, dx: sx / sl, dz: sz / sl }; }
        }
      }
      if (best && !best.line.bridge && ok(best.x, best.z)) return best;
    }
    return null;
  }
}

function key(a: number, b: number): number {
  return (a + 32768) * 65536 + (b + 32768);
}
