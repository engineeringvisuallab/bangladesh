import { getSites } from '../world/Sites';
import { Config } from '../core/Config';
import type { BdTerrain } from '../terrain/BdTerrain';
import type { TerrainSample } from '../terrain/Lakes';
import { Noise2D } from '../terrain/Noise';
import { chunkOriginX, chunkOriginZ } from '../world/WorldGrid';
import { hash2D } from '../world/Seed';
import { getBdRoadLines } from '../roads/RoadLines';
import { TREE_KIND_COUNT, TreeKind, type TreeChunkData } from './TreeTypes';

const V = Config.vegetation.trees;

/** [kind, weight] lists. APPROXIMATION: there is no forest-type data yet, so the mix only follows the map (hills = forest, plain = village groves). */
const HILL_MIX: ReadonlyArray<readonly [number, number]> = [
  [TreeKind.sal, 0.2], [TreeKind.segun, 0.18], [TreeKind.koroi, 0.1], [TreeKind.shimul, 0.06], [TreeKind.bot, 0.003],
  [TreeKind.broadleaf, 0.14], [TreeKind.slender, 0.08], [TreeKind.bamboo, 0.12], [TreeKind.gum, 0.04], [TreeKind.gum2, 0.03], [TreeKind.palmyra, 0.03],
];
const VILLAGE_MIX: ReadonlyArray<readonly [number, number]> = [
  [TreeKind.coconut, 0.2], [TreeKind.datePalm, 0.08], [TreeKind.palmyra, 0.04], [TreeKind.banana, 0.14], [TreeKind.bamboo, 0.14],
  [TreeKind.koroi, 0.08], [TreeKind.broadleaf, 0.12], [TreeKind.vase, 0.06], [TreeKind.oak, 0.03], [TreeKind.bot, 0.003], [TreeKind.shimul, 0.02], [TreeKind.krishnachura, 0.03], [TreeKind.slender, 0.04],
];
const PLAIN_MIX: ReadonlyArray<readonly [number, number]> = [
  [TreeKind.palmyra, 0.2], [TreeKind.datePalm, 0.15], [TreeKind.broadleaf, 0.25], [TreeKind.koroi, 0.15], [TreeKind.bot, 0.004], [TreeKind.vase, 0.1], [TreeKind.coconut, 0.1],
];

function pick(mix: ReadonlyArray<readonly [number, number]>, u: number): number {
  let total = 0;
  for (const m of mix) total += m[1];
  let t = u * total;
  for (const m of mix) { t -= m[1]; if (t <= 0) return m[0]; }
  return mix[mix.length - 1][0];
}

/**
 * Trees of one chunk (Step T3b), made in the main thread from the Bangladesh map: land only (not river, sea, beach, foreign land, road corridor),
 * forest on the hills, village groves on the plain (noise patches), a few lone trees elsewhere. Deterministic: same seed + chunk = same trees.
 * Output: one Float32Array per kind (x y z scale yaw tint, chunk-local metres), see TreeTypes.
 */
export class TreePlacer {
  /** Quality preset: chance multiplier (1 = every tree of the set). */
  mul = 1;
  private village: Noise2D;
  private sample: TerrainSample;

  constructor(private terrain: BdTerrain, private seed: number) {
    this.village = new Noise2D((seed ^ 0x51a7c3e9) >>> 0);
    this.sample = terrain.makeSample();
  }

  /** Noise level above which the plain is a village grove: the upper `villageShare` of the noise values (found once from the seed, like the grass patches). */
  private thr: number | null = null;
  private threshold(): number {
    if (this.thr === null) {
      const n = 80, span = 40000, vals = new Float32Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) vals[j * n + i] = this.village.fbm((-span / 2 + (i + 0.5) * (span / n)) / V.villageScale, (-span / 2 + (j + 0.5) * (span / n)) / V.villageScale, 3);
      vals.sort();
      this.thr = vals[Math.min(n * n - 1, Math.max(0, Math.floor((1 - V.villageShare) * n * n)))];
    }
    return this.thr;
  }

  /** 0..1: how much of a village grove this point is (soft edge). */
  private groveAt(x: number, z: number): number {
    const t = this.threshold();
    return Math.min(1, Math.max(0, (this.village.fbm(x / V.villageScale, z / V.villageScale, 3) - t) / 0.12));
  }

  /** Returns null when the chunk gets no trees (sea, border, bare). */
  place(cx: number, cz: number): TreeChunkData | null {
    const S = Config.world.chunkSize, cell = V.cellSize, n = Math.round(S / cell);
    const ox = chunkOriginX(cx), oz = chunkOriginZ(cz);
    const map = this.terrain.map, s = this.sample;
    const roadLines = getBdRoadLines();
    const sites = getSites();
    const lists: number[][] = [];
    for (let k = 0; k < TREE_KIND_COUNT; k++) lists.push([]);
    let any = false;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const h0 = hash2D(this.seed, cx * n + i, cz * n + j);
        const r1 = (h0 & 0xffff) / 65536, r2 = (h0 >>> 16) / 65536;
        const lx = (i + 0.15 + 0.7 * r1) * cell, lz = (j + 0.15 + 0.7 * r2) * cell;
        const wx = ox + lx, wz = oz + lz;
        if (map && (map.land(wx, wz) < 0.9 || map.foreign(wx, wz) > 0.1 || map.sdf(wx, wz) < 30)) continue; // sea, beach edge, other country
        if (this.terrain.riverAt(wx, wz) > 0.03) continue;
        if (this.terrain.roadWeight(wx, wz) > 0.001) continue;
        if (sites && sites.blocked(wx, wz)) continue; // A1: no trees inside the airport
        if (roadLines && roadLines.nearEdge(wx, wz, V.roadClear)) continue; // real roads: nothing on the road or within roadClear m of its edge
        const hill = this.terrain.hillAt(wx, wz);
        const forest = hill > V.hillMin;
        const grove = forest ? 1 : this.groveAt(wx, wz);
        const chance = (forest ? V.hillChance : V.plainChance + (V.villageChance - V.plainChance) * grove) * this.mul;
        const h1 = hash2D(this.seed ^ 0x9e3779b9, cx * n + i, cz * n + j);
        if ((h1 & 0xffff) / 65536 >= chance) continue;
        this.terrain.sample(wx, wz, s);
        if (!Number.isNaN(s.water) || s.h < 0.9) continue; // under water / mud flat
        const r3 = (h1 >>> 16) / 65536;
        const h2 = hash2D(this.seed ^ 0x7f4a7c15, cx * n + i, cz * n + j);
        const r4 = (h2 & 0xffff) / 65536, r5 = (h2 >>> 16) / 65536;
        const mix = forest ? HILL_MIX : grove > 0.5 ? VILLAGE_MIX : PLAIN_MIX;
        const kind = pick(mix, r3);
        const sz = forest ? V.hillSize : V.plainSize;
        const scale = sz[0] + (sz[1] - sz[0]) * r4;
        const tint = 0.85 + 0.27 * r5;
        lists[kind].push(lx, s.h - V.sink, lz, scale, r5 * Math.PI * 2, tint);
        any = true;
      }
    }
    if (!any) return null;
    return lists.map((l) => Float32Array.from(l));
  }
}
