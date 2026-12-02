import type { GLine, RoadGraph } from '../traffic/RoadGraph';
import { GRAPH_CELL } from '../traffic/RoadGraph';
import { MODEL_DIMS } from './ModelDims';

/**
 * WHERE BUILDINGS STAND (pure logic, no three.js, so it can be tested headless).
 * Roads give the frame: along every real road a row of buildings is packed on each side, one model after another, front door towards the road.
 * The setback is measured from the road's own half width (W1 highway / W2 type widths), so wide roads get their buildings further out.
 *  - CITY (city weight >= 0.55): dense, touching rows, a second row behind, tall blocks, shops, offices, banks, schools, mosques.
 *  - TOWN (0.25 .. 0.55): brick houses, row houses, shops, a few flats, small gaps.
 *  - VILLAGE (< 0.25): kacha / tin / semi-pucca / brick homesteads with big gaps and different setbacks, now and then a bazaar, mosque or school.
 * Everything is a function of (road id, side, row) only, so a cell always gets the same buildings when it comes back.
 * Places (district / thana / union centres) get their civic buildings (DC office, court, thana, union parishad ...) next to the nearest road.
 */
export interface Item {
  id: string;
  /** Centre of the footprint (world m), yaw (front = +Z turned by yaw), scale, footprint after scaling, ground / foundation. */
  x: number; z: number; yaw: number; scale: number; w: number; d: number; y: number; fh: number;
  civic: boolean;
}

export interface Ground { (x: number, z: number, out: { h: number; wet: boolean }): void }

export interface PlanCtx {
  graph: RoadGraph;
  ground: Ground;
  /** City weight 0..1 at a point. */
  zone: (x: number, z: number) => number;
  /** Residential (abasik) share 0..1 at a point (land use raster); absent = old behaviour. */
  share?: (x: number, z: number) => number;
  /** Satellite-read patch cell at a point (class, roof share, storeys); false outside every patch. */
  patch?: (x: number, z: number, out: { c: number; d: number; h: number }) => boolean;
  /** True inside a reserved civic circle (general rows keep out). */
  civicAt: (x: number, z: number) => boolean;
}

export const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
export const cellOf = (v: number): number => Math.floor(v / GRAPH_CELL);

type Table = [string, number][];
const CITY: Table = [
  ['apartment-mid', 24], ['apartment-high', 15], ['shop-row', 18], ['office-mid', 8], ['house-brick-3', 8], ['row-house', 10], ['dormitory', 3],
  ['hotel-3star', 3], ['bank', 2], ['pharmacy', 3], ['restaurant', 3], ['supermarket', 2], ['cinema', 1], ['tower-residential', 2.5], ['clinic', 1.5],
  ['diagnostic', 1.2], ['high-school', 1.5], ['college', 0.8], ['primary-school', 1], ['mosque', 2.5], ['temple', 0.6], ['church', 0.4], ['labor-quarters', 2],
  ['house-brick-2', 4],
];
const CITY_PRIMARY: Table = [['office-tower', 3], ['hotel-5star', 1.2], ['mall', 1.5], ['bank', 2.5], ['petrol-pump', 1], ['supermarket', 1.5]];
const TOWN: Table = [
  ['house-brick-2', 22], ['house-brick-3', 10], ['row-house', 10], ['shop-row', 18], ['apartment-mid', 6], ['house-semi-pucca', 10], ['house-tin', 8],
  ['pharmacy', 3], ['restaurant', 2], ['bank', 1], ['petrol-pump', 1.5], ['clinic', 1.5], ['primary-school', 1.5], ['high-school', 1], ['mosque', 3],
  ['temple', 0.8], ['village-bazaar', 2], ['dormitory', 1], ['villa', 1.2], ['church', 0.2],
];
const VILLAGE: Table = [
  ['house-tin', 24], ['house-semi-pucca', 18], ['mud-hut', 16], ['bamboo-hut', 14], ['house-brick-2', 12], ['house-brick-3', 2], ['shop-row', 2],
  ['village-bazaar', 1.2], ['mosque', 1.2], ['primary-school', 0.6], ['temple', 0.4], ['eidgah', 0.1], ['pharmacy', 0.6], ['petrol-pump', 0.3], ['baganbari', 0.25],
];
const VILLAGE_PRIMARY: Table = [['shop-row', 4], ['petrol-pump', 1.5], ['village-bazaar', 1.5], ['pharmacy', 1]];

/**
 * RESIDENTIAL (ABASIK) AREAS. A housing street (residential / living_street / service, or any non-main road inside a housing-heavy cell) gets HOUSING only:
 * no shop rows, no offices, no banks; just homes plus the small neighbourhood extras a para has (mosque, primary school, pharmacy, clinic).
 * A block (about 110 m of one side of a street) keeps ONE theme, so a 2-storey house is not followed by a 10-storey tower. Shops and offices stay on the main roads.
 */
interface Theme { w: number; t: Table }
const CITY_HOUSING: Theme[] = [
  { w: 4, t: [['apartment-mid', 60], ['apartment-high', 14], ['tower-residential', 3], ['house-brick-3', 8], ['mosque', 1.4], ['pharmacy', 1.2], ['primary-school', 0.8], ['clinic', 0.5]] },   // flat block (mid-rise)
  { w: 3, t: [['house-brick-3', 38], ['house-brick-2', 22], ['row-house', 26], ['villa', 4], ['apartment-mid', 5], ['mosque', 1.4], ['primary-school', 0.8]] },                          // low-rise houses
  { w: 1.6, t: [['row-house', 38], ['house-brick-2', 26], ['house-semi-pucca', 14], ['labor-quarters', 12], ['house-tin', 6], ['mosque', 1.2]] },                                         // dense old quarter / bosti
  { w: 1, t: [['villa', 40], ['house-brick-3', 32], ['apartment-mid', 20], ['apartment-high', 4], ['mosque', 1], ['high-school', 0.5]] },                                                 // posh residential (villas)
  { w: 1, t: [['apartment-high', 40], ['tower-residential', 22], ['apartment-mid', 30], ['pharmacy', 1.5], ['supermarket', 0.8]] },                                                        // high-rise housing
];
const TOWN_HOUSING: Theme[] = [
  { w: 4, t: [['house-brick-2', 40], ['house-brick-3', 18], ['row-house', 18], ['house-semi-pucca', 12], ['apartment-mid', 4], ['mosque', 1.6], ['primary-school', 1], ['pharmacy', 0.8]] },
  { w: 2, t: [['house-semi-pucca', 36], ['house-brick-2', 28], ['house-tin', 20], ['row-house', 8], ['mosque', 1.4], ['temple', 0.6]] },
  { w: 1.5, t: [['villa', 22], ['house-brick-3', 40], ['house-brick-2', 28], ['apartment-mid', 6], ['mosque', 1]] },
];
const VILLAGE_HOUSING: Theme[] = [
  { w: 4, t: [['house-tin', 30], ['house-semi-pucca', 24], ['mud-hut', 14], ['house-brick-2', 14], ['bamboo-hut', 10], ['baganbari', 0.4], ['mosque', 1.2], ['primary-school', 0.5], ['temple', 0.3]] },
  { w: 2, t: [['house-semi-pucca', 34], ['house-brick-2', 30], ['house-tin', 22], ['house-brick-3', 6], ['mosque', 1.2]] },
  { w: 2, t: [['mud-hut', 36], ['bamboo-hut', 28], ['house-tin', 26], ['house-semi-pucca', 8]] },
];
/** Building tables by storey class inside a patch (dense, plot to plot housing). */
const PATCH_LOW: Table = [['house-brick-2', 26], ['house-brick-3', 34], ['row-house', 22], ['villa', 10], ['apartment-mid', 6], ['mosque', 1]];
const PATCH_MID: Table = [['apartment-mid', 70], ['house-brick-3', 14], ['apartment-high', 8], ['row-house', 4], ['mosque', 1], ['pharmacy', 1], ['primary-school', 0.5]];
const PATCH_HIGH: Table = [['apartment-high', 62], ['apartment-mid', 24], ['tower-residential', 10], ['pharmacy', 1.2], ['clinic', 0.8]];
const PATCH_TOWER: Table = [['tower-residential', 38], ['apartment-high', 56], ['apartment-mid', 4], ['hotel-3star', 1]];
const patchTable = (h: number): Table => (h <= 3 ? PATCH_LOW : h <= 6 ? PATCH_MID : h <= 8 ? PATCH_HIGH : PATCH_TOWER);
const tmpP = { c: 0, d: 0, h: 0 };

const MAIN_HW = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const HOUSING_HW = new Set(['residential', 'living_street', 'service']);
/** Housing share from which a non-main road counts as a housing street (a `residential` road always does). */
const HOUSING_SHARE = 0.55;
/** Length (m) of one theme block along a street side. */
const BLOCK_LEN = 110;

function themeFor(list: Theme[], L: GLine, side: number, block: number): Table {
  const rng = mulberry32(hash3(L.id, side * 7 + 3, block + 4099));
  let sum = 0;
  for (const e of list) sum += e.w;
  let r = rng() * sum;
  for (const e of list) { r -= e.w; if (r <= 0) return e.t; }
  return list[0].t;
}

/** Civic building lists by place level (placed one after another beside the nearest road). */
export const CIVIC: Record<string, string[]> = {
  division: ['dc_office', 'district_court', 'city_hall', 'hospital', 'university-building', 'college', 'hotel-5star', 'mall', 'bank', 'post_office', 'fire_station', 'police_station', 'mosque', 'high-school'],
  district: ['dc_office', 'district_court', 'city_hall', 'hospital', 'college', 'university-building', 'bank', 'post_office', 'fire_station', 'police_station', 'mosque', 'high-school'],
  thana: ['upazila_complex', 'police_station', 'post_office', 'fire_station', 'clinic', 'high-school', 'mosque', 'bank', 'village-bazaar'],
  union: ['union_parishad', 'mosque', 'primary-school', 'village-bazaar', 'high-school', 'eidgah'],
};
/** Radius (m) around a place centre that general rows keep free, and how far along the road the civic row may run. */
export const CIVIC_RADIUS: Record<string, number> = { division: 260, district: 220, thana: 140, union: 110 };

/** Small fast seeded random generator. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash3 = (a: number, b: number, c: number): number => (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0;

function pick(t: Table, rng: () => number, extra?: Table): string {
  let sum = 0;
  for (const e of t) sum += e[1];
  if (extra) for (const e of extra) sum += e[1];
  let r = rng() * sum;
  for (const e of t) { r -= e[1]; if (r <= 0) return e[0]; }
  if (extra) for (const e of extra) { r -= e[1]; if (r <= 0) return e[0]; }
  return t[0][0];
}

const cumCache = new WeakMap<GLine, number[]>();
function cum(L: GLine): number[] {
  let c = cumCache.get(L);
  if (!c) {
    c = [0];
    for (let i = 1; i < L.xs.length; i++) c.push(c[i - 1] + Math.hypot(L.xs[i] - L.xs[i - 1], L.zs[i] - L.zs[i - 1]));
    cumCache.set(L, c);
  }
  return c;
}

interface P { x: number; z: number; tx: number; tz: number }
function pointAtS(L: GLine, c: number[], s: number, out: P): void {
  const n = c.length;
  if (s <= 0) s = 0;
  if (s >= c[n - 1]) s = c[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  const seg = c[hi] - c[lo] || 1, t = (s - c[lo]) / seg;
  out.x = L.xs[lo] + (L.xs[hi] - L.xs[lo]) * t;
  out.z = L.zs[lo] + (L.zs[hi] - L.zs[lo]) * t;
  const dx = L.xs[hi] - L.xs[lo], dz = L.zs[hi] - L.zs[lo], l = Math.hypot(dx, dz) || 1;
  out.tx = dx / l; out.tz = dz / l;
}

const tmpG = { h: 0, wet: false };
/** Footprint points are at most this far apart (m) when the planner checks water and roads. */
const GRID = 3.5;
/** Roads whose centre line is up to this far from a footprint point are looked at (widest formation half width 16 m + margin; the graph files a road under the cells of its vertices). */
const ROAD_REACH = 18;

/**
 * Does a footprint stand on dry, fairly level ground, clear of EVERY road (its own and every other one, also crossing ones)? Fills `y` and `fh` of the item.
 * The whole footprint is sampled on a grid (corners, edges, middle), so a road that runs between two corners cannot slip through.
 */
export function fits(it: Item, ctx: PlanCtx, maxSpread: number, plinth: number): boolean {
  const cs = Math.cos(it.yaw), sn = Math.sin(it.yaw);
  let hmin = 1e9, hmax = -1e9;
  const nx = Math.max(1, Math.ceil(it.w / GRID)), nz = Math.max(1, Math.ceil(it.d / GRID));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const lx = -it.w / 2 + (it.w * i) / nx, lz = -it.d / 2 + (it.d * j) / nz;
    const px = it.x + lx * cs + lz * sn, pz = it.z - lx * sn + lz * cs;
    ctx.ground(px, pz, tmpG);
    if (tmpG.wet) return false;
    if (tmpG.h < hmin) hmin = tmpG.h;
    if (tmpG.h > hmax) hmax = tmpG.h;
    if (ctx.graph.clearance(px, pz, ROAD_REACH) < 0.8) return false;
  }
  if (hmax - hmin > maxSpread) return false;
  it.y = hmax + plinth;
  it.fh = it.y - hmin + 0.25;
  return true;
}

const kindOf = (w: number): 0 | 1 | 2 => (w >= 0.55 ? 2 : w >= 0.25 ? 1 : 0);

/** The whole row plan of one road: buildings bucketed by the 250 m cell of their centre. */
export function planLine(L: GLine, ctx: PlanCtx): Map<number, Item[]> {
  const out = new Map<number, Item[]>();
  if (L.bridge || L.speed >= 20 || L.length < 14) return out;
  const c = cum(L), len = c[c.length - 1];
  const p: P = { x: 0, z: 0, tx: 1, tz: 0 }, q: P = { x: 0, z: 0, tx: 1, tz: 0 };
  for (const side of [1, -1] as const) for (const row of [0, 1] as const) {
    const rng = mulberry32(hash3(L.id, side, row + 11));
    let s = rng() * 6;
    while (s < len - 2) {
      pointAtS(L, c, s, p);
      const inPatch = ctx.patch ? ctx.patch(p.x, p.z, tmpP) : false;
      if (inPatch && (tmpP.c === 2 || tmpP.c === 3)) { s += 10; continue; }                 // lake, park, trees: no houses
      const dense = inPatch && tmpP.c === 1 && tmpP.d >= 3;                                  // read from the satellite view: houses plot to plot
      const w = dense ? 0.9 : ctx.zone(p.x, p.z) + (rng() - 0.5) * 0.1;
      const kind = kindOf(w);
      if (row === 1 && kind < 2) { s += 30; continue; }
      if (rng() < (dense ? 0.03 : kind === 2 ? 0.04 : kind === 1 ? 0.2 : 0.38)) { s += dense ? 6 + rng() * 6 : kind === 2 ? 8 + rng() * 14 : kind === 1 ? 12 + rng() * 22 : 16 + rng() * 48; continue; }
      const primary = L.c === 0;
      const main = primary || (L.hn !== undefined && MAIN_HW.has(L.hn));
      const housing = !main && ctx.share !== undefined && ((L.hn !== undefined && HOUSING_HW.has(L.hn)) || ctx.share(p.x, p.z) >= HOUSING_SHARE);
      let id: string;
      if (dense && !main) {
        const hh = Math.max(2, Math.min(10, tmpP.h + (rng() < 0.3 ? (rng() < 0.5 ? -1 : 1) : 0)));
        id = pick(patchTable(hh), rng);
      } else if (housing) {
        const blk = Math.floor(s / BLOCK_LEN);
        id = pick(themeFor(kind === 2 ? CITY_HOUSING : kind === 1 ? TOWN_HOUSING : VILLAGE_HOUSING, L, side, blk), rng);
      } else id = pick(kind === 2 ? CITY : kind === 1 ? TOWN : VILLAGE, rng, primary ? (kind === 2 ? CITY_PRIMARY : kind === 0 ? VILLAGE_PRIMARY : undefined) : undefined);
      const dim = MODEL_DIMS[id];
      if (!dim) { s += 20; continue; }
      const scale = kind === 0 ? 0.92 + rng() * 0.16 : 1;
      const W = dim[0] * scale, D = dim[1] * scale;
      const sc = s + W / 2;
      if (sc > len) break;
      pointAtS(L, c, sc, q);
      const nx = side * q.tz, nz = -side * q.tx;
      const setback = L.halfWidth + (dense ? 1.6 + rng() * 0.9 : 2.2 + (kind === 0 ? rng() * 7 : kind === 1 ? rng() * 2.5 : rng() * 0.6));
      const off = setback + (row === 1 ? (dense ? 26 : 34) : 0) + D / 2;
      const it: Item = { id, x: q.x + nx * off, z: q.z + nz * off, yaw: Math.atan2(-nx, -nz), scale, w: W, d: D, y: 0, fh: 0, civic: false };
      if (!ctx.civicAt(it.x, it.z) && fits(it, ctx, kind === 0 ? 3 : 2.2, kind === 0 ? 0.35 : 0.15)) {
        const k = cellKey(cellOf(it.x), cellOf(it.z));
        const a = out.get(k);
        if (a) a.push(it); else out.set(k, [it]);
        s += W + (dense ? 1.2 + rng() * 1.8 : kind === 2 ? 0.8 + rng() * 2.5 : kind === 1 ? 2 + rng() * 6 : 6 + rng() * 30);
      } else s += 6 + rng() * 8;
    }
  }
  return out;
}

/** The civic row of one place: models placed one after the other on both sides of the nearest road. */
export function planCivic(level: string, px: number, pz: number, seed: number, ctx: PlanCtx): Item[] {
  const spot = ctx.graph.nearestSpot(px, pz, 350);
  if (!spot) return [];
  const L = spot.line, c = cum(L), len = c[c.length - 1];
  const s0 = c[spot.i] + Math.hypot(spot.x - L.xs[spot.i], spot.z - L.zs[spot.i]);
  const reach = CIVIC_RADIUS[level] ?? 110;
  const rng = mulberry32(seed);
  const cursor = { '1': Math.max(0, s0 - reach * 0.4), '-1': Math.max(0, s0 - reach * 0.4) };
  const out: Item[] = [];
  const q: P = { x: 0, z: 0, tx: 1, tz: 0 };
  let side: 1 | -1 = rng() < 0.5 ? 1 : -1;
  for (const id of CIVIC[level] ?? []) {
    if (id === 'high-school' && level === 'union' && rng() < 0.55) continue;
    const dim = MODEL_DIMS[id];
    if (!dim) continue;
    let done = false;
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      const sd = (attempt === 0 ? side : -side) as 1 | -1;
      const key = String(sd) as '1' | '-1';
      for (let tries = 0; tries < 14; tries++) {
        const sc = cursor[key] + dim[0] / 2;
        if (sc > len || sc > s0 + reach) break;
        pointAtS(L, c, sc, q);
        const nx = sd * q.tz, nz = -sd * q.tx;
        const off = L.halfWidth + 3 + dim[1] / 2;
        const it: Item = { id, x: q.x + nx * off, z: q.z + nz * off, yaw: Math.atan2(-nx, -nz), scale: 1, w: dim[0], d: dim[1], y: 0, fh: 0, civic: true };
        if (fits(it, ctx, 2.2, 0.25)) {
          out.push(it);
          cursor[key] = sc + dim[0] / 2 + 6 + rng() * 6;
          done = true;
          break;
        }
        cursor[key] += 14;
      }
    }
    side = (side === 1 ? -1 : 1) as 1 | -1;
  }
  return out;
}
