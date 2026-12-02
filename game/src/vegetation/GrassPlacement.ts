import { getSites } from '../world/Sites';
import { Config } from '../core/Config';
import type { BdTerrain } from '../terrain/BdTerrain';
import type { TerrainSample } from '../terrain/Lakes';
import { Noise2D } from '../terrain/Noise';
import { hash2D, mulberry32 } from '../world/Seed';

const G = Config.vegetation.grass;

const smooth = (a: number, b: number, x: number): number => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/** Span (m) of the area the patch noise threshold is measured on (the noise has no border; this only fixes the quantile). */
const THRESHOLD_SPAN = 40_000;

/**
 * Ground of ONE tile on a regular grid (`grass.gridStep` m): height, "no grass here" (water, sea, foreign land, road) and a 0..1 grass multiplier
 * (beach). Sampling the terrain once per grid node and interpolating is far cheaper than sampling the terrain for every 0.5 m cell.
 */
class TileGround {
  readonly n: number;
  readonly step = G.gridStep;
  readonly h: Float32Array;
  /** 0..1: how much grass the node allows (0 = none: water, sea, foreign land, road, beach). */
  readonly mult: Float32Array;
  private ox = 0;
  private oz = 0;

  constructor() {
    this.n = Math.round(G.tile / this.step);
    this.h = new Float32Array((this.n + 1) * (this.n + 1));
    this.mult = new Float32Array((this.n + 1) * (this.n + 1));
  }

  fill(terrain: BdTerrain, s: TerrainSample, ox: number, oz: number): void {
    this.ox = ox;
    this.oz = oz;
    const m = terrain.map;
    const w = this.n + 1;
    for (let j = 0; j <= this.n; j++) {
      for (let i = 0; i <= this.n; i++) {
        const x = ox + i * this.step;
        const z = oz + j * this.step;
        terrain.sample(x, z, s);
        const k = j * w + i;
        this.h[k] = s.h;
        let mu = 1;
        if (!Number.isNaN(s.water) && s.h < s.water + 0.3) mu = 0; // water and its bank
        else if (s.h < 0.3) mu = 0;
        if (mu > 0 && terrain.roadWeight(x, z) > G.roadMax) mu = 0;
        if (mu > 0 && getSites()?.paved(x, z)) mu = 0; // A1: no grass on the airport runway / taxiways / aprons
        if (mu > 0 && m) {
          if (m.land(x, z) < 0.5 || m.foreign(x, z) >= 0.5) mu = 0; // sea / outside Bangladesh
          else mu = smooth(G.beachNone, G.beachFull, -m.coast(x, z)); // coast > 0 = sea side, < 0 = inland
        }
        this.mult[k] = mu;
      }
    }
  }

  /** Ground at world (x, z) inside the tile: height, grass multiplier (the smallest of the 4 corners = no grass touches water / roads), slope (rise / run). */
  at(x: number, z: number, out: { h: number; mult: number; slope: number; gx: number; gz: number }): void {
    const w = this.n + 1;
    const u = (x - this.ox) / this.step;
    const v = (z - this.oz) / this.step;
    const i = Math.min(this.n - 1, Math.max(0, Math.floor(u)));
    const j = Math.min(this.n - 1, Math.max(0, Math.floor(v)));
    const fx = Math.min(1, Math.max(0, u - i));
    const fz = Math.min(1, Math.max(0, v - j));
    const k = j * w + i;
    const h00 = this.h[k], h10 = this.h[k + 1], h01 = this.h[k + w], h11 = this.h[k + w + 1];
    const a = h00 + (h10 - h00) * fx;
    const b = h01 + (h11 - h01) * fx;
    out.h = a + (b - a) * fz;
    out.gx = ((h10 - h00) * (1 - fz) + (h11 - h01) * fz) / this.step;
    out.gz = ((h01 - h00) * (1 - fx) + (h11 - h10) * fx) / this.step;
    out.slope = Math.hypot(out.gx, out.gz);
    out.mult = Math.min(this.mult[k], this.mult[k + 1], this.mult[k + w], this.mult[k + w + 1]);
  }
}

/**
 * GRASS PLACEMENT of the Bangladesh map (Step T3a). Tufts of ONE tile (`grass.tile` m square) on a fixed global grid of small cells
 * (`grass.cell`), one random stream per cell, so a tuft is always at the same place whichever tile asks (a coarse LOD ring is a subset of the fine one).
 * Meadow PATCHES (noise) with a little bare soil between; none on water, the sea, foreign land, beach, roads, steep or very high ground.
 * Big bunch grass (clumps) on their own coarser grid. Every tuft carries a flag (last float) for the model choice in GrassManager:
 * 0 = meadow tuft, 1 = clump, 4 = extra dense single grass (never a flower).
 * Runs in the main thread (one tile per call, about 1000 terrain samples); a Web Worker version is a later step.
 */
export class GrassPlacer {
  private meadow: Noise2D;
  private patchNoise: Noise2D;
  private sample: TerrainSample;
  private ground = new TileGround();
  private gAt = { h: 0, mult: 0, slope: 0, gx: 0, gz: 0 };
  private thr = 0;
  private thrKey = -1;
  /** Quality preset: chance multiplier (1 = every tuft). */
  mul = 1;
  /** Single tufts per accepted meadow cell (Quality preset; Config.vegetation.grass.dense). */
  dense = G.dense;

  constructor(private terrain: BdTerrain, private seed: number) {
    this.meadow = new Noise2D((seed ^ 0x3b9d27a1) >>> 0);
    this.patchNoise = new Noise2D((seed ^ 0x2f6b1d37) >>> 0);
    this.sample = terrain.makeSample();
  }

  /** Noise value (about -1..1) above which the land is in a patch: the upper `coverage` share of the noise (found once per setting from the seed). */
  private threshold(): number {
    const P = G.patch;
    const key = P.coverage * 1000 + P.scale;
    if (key !== this.thrKey) {
      const n = 90;
      const step = THRESHOLD_SPAN / n;
      const vals = new Float32Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) vals[j * n + i] = this.patchNoise.fbm((-THRESHOLD_SPAN / 2 + (i + 0.5) * step + 13.7) / P.scale, (-THRESHOLD_SPAN / 2 + (j + 0.5) * step - 9.1) / P.scale, 2);
      vals.sort();
      this.thr = vals[Math.min(n * n - 1, Math.max(0, Math.floor((1 - P.coverage) * n * n)))];
      this.thrKey = key;
    }
    return this.thr;
  }

  /** Patch value 0 (bare soil) .. 1 (core of a patch) at world (x, z). */
  patchAt(x: number, z: number): number {
    const P = G.patch;
    if (P.coverage >= 1) return 1;
    const t = this.threshold();
    return smooth(t, t + P.edge, this.patchNoise.fbm(x / P.scale, z / P.scale, 2));
  }

  /** Tufts and clumps of tile (tx, tz), tile-local coordinates, GRASS_STRIDE (8) floats each: x, y, z, scale, yaw, tint, dry, flag. */
  place(tx: number, tz: number, stride = 1): Float32Array {
    const ox = tx * G.tile;
    const oz = tz * G.tile;
    this.ground.fill(this.terrain, this.sample, ox, oz);
    const out: number[] = [];
    this.placeTufts(tx, tz, stride, ox, oz, out);
    this.placeClumps(tx, tz, stride, ox, oz, out);
    return new Float32Array(out);
  }

  private dryOf(h: number, rDry: number): number {
    return Math.min(1, Math.max(0, smooth(G.dryFrom, G.dryTo, h) + (rDry - 0.5) * 0.2));
  }

  private placeTufts(tx: number, tz: number, stride: number, ox: number, oz: number, out: number[]): void {
    const per = Math.round(G.tile / G.cell);
    const gx0 = tx * per;
    const gz0 = tz * per;
    const P = G.patch;
    const ga = this.gAt;
    const top = G.maxChance * this.mul * P.density; // no cell can have a higher chance than this: most cells stop at the first test

    // stride > 1 (far LOD rings): only every stride-th cell of the global cell grid, so these tufts are exactly a subset of the full tile
    for (let j = 0; j < per; j += stride) {
      for (let i = 0; i < per; i += stride) {
        const rng = mulberry32(hash2D(this.seed ^ 0x6a55c, gx0 + i, gz0 + j));
        const roll = rng();
        const jx = rng();
        const jz = rng();
        const rScale = rng();
        const rYaw = rng();
        const rTint = rng();
        const rDry = rng();
        if (roll >= top) continue;
        const x = ox + (i + jx) * G.cell;
        const z = oz + (j + jz) * G.cell;

        // 1. chance from the meadow noise only: never a tuft outside a patch, fewer and smaller at its rim
        const patch = this.patchAt(x, z);
        if (patch < P.minValue) continue;
        const rim = smooth(P.minValue, P.coreAt, patch); // 0 at the rim .. 1 in the core
        const lush = smooth(-0.35, 0.25, this.meadow.fbm(x / 45, z / 45, 2));
        let chance = (G.minChance + (G.maxChance - G.minChance) * lush) * this.mul * P.density * rim;
        if (roll >= chance) continue;

        // 2. ground tests (water, sea, beach, road, height, slope)
        this.ground.at(x, z, ga);
        chance *= ga.mult * (1 - smooth(G.heightFadeStart, G.heightFadeEnd, ga.h));
        if (roll >= chance) continue;
        if (ga.slope >= G.maxSlope) continue;
        chance *= 1 - smooth(G.slopeFadeFrom, G.maxSlope, ga.slope);
        if (roll >= chance) continue;

        const h = ga.h;
        const dry = this.dryOf(h, rDry);
        const edge = P.edgeScale + (1 - P.edgeScale) * rim;
        out.push(x - ox, h - 0.03, z - oz, (0.55 + 0.95 * rScale ** 1.5) * edge, rYaw * Math.PI * 2, 0.85 + rTint * 0.3, dry, 0);

        // DENSE single grass: extra tufts in the same cell (flag 4 = never a flower). Their random numbers come after the first seven, one fixed set of
        // five per extra, so extra k is always the same tuft and a far ring (fewer extras) is a subset of the near ring.
        const total = stride === 1 ? this.dense : 1;
        const extras = total - 1; // may be fractional (4.5 -> 3.5 extras: the last one only in some cells)
        if (extras > 0) {
          const gx = ga.gx;
          const gz = ga.gz;
          for (let k = 0; k < Math.ceil(extras); k++) {
            const ex = rng();
            const ez = rng();
            const es = rng();
            const ey = rng();
            const et = rng();
            if (k + 1 > extras && (ex * 13.7) % 1 >= extras - k) continue; // the fractional last extra
            const dx = (ex - jx) * G.cell;
            const dz = (ez - jz) * G.cell;
            out.push(x - ox + dx, h + gx * dx + gz * dz - 0.03, z - oz + dz, (0.55 + 0.95 * es ** 1.5) * edge, ey * Math.PI * 2, 0.85 + et * 0.3, dry, 4);
          }
        }
      }
    }
  }

  /** Big bunch grass (tussocks), only inside patches, on their own grid (`clump.cell`). Flag 1. */
  private placeClumps(tx: number, tz: number, stride: number, ox: number, oz: number, out: number[]): void {
    const C = G.clump;
    const lod = G.lods.find((l) => l.stride === stride);
    const cs = lod ? lod.clumpStride : 1;
    const per = Math.round(G.tile / C.cell);
    const gx0 = tx * per;
    const gz0 = tz * per;
    const P = G.patch;
    const ga = this.gAt;
    const top = P.clumpChance * this.mul;
    for (let j = 0; j < per; j += cs) {
      for (let i = 0; i < per; i += cs) {
        const rng = mulberry32(hash2D(this.seed ^ 0x7c1a9, gx0 + i, gz0 + j));
        const roll = rng();
        const jx = rng();
        const jz = rng();
        const rScale = rng();
        const rYaw = rng();
        const rTint = rng();
        const rDry = rng();
        if (roll >= top) continue;
        const x = ox + (i + jx) * C.cell;
        const z = oz + (j + jz) * C.cell;

        const patch = this.patchAt(x, z);
        if (patch < P.minValue) continue;
        const rim = smooth(P.minValue, P.coreAt, patch);
        let chance = P.clumpChance * smooth(0.25, 0.85, patch) * this.mul;
        if (roll >= chance) continue;

        this.ground.at(x, z, ga);
        chance *= ga.mult * (1 - smooth(G.heightFadeStart, G.heightFadeEnd, ga.h));
        if (roll >= chance) continue;
        if (ga.slope >= G.maxSlope) continue;
        chance *= 1 - smooth(G.slopeFadeFrom, G.maxSlope, ga.slope);
        if (roll >= chance) continue;

        out.push(x - ox, ga.h - 0.03, z - oz, (0.75 + 0.7 * rScale ** 1.2) * (P.edgeScale + (1 - P.edgeScale) * rim), rYaw * Math.PI * 2, 0.85 + rTint * 0.3, this.dryOf(ga.h, rDry), 1);
      }
    }
  }
}
