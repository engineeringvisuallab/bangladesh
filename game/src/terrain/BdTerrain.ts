import { Config } from '../core/Config';
import { Noise2D } from './Noise';
import type { TerrainSample } from './Lakes';

/**
 * BANGLADESH terrain function (placeholder, replaceable).
 *
 * `heightAt(x, z)` / `sample(x, z, out)` are the ONLY entry points the player, vehicles, cameras, physics and chunk builder use.
 * Today the ground is a procedural low-relief delta plain (a few metres of relief, a test river, a test lake, a test highway),
 * so every system can be tested. When the real data arrives (see PROJECT_STEPS.md, steps B2-B4), swap the three SOURCES below
 * for DEM sampling + river / water-body polygons + the road graph. Nothing else in the game has to change.
 */
export interface ElevationSource {
  /** Ground height in metres at game coordinates (x east, z south). */
  heightAt(x: number, z: number): number;
}

export interface WaterBody {
  /** Water surface height at (x, z) if this body covers the point (ground is carved below it), else NaN. */
  levelAt(x: number, z: number): number;
  /** How much the ground is lowered at (x, z) (m, >= 0). */
  carveAt(x: number, z: number): number;
  /** Flow velocity at (x, z), written to out (m/s). */
  flowAt(x: number, z: number, out: { fx: number; fz: number }): void;
}

/** Test highway: straight N-S road at x = ROAD_X. Replaced by the road network. */
export const TEST_ROAD = { x: 250, halfWidth: 7, shoulder: 4, z0: -9000, z1: 9000 };

const WATER_LEVEL = 3.2;

/** Meandering test river east of the spawn. */
class TestRiver implements WaterBody {
  centreX(z: number): number { return 900 + 160 * Math.sin(z / 900) + 60 * Math.sin(z / 310 + 1.3); }
  private dist(x: number, z: number): number { return Math.abs(x - this.centreX(z)); }
  private width(z: number): number { return 48 + 14 * Math.sin(z / 1300 + 0.6); }
  levelAt(x: number, z: number): number {
    return this.dist(x, z) < this.width(z) ? WATER_LEVEL : NaN;
  }
  carveAt(x: number, z: number): number {
    const w = this.width(z), d = this.dist(x, z);
    const reach = w * 1.8;
    if (d >= reach) return 0;
    const t = 1 - d / reach;
    return 7.5 * t * t * (3 - 2 * t);
  }
  flowAt(x: number, z: number, out: { fx: number; fz: number }): void {
    const d = this.dist(x, z), w = this.width(z);
    if (d > w) { out.fx = 0; out.fz = 0; return; }
    const slope = (this.centreX(z + 1) - this.centreX(z - 1)) / 2;
    const k = 0.9 / Math.hypot(slope, 1);
    out.fx = slope * k; out.fz = k;
  }
}

/** Round test lake with a swimmable depth. */
class TestLake implements WaterBody {
  constructor(private cx: number, private cz: number, private r: number) {}
  levelAt(x: number, z: number): number { return Math.hypot(x - this.cx, z - this.cz) < this.r ? WATER_LEVEL : NaN; }
  carveAt(x: number, z: number): number {
    const d = Math.hypot(x - this.cx, z - this.cz), reach = this.r * 1.5;
    if (d >= reach) return 0;
    const t = 1 - d / reach;
    return 6.5 * t * t * (3 - 2 * t);
  }
  flowAt(_x: number, _z: number, out: { fx: number; fz: number }): void { out.fx = 0; out.fz = 0; }
}

export class BdTerrain implements ElevationSource {
  private noise = new Noise2D(Config.world.seed);
  readonly waters: WaterBody[] = [new TestRiver(), new TestLake(-1300, 1000, 240), new TestLake(-300, -2100, 130)];
  private scratch: TerrainSample = { h: 0, water: NaN, fx: 0, fz: 0 };
  private flow = { fx: 0, fz: 0 };

  makeSample(): TerrainSample {
    return { h: 0, water: NaN, fx: 0, fz: 0 };
  }

  /** Natural ground before water carving and roads (replace with DEM sampling). */
  private natural(x: number, z: number): number {
    const T = Config.terrain;
    const n = this.noise.noise(x / 700, z / 700) * 0.65 + this.noise.noise(x / 160, z / 160) * 0.25 + this.noise.noise(x / 40, z / 40) * 0.1;
    return T.baseHeight + n * T.reliefAmp;
  }

  /** 0..1 how much the point belongs to the test highway (1 = road surface, falls off over the shoulder). */
  roadWeight(x: number, z: number): number {
    const R = TEST_ROAD;
    if (z < R.z0 || z > R.z1) return 0;
    const d = Math.abs(x - R.x);
    if (d <= R.halfWidth) return 1;
    if (d >= R.halfWidth + R.shoulder) return 0;
    return 1 - (d - R.halfWidth) / R.shoulder;
  }

  /** Centre-line dash on the test road (colour only). */
  roadDash(x: number, z: number): boolean {
    return Math.abs(x - TEST_ROAD.x) < 0.15 && ((z % 12) + 12) % 12 < 6;
  }

  sample(x: number, z: number, out: TerrainSample): void {
    let h = this.natural(x, z);
    let water = NaN;
    out.fx = 0; out.fz = 0;
    for (const w of this.waters) {
      const c = w.carveAt(x, z);
      if (c > 0) h -= c;
      const lv = w.levelAt(x, z);
      if (!Number.isNaN(lv)) {
        water = lv;
        w.flowAt(x, z, this.flow);
        out.fx = this.flow.fx; out.fz = this.flow.fz;
      }
    }
    const rw = this.roadWeight(x, z);
    if (rw > 0) {
      const roadH = Config.terrain.baseHeight + 0.35; // road sits a little above the plain; the shoulder blends down to the natural ground
      h = h + (roadH - h) * rw * rw * (3 - 2 * rw);
    }
    out.h = h;
    out.water = water;
  }

  /** Surface kind under (x, z): 0 natural ground, 1 asphalt, 2 gravel. Real road data replaces this (step B4). */
  surfaceAt(x: number, z: number): number {
    const w = this.roadWeight(x, z);
    return w >= 0.99 ? 1 : w > 0.05 ? 2 : 0;
  }

  heightAt(x: number, z: number): number {
    this.sample(x, z, this.scratch);
    return this.scratch.h;
  }
}
