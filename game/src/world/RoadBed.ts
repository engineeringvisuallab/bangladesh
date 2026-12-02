import { Config } from '../core/Config';

/**
 * ROAD BED, WHOLE COUNTRY (Step RD-2). One system for every road in Bangladesh (the Shimabari package roads are gone, Shimabari is not special).
 *
 * Input: every road line with the CROWN HEIGHT of each vertex (metres above sea level, same datum as the terrain), made offline by
 * tools/preprocess/make_road_profiles.py (public/data/roads/prof/z_<tile>.json) with the three height rules of road_design.json:
 * city = almost ground level, open land = class height (highway 3-10 m ... village road 0.5-2 m), hill = follows the hill.
 *
 * Cross-section from the centre line outwards (`d` = distance from the centre line):
 *   crown (flat, up to the half width `hw`)  ->  shoulder (`shoulder` m, falls `camber` m)  ->  side slope
 *   FILL (road above the ground):  slope falls 1 : fillSlope until it is `fillHighFromM` m below the crown, then 1 : fillSlopeHigh, until it meets the ground
 *   CUT  (road below the ground):  slope rises 1 : cutSlope until it meets the ground
 *     h = min( max( natural, fillSurface ), cutSurface )
 * OVERLAP: lines are applied from the lowest class to the highest, so a higher class always wins at its own crown.
 * Water: where the natural ground is under water nothing is changed (BdTerrain.sample skips it); near rivers the effect fades out (riverFadeFrom..To).
 * The bed is part of the terrain function (BdTerrain.sample), so chunk meshes, Rapier ground, cars, trees and the road ribbon all agree.
 * Lines are added by RoadLines when a road tile and its profile tile have arrived; a chunk is built only after that (RoadLines.ensure).
 */
interface Seg { ax: number; az: number; bx: number; bz: number; len: number; ya: number; yb: number; hw: number; reach: number; pri: number }

const CELL = 64;
const MAX_PIECE = 40;
const key = (ix: number, iz: number): number => (ix + 4096) * 8192 + (iz + 4096);

export interface BedOptions {
  enabled: boolean;
  shoulder: number;
  camber: number;
  fillSlope: number;
  fillSlopeHigh: number;
  fillHighFromM: number;
  cutSlope: number;
  minReach: number;
  riverFadeFrom: number;
  riverFadeTo: number;
}

export class RoadBed {
  private grid = new Map<number, Seg[]>();
  private dirty = new Set<number>();
  /** Natural ground height at (x, z) WITHOUT the bed, NaN when the place is under water (set by BdTerrain.attachBed). */
  ground: (x: number, z: number) => number = () => NaN;
  pieces = 0;
  readonly opt: BedOptions;

  constructor(opt: BedOptions = Config.roadBed) { this.opt = opt; }

  private fillDrop(dp: number): number {
    const O = this.opt, br = O.fillHighFromM * O.fillSlope;
    return dp <= br ? dp / O.fillSlope : O.fillHighFromM + (dp - br) / O.fillSlopeHigh;
  }
  private fillRun(drop: number): number {
    const O = this.opt;
    return drop <= O.fillHighFromM ? drop * O.fillSlope : O.fillHighFromM * O.fillSlope + (drop - O.fillHighFromM) * O.fillSlopeHigh;
  }

  /** Adds one road line: vertices (game metres), crown per vertex (m above sea), `cls` = priority (smaller = higher class, wins), `hw` = paved half width (m). Segments are cut into pieces of at most 40 m. */
  addLine(cls: number, hw: number, xs: ArrayLike<number>, zs: ArrayLike<number>, crown: ArrayLike<number>): void {
    const n = xs.length;
    for (let i = 0; i + 1 < n; i++) {
      const len = Math.hypot(xs[i + 1] - xs[i], zs[i + 1] - zs[i]);
      if (len < 0.01) continue;
      const m = Math.max(1, Math.ceil(len / MAX_PIECE));
      let px = xs[i], pz = zs[i], py = crown[i];
      for (let k = 1; k <= m; k++) {
        const t = k / m;
        const qx = xs[i] + (xs[i + 1] - xs[i]) * t, qz = zs[i] + (zs[i + 1] - zs[i]) * t, qy = crown[i] + (crown[i + 1] - crown[i]) * t;
        this.addSeg(px, pz, py, qx, qz, qy, hw, cls);
        px = qx; pz = qz; py = qy;
      }
    }
  }

  private addSeg(ax: number, az: number, ya: number, bx: number, bz: number, yb: number, hw: number, pri: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) return;
    const O = this.opt;
    let fill = 0, cut = 0, dry = false;
    for (let k = 0; k <= 2; k++) {
      const t = k / 2, g = this.ground(ax + (bx - ax) * t, az + (bz - az) * t);
      if (Number.isNaN(g)) continue;
      dry = true;
      const dy = ya + (yb - ya) * t - g;
      if (dy > fill) fill = dy;
      if (-dy > cut) cut = -dy;
    }
    if (!dry) return;
    const reach = hw + O.shoulder + Math.max(this.fillRun(fill * 1.15 + 0.3), cut * 1.15 * O.cutSlope + 0.5, O.minReach) + 1;
    const s: Seg = { ax, az, bx, bz, len, ya, yb, hw, reach, pri };
    const x0 = Math.floor((Math.min(ax, bx) - reach) / CELL), x1 = Math.floor((Math.max(ax, bx) + reach) / CELL);
    const z0 = Math.floor((Math.min(az, bz) - reach) / CELL), z1 = Math.floor((Math.max(az, bz) + reach) / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = key(ix, iz);
      const l = this.grid.get(k);
      if (l) { l.push(s); this.dirty.add(k); } else this.grid.set(k, [s]);
    }
    this.pieces++;
  }

  /** Ground height at (x, z) given the natural height `nat`: embankment where the road is above the ground, cutting where below, else `nat`. Cheap when no road is near. */
  apply(x: number, z: number, nat: number): number {
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    const cell = this.grid.get(k);
    if (!cell) return nat;
    if (this.dirty.has(k)) { cell.sort((a, b) => b.pri - a.pri); this.dirty.delete(k); } // lowest class first, highest class last (wins)
    const O = this.opt;
    let h = nat;
    for (const s of cell) {
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      let t = ((x - s.ax) * dx + (z - s.az) * dz) / (s.len * s.len);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
      if (d >= s.reach) continue;
      const crown = s.ya + (s.yb - s.ya) * t;
      let fill: number, cut: number;
      if (d <= s.hw) { fill = crown; cut = crown; }
      else if (d <= s.hw + O.shoulder) { fill = cut = crown - O.camber * ((d - s.hw) / O.shoulder); }
      else {
        const dp = d - s.hw - O.shoulder;
        fill = crown - O.camber - this.fillDrop(dp);
        cut = crown - O.camber + dp / O.cutSlope;
      }
      if (h < fill) h = fill;
      if (h > cut) h = cut;
    }
    return h;
  }
}
