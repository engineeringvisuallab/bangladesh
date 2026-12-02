import { Config } from '../core/Config';
import { getSites } from '../world/Sites';
import { Noise2D } from './Noise';
import { seabedFactor } from './SeaBed';
import { BdMap, getBdMap } from './BdMap';
import type { BdDem } from './BdDem';
import type { TerrainSample } from './Lakes';
import { RoadNetwork } from '../roads';
import { getBdRoadLines } from '../roads/RoadLines';
import type { RoadBed } from '../world/RoadBed';

/**
 * BANGLADESH terrain function (Step 1: real shape, rivers and sea from the BD_Map shapefiles, APPROXIMATE hills).
 *
 * `heightAt(x, z)` / `sample(x, z, out)` stay the ONLY entry points the player, vehicles, cameras, physics and chunk builder use.
 * Ground = low delta plain (rises slowly towards the north) + approximate hill zones (Chattogram / Cox's Bazar / CHT, Sylhet) + tiny relief.
 * Rivers (Major_River) are carved into it with a water surface; outside the coast is sea with a gently sloping seabed.
 * Foreign land beyond the border is drawn as plain ground (the playable wall keeps the player inside).
 * There is NO elevation data yet: hills are generic zones, not surveyed heights. Real DEM later replaces `map.hill()`.
 */
export interface ElevationSource {
  /** Ground height in metres at game coordinates (x east, z south). */
  heightAt(x: number, z: number): number;
}

const sm = (a: number, b: number, x: number): number => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/** Satellite-patch lakes: depth below the water level at the middle, and how far the bank edge sits above it (m). */
const LAKE_DEPTH = 3, LAKE_BANK = 0.4;
const tmpLW = { f: 0, level: 0 };

export class BdTerrain implements ElevationSource {
  private noise = new Noise2D(Config.world.seed);
  private scratch: TerrainSample = { h: 0, water: NaN, fx: 0, fz: 0 };
  readonly map: BdMap | null;
  /** Flat roads (Step 2). */
  readonly roads = new RoadNetwork(Config.roads.testRoads ? Config.roads.list : []);
  /** Road embankment + cutting of every real road (Step RD-2); null = none (headless tests, switched off). Set by the WorldManager. */
  private bed: RoadBed | null = null;
  private baseScratch: TerrainSample = { h: 0, water: NaN, fx: 0, fz: 0 };

  constructor(map: BdMap | null = getBdMap()) {
    this.map = map;
  }

  makeSample(): TerrainSample {
    return { h: 0, water: NaN, fx: 0, fz: 0 };
  }

  /** Height of the delta plain (m) at game z (north is -z): very gently higher towards the north. */
  plainAt(z: number): number {
    const T = Config.terrain;
    const h = T.plainBase + T.plainSlopePerKm * (-z / 1000);
    return h < T.plainMin ? T.plainMin : h > T.plainMax ? T.plainMax : h;
  }

  /** River / water-body coverage 0..1 (colour and gameplay hints). */
  riverAt(x: number, z: number): number {
    return this.map ? this.map.river(x, z) : 0;
  }

  /** Approximate hill height above the plain (m). */
  hillAt(x: number, z: number): number {
    return this.map ? this.map.hill(x, z) : 0;
  }

  /**
   * Hill relief (m, +/-) added to the smooth map hill: big ridges and valleys (ridged noise, `hillReliefWave` m apart), medium spurs and small bumps.
   * Grows with the hill height, is 0 on the plain, and never digs deeper than the hill itself (so valleys stay above the plain).
   */
  private hillRelief(x: number, z: number, hill: number): number {
    const T = Config.terrain;
    const f = sm(T.hillReliefFrom, T.hillReliefFull, hill);
    const amp = Math.min(T.hillReliefMax, hill * T.hillReliefFrac) * f;
    const W = T.hillReliefWave;
    const ridge = this.noise.ridged(x / W + 31.7, z / W + 17.3, 4) - 0.42; // ridge lines / valleys
    const spur = this.noise.noise(x / (W * 0.3) + 5.1, z / (W * 0.3) + 9.4); // side spurs
    const bump = this.noise.noise(x / 70 + 2.2, z / 70 + 7.7); // small bumps
    const r = amp * (ridge * 0.9 + spur * 0.3 + bump * 0.03);
    const min = -hill * 0.85; // valley floor stays above the plain
    return r < min ? min : r;
  }

  /** Lowest DEM height (m, at least `dem.minH`) on a 3 x 3 stencil of +-700 m round (x, z): the valley floor / river surface the water level is taken from. */
  private valleyFloor(x: number, z: number, dem: BdDem): number {
    let lo = Infinity;
    for (let dx = -700; dx <= 700; dx += 700) for (let dz = -700; dz <= 700; dz += 700) { const h = dem.height(x + dx, z + dz); if (h < lo) lo = h; }
    return lo < Config.terrain.dem.minH ? Config.terrain.dem.minH : lo;
  }

  /** 0..1 how "inside a big river" the point is: mean river coverage on a ring of 8 points `riverRingM` round it. ~0 on a small river / bank, ~1 in the middle of a wide river (Padma, Jamuna, Meghna). */
  private riverInner(x: number, z: number, m: BdMap): number {
    const R = Config.terrain.riverRingM, d = R * 0.7071;
    return (m.river(x + R, z) + m.river(x - R, z) + m.river(x, z + R) + m.river(x, z - R)
      + m.river(x + d, z + d) + m.river(x - d, z + d) + m.river(x + d, z - d) + m.river(x - d, z - d)) * 0.125;
  }

  /** Switches the road bed on (RD-2). The bed gets the natural ground (no bed, NaN under water) to find how far its slopes reach. */
  attachBed(bed: RoadBed | null): void {
    this.bed = bed;
    if (bed) bed.ground = (x, z) => { const s = this.baseScratch; this.sampleBase(x, z, s); return Number.isNaN(s.water) ? s.h : NaN; };
  }

  /** Terrain height + water at (x, z), with the road embankment / cutting of the real roads (RD-2) on dry land. */
  sample(x: number, z: number, out: TerrainSample): void {
    this.sampleBase(x, z, out);
    if (!Number.isNaN(out.water)) return;
    const bed = this.bed;
    if (bed) {
      const nat = out.h, to = bed.apply(x, z, nat);
      if (to !== nat) {
        const B = bed.opt, rc = this.map ? this.map.river(x, z) : 0;
        const k = rc <= B.riverFadeFrom ? 1 : 1 - sm(B.riverFadeFrom, B.riverFadeTo, rc); // river banks fade back to the natural ground
        out.h = nat + (to - nat) * k;
      }
    }
    const sites = getSites(); // A1: airport pad = one level height, faded back to the ground over its blend
    if (sites) { const P = this.padTmp; sites.pad(x, z, P); if (P.w > 0) out.h += (P.y - out.h) * P.w; }
  }
  private readonly padTmp = { y: 0, w: 0 };

  /** Natural terrain height + water at (x, z), WITHOUT the road bed (RC-3b: the elevated decks need the real ground). */
  sampleNatural(x: number, z: number, out: TerrainSample): void { this.sampleBase(x, z, out); }

  /** The natural terrain (everything except the road bed). */
  private sampleBase(x: number, z: number, out: TerrainSample): void {
    const T = Config.terrain, m = this.map;
    out.fx = 0; out.fz = 0;
    const dem = m ? m.dem : null;
    const plain = dem ? Math.max(dem.height(x, z), T.dem.minH) : this.plainAt(z); // real elevation when loaded, else the approximate plain
    if (!m) { out.h = plain; out.water = NaN; return; }

    const landish = Math.max(m.land(x, z), m.foreign(x, z));
    const t = sm(0.3, 0.7, landish);
    const coast = m.coast(x, z); // > 0 sea side, < 0 inland

    // land
    let landH = plain;
    if (t > 0) {
      const hill = m.hill(x, z);
      const n = this.noise.noise(x / 700, z / 700) * 0.65 + this.noise.noise(x / 160, z / 160) * 0.25 + this.noise.noise(x / 40, z / 40) * 0.1;
      if (dem) { // the DEM already has the hills and ridges: only a little relief on the flat and fine bumps on the slopes (the DEM cell is 125 m)
        landH += n * Math.min(T.reliefAmp, plain * 0.4);
        if (hill > 20) landH += this.noise.noise(x / 60, z / 60) * Math.min(3, hill * 0.03);
        if (landH < T.dem.minH) landH = T.dem.minH;
      } else {
        landH += hill + n * T.reliefAmp;
        if (hill > 20) landH += this.noise.noise(x / 90, z / 90) * Math.min(8, hill * 0.05);
        if (hill > T.hillReliefFrom) landH += this.hillRelief(x, z, hill); // ridges + valleys on the hills (no more flat plateau)
      }
    }
    // sea floor: slopes gently away from the coast
    let seaDepth = T.seabedMin + Math.min(coast > 0 ? coast : 0, T.seabedFarM) * T.seabedSlope;
    if (t < 1 && coast > T.seabedVarStartM) { // Step T2: offshore the floor is no plain slope (shelves, banks, deeper patches)
      const w = sm(T.seabedVarStartM, T.seabedVarFullM, coast);
      seaDepth = Math.max(T.seabedMin, seaDepth * (1 + w * (seabedFactor(this.noise, x, z) - 1)));
    }
    const seaH = -seaDepth;
    let h = seaH + (landH - seaH) * t;
    let water = NaN;

    // rivers
    const r = m.river(x, z) * sm(0, 0.25, landish);
    if (r > 0.02) {
      const din = coast < 0 ? -coast : 0;
      let lvl: number;
      if (dem) { // real elevation: the river runs at the valley floor round here (lowest DEM value within ~700 m, so it is smooth across the river), at most `riverMaxDrop` m under it
        const rb = this.valleyFloor(x, z, dem);
        lvl = Math.max(Math.min(rb * T.riverLevelFactor, din * T.riverLevelPerM), rb - T.dem.riverMaxDrop);
      } else lvl = Math.min(plain * T.riverLevelFactor, din * T.riverLevelPerM);
      // depth (v0.25): small rivers `riverDepth`, wide rivers up to `riverDepthWide` m; deepest in the middle, slow thalweg variation along the river
      const inner = this.riverInner(x, z, m);
      const wide = sm(0.1, 0.8, inner);
      const thal = 1 + 0.25 * this.noise.noise(x / 900 + 3.3, z / 900 + 8.1);
      const depth = (T.riverDepth + (T.riverDepthWide - T.riverDepth) * wide) * thal * (0.55 + 0.45 * sm(0.2, 0.9, inner + r * 0.5));
      const bed = lvl - T.riverBank - depth * sm(0.35, 1, r);
      const k = sm(0.08, 0.6, r);
      if (bed < h) h += (bed - h) * k;
      if (r > 0.1 && h < lvl) { water = lvl; out.fz = T.riverFlow; }
    }
    // lakes / ponds of the satellite patches (LocalWater): carved like a river, one flat water level per water body
    const lw = m.localWater;
    if (lw && t > 0.5 && lw.sample(x, z, tmpLW)) {
      const bed = tmpLW.level - LAKE_BANK - LAKE_DEPTH * sm(0.35, 1, tmpLW.f), k = sm(0.08, 0.6, tmpLW.f);
      if (bed < h) h += (bed - h) * k;
      if (tmpLW.f > 0.15 && h < tmpLW.level) { water = tmpLW.level; out.fx = 0; out.fz = 0; }
    }
    if (Number.isNaN(water) && h < T.seaLevel) water = T.seaLevel;
    // flat road: the ground is levelled to the plain height + lift, blending down over the shoulder (never in water)
    if (Number.isNaN(water)) {
      const rw = this.roads.weightAt(x, z);
      if (rw > 0) h += ((dem ? plain : plain + (m ? m.hill(x, z) : 0)) + Config.roads.lift - h) * rw * rw * (3 - 2 * rw);
    }
    out.h = h;
    out.water = water;
  }

  /** 0..1 how much the point belongs to a road (1 = road surface, falls off over the shoulder). */
  roadWeight(x: number, z: number): number {
    const t = this.roads.weightAt(x, z);
    if (t >= 1) return 1;
    const rl = getBdRoadLines(); // real roads (Step 2g): paved width + verge
    return rl ? Math.max(t, rl.surfaceWeight(x, z)) : t;
  }

  /** Surface kind under (x, z): 0 natural ground, 1 asphalt, 2 gravel. */
  surfaceAt(x: number, z: number): number {
    const w = this.roadWeight(x, z);
    return w >= 0.99 ? 1 : w > 0.05 ? 2 : 0;
  }

  heightAt(x: number, z: number): number {
    this.sample(x, z, this.scratch);
    return this.scratch.h;
  }
}
