import { Config } from '../core/Config';
import type { PkgRoad } from './UnionPackage';

/**
 * ROAD EMBANKMENT (Step SH-3b): the ground itself is raised under / beside the roads of the union package (category r), class by class
 * (highway > union road > village road > footpath, rules SHIMABARI_REF_BN.md 2a / 2b). Cross-section from the centre line outwards:
 *   crown (flat, half width w/2)  ->  shoulder (`shoulder` m, a little lower)  ->  slope (1 : `slope`, falls until it meets the natural ground).
 * The crown is `h` m (package value x Config.shimabari.bed.hMul) above the natural ground at the road, interpolated along each piece.
 * FILL ONLY: the result is max(natural ground, embankment). Never in water, no embankment under bridges (`br`), faded near rivers by the caller.
 * `hs` (per point 0..1, made by make_shimabari_roads.py) fades the height to 0 towards the union boundary.
 *
 * The bed is part of the terrain function (BdTerrain.sample), so the chunk meshes, the Rapier ground, cars, trees and the road ribbon all agree.
 * Chunks are built only when the package files round them have arrived (`ensure`), so no chunk is ever built without its embankment.
 */
interface Seg { ax: number; az: number; bx: number; bz: number; len: number; ca: number; cb: number; ha: number; hb: number; hw: number; reach: number }

const CELL = 64;
const key = (ix: number, iz: number): number => (ix + 4096) * 8192 + (iz + 4096);
const REACH_PAD = 0.6;

export interface BedSource {
  has(cx: number, cz: number): boolean;
  get(cx: number, cz: number): Promise<{ r?: PkgRoad[] } | null>;
  /** True when the manifest is there (or failed for good): without it nobody knows which chunk files exist. */
  settled(): boolean;
}

export class RoadBed {
  private grid = new Map<number, Seg[]>();
  private state = new Map<string, 'loading' | 'done'>();
  /** Natural ground height at (x, z) WITHOUT the bed, NaN when the place is under water (set by BdTerrain). */
  ground: (x: number, z: number) => number = () => NaN;
  /** Number of pieces added (debug / tests). */
  pieces = 0;

  constructor(private src: BedSource) {}

  /** Adds the road pieces of one package chunk (absolute game metres are made from the chunk frame). */
  addChunk(cx: number, cz: number, roads: PkgRoad[]): void {
    const S = Config.world.chunkSize, ox = cx * S, oz = cz * S;
    const B = Config.shimabari.bed;
    for (const r of roads) {
      if (r.br) continue; // bridge: the deck is separate, the ground stays
      const hMax = (r.h ?? B.defaultH) * B.hMul;
      if (hMax <= 0.01) continue;
      const hw = (r.w ?? 6) / 2;
      const reach = hw + B.shoulder + hMax * B.slope + REACH_PAD;
      const n = r.p.length / 2;
      let prev: { x: number; z: number; c: number; h: number } | null = null;
      for (let i = 0; i < n; i++) {
        const x = ox + r.p[i * 2], z = oz + r.p[i * 2 + 1];
        const t = r.hs ? Math.max(0, Math.min(1, r.hs[i] ?? 1)) : 1;
        const g = this.ground(x, z);
        const h = hMax * t;
        const cur = { x, z, c: Number.isNaN(g) ? NaN : g + h, h };
        if (prev) this.addSeg(prev, cur, hw, reach);
        prev = cur;
      }
    }
  }

  private addSeg(a: { x: number; z: number; c: number; h: number }, b: { x: number; z: number; c: number; h: number }, hw: number, reach: number): void {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.01 || (Number.isNaN(a.c) && Number.isNaN(b.c))) return; // under water at both ends: nothing to raise
    const s: Seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, len, ca: Number.isNaN(a.c) ? b.c : a.c, cb: Number.isNaN(b.c) ? a.c : b.c, ha: a.h, hb: b.h, hw, reach };
    const x0 = Math.floor((Math.min(a.x, b.x) - reach) / CELL), x1 = Math.floor((Math.max(a.x, b.x) + reach) / CELL);
    const z0 = Math.floor((Math.min(a.z, b.z) - reach) / CELL), z1 = Math.floor((Math.max(a.z, b.z) + reach) / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = key(ix, iz);
      const l = this.grid.get(k);
      if (l) l.push(s); else this.grid.set(k, [s]);
    }
    this.pieces++;
  }

  /**
   * True when every package chunk file that can hold a road piece reaching the rectangle (the chunks round it: a piece belongs to the chunk of its
   * first point and runs at most one segment into the next one) has been added. Starts loading the missing ones.
   */
  ensure(x0: number, z0: number, x1: number, z1: number): boolean {
    if (!this.src.settled()) return false;
    const S = Config.world.chunkSize;
    let ready = true;
    for (let cx = Math.floor(x0 / S) - 1; cx <= Math.floor((x1 - 0.01) / S) + 1; cx++) for (let cz = Math.floor(z0 / S) - 1; cz <= Math.floor((z1 - 0.01) / S) + 1; cz++) {
      if (!this.src.has(cx, cz)) continue;
      const k = `${cx},${cz}`;
      const st = this.state.get(k);
      if (st === 'done') continue;
      ready = false;
      if (st === 'loading') continue;
      this.state.set(k, 'loading');
      void this.src.get(cx, cz).then((c) => { if (c?.r) this.addChunk(cx, cz, c.r); }).catch(() => undefined).finally(() => { this.state.set(k, 'done'); });
    }
    return ready;
  }

  /**
   * Ground height at (x, z) given the natural height `nat` there: `nat` itself, or the embankment when that is higher.
   * Cheap when no road is near (one map lookup).
   */
  raise(x: number, z: number, nat: number): number {
    const cell = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return nat;
    const B = Config.shimabari.bed;
    let best = nat;
    for (const s of cell) {
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      let t = ((x - s.ax) * dx + (z - s.az) * dz) / (s.len * s.len);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
      if (d >= s.reach) continue;
      const crown = s.ca + (s.cb - s.ca) * t;
      let y: number;
      if (d <= s.hw) y = crown;
      else if (d <= s.hw + B.shoulder) y = crown - B.camber * ((d - s.hw) / B.shoulder);
      else y = crown - B.camber - (d - s.hw - B.shoulder) / B.slope;
      if (y > best) best = y;
    }
    return best;
  }
}
