import * as THREE from 'three';
import { minorWidth, widthMap, type LineWidth, type WidthSource } from './RoadWidth';

/**
 * REAL ROADS (Step 2d + 2g). From public/data/bd_roads.json (made by tools/preprocess/make_bd_roads.py from the BGD_roads shapefile).
 * File: { classes: string[], lines: [{ c: class, m: median 0 / 1 / 2, p: [x0, z0, dx1, dz1, ...] }] } in game metres.
 *
 * 1. Centre lines: a thin coloured ribbon (key 3 shows / hides it).
 * 2. ROAD SURFACE (2g, prototype): a flat asphalt ribbon laid on the ground (the terrain is NOT changed), width from the EVCity road classes
 *    (Config.roadLines.surface.halfWidth), centre line + edge lines on the wider roads.
 * 3. AUTOMATIC BRIDGES (2g): wherever a road crosses water (river / sea) a bridge deck is built: ramps (max grade) up to a level clear of the
 *    water, a flat deck over the water, railings, piers. The deck has Rapier colliders (BridgePhysics.ts), so cars and the player drive over it.
 *
 * The old BGD_roads file had no road name (class only); the OSM file (make_bd_roads_osm.py) has names, which the readout and the labels show.
 */
/** `names` (optional, OSM file): road names; per line `n` = index into names (-1 / missing = no name), `b` = 1 OSM bridge, `l` = lanes, `h` = OSM highway type index. */
export interface RoadLineFile { classes: string[]; names?: string[]; lines: { c: number; m: number; p: number[]; n?: number; b?: number; l?: number; h?: number }[] }

/** Road TILES (make_bd_road_tiles.py): public/data/roads/index.json + r_<ix>_<iz>.json. The game loads only the tiles near the player. */
export interface RoadTileIndex { tile: number; classes: string[]; tiles: string[]; /** OSM highway type names, index = line `h` (index.json). */ highway?: string[] }
/** Road PROFILE tile (public/data/roads/prof/z_<tile>.json, make_road_profiles.py): per line of the road tile, the crown height of every vertex in `u` m, delta coded (first value absolute). */
export interface ProfFile { v: number; u: number; z: number[][] }
export interface RoadProfileSource { tiles: Set<string>; load(key: string): Promise<ProfFile | null> }
/** RC-3b: baked elevated decks (roads/elevated_deck.json, made by tools/preprocess/make_elevated_deck.py). x / z / y = delta coded (first value absolute, unit `u` m), every `step` m along the centre of one carriageway. piers = [x, z, yaw, soffit y, crosshead length, median 1/0]. lines = tile -> line indexes that are the deck (no ribbon, no road bed). */
export interface ElevatedDeckFile {
  v: number; u: number; e?: number;
  design: { deck: number; thick: number; ramp: number; clear: number; pierStep: number; shoulder: number };
  /** RC-3b step 5: one design per type (0 expressway, 1 flyover ...); `design` = the first type (old files). */
  designs?: Record<string, { deck: number; thick: number; ramp: number; clear: number; pierStep: number; shoulder: number }>;
  decks: { s: number; n: string; /** type (0 expressway, 1 flyover, 2 viaduct) */ t?: number; /** slab depth of this deck's type (m); absent = design.thick */ th?: number; /** ends on a mid-air junction [start, end] */ j?: number[]; hw: number; cw: number; div: number; /** 1 = ramp / slip road deck that leaves a main deck (step 3), 0 / absent = main carriageway */ r?: number; x: number[]; z: number[]; y: number[] }[];
  piers: number[][];
  lines: Record<string, number[]>;
}
export interface ElevatedPier { x: number; z: number; yaw: number; soffit: number; len: number; median: boolean }
export interface RoadTileSource { index: RoadTileIndex; /** RC-3b elevated decks; absent = none. */ deck?: ElevatedDeckFile; load(key: string): Promise<RoadLineFile | null>; /** W1 width records of the highway lines (roads/width_hw.json); absent = every road uses the class half width. */ widths?: WidthSource; /** Profiles (RD-2): the road bed is built from them; absent = roads stay flat on the ground. */ profile?: RoadProfileSource }
/** What the road bed (world/RoadBed.ts) offers the road lines: every profiled line is handed over when its tile arrives (rank: smaller = higher class). */
export interface BedSink { addLine(rank: number, hw: number, xs: ArrayLike<number>, zs: ArrayLike<number>, crown: ArrayLike<number>): void }

/** Rank of an OSM highway type for the road bed overlap (mirrors `osm` + class order of public/data/road_design.json: 0 highway ... 5 footpath; lower wins). */
const HW_RANK: Record<string, number> = {
  motorway: 0, trunk: 0, primary: 0, secondary: 1, tertiary: 2, unclassified: 3, residential: 3, living_street: 3, service: 3, road: 3,
  track: 4, path: 5, footway: 5, cycleway: 5, steps: 5, pedestrian: 5, bridleway: 5,
};

interface Seg { hw: number; ax: number; az: number; bx: number; bz: number; len: number; c: number; n: number; li: number; d0: number; minX: number; maxX: number; minZ: number; maxZ: number }
/** One road line as the traffic system sees it (handed over when a tile is added). `hn` = OSM highway type name, `median` 0 = ordinary / 1,2 = divided carriageway. */
export interface TrafficLine { id: number; c: number; hn: string | undefined; halfWidth: number; median: number; bridge: boolean; xs: number[]; zs: number[]; length: number }
interface Line { elev: boolean; hn?: string; median: number; bridge: boolean; hw: number; w: LineWidth | null; c: number; length: number; xs: number[]; zs: number[]; cum: number[]; scanned: boolean; bridges: Bridge[] }

/** Class colours of the centre lines: primary red, secondary yellow, other road white, trail grey. */
export const COLOURS: [number, number, number][] = [[1, 0.23, 0.19], [1, 0.84, 0.04], [0.95, 0.95, 0.95], [0.6, 0.63, 0.66]];

export interface BridgeOptions {
  /** Deck top is at least this high (m) above the highest water level it crosses (a speedboat passes under). */
  clearance: number;
  /** Ramp slope (rise / run). */
  maxGrade: number;
  /** The deck starts this far (m) beyond the water edge on each bank, before the ramp. */
  pad: number;
  /** Water runs closer than `mergeGap` m share one bridge; wet pieces shorter than `minSpan` m are ignored. */
  mergeGap: number;
  minSpan: number;
  /** Deck slab thickness, railing height / thickness (m). */
  thickness: number;
  rail: number;
  railW: number;
  /** Piece length of the deck (m), distance between piers (m), pier length along the road (m). */
  piece: number;
  pierStep: number;
  pierSize: number;
  /** Scan step along a line when looking for water (m). */
  scanStep: number;
}

export interface RoadSurfaceOptions {
  enabled: boolean;
  /** Half width of the paved road (m) for Primary, Secondary, Other road, Trail. */
  halfWidth: number[];
  /** Soft verge outside the paved edge (m): the ground shader shows gravel there and trees / grass stay off. */
  shoulder: number;
  /** Ribbon piece length (m) at LOD 0; doubled for every coarser LOD. */
  step: number;
  /** Height of the asphalt above the ground (m). */
  lift: number;
  asphalt: [number, number, number];
  lineCentre: [number, number, number];
  lineEdge: [number, number, number];
  concrete: [number, number, number];
  /** Roads with at least this half width get centre + edge lines. */
  linesFrom: number;
  /** W1 (roads with a width record): widest formation half width the ribbon can have (m, sizes the search grid), paved shoulder colour, lane divider dash length and period (m). */
  maxHalf: number;
  shoulderColour: [number, number, number];
  laneDash: { len: number; period: number };
  /** M07 median of a divided highway (m): kerb strip along each carriageway edge (width, height) when the free median is at least `minForKerb` wide, concrete barrier (width, height) in the middle when it is at least `minForBarrier` wide. Visual only (no collider yet). */
  median: { kerbW: number; kerbH: number; barrierW: number; barrierH: number; minForKerb: number; minForBarrier: number };
  bridge: BridgeOptions;
}

/**
 * RC-3b ELEVATED STRUCTURES (Dhaka Elevated Expressway first). Deck heights / ramp grade / pier spacing are baked by tools/preprocess/make_elevated_deck.py from public/data/elevated_design.json (ESTIMATES, e:1);
 * these are the mesh / collider sizes (m) and the embankment rule of the game side.
 */
export interface DeckDetailOptions { footH: number; wallTop: number; railUp: number; railTube: number; postW: number; laneW: number; medianW: number; medianH: number; jointStep: number; jointW: number; steel: [number, number, number]; joint: [number, number, number] }
export interface ElevatedOptions {
  enabled: boolean;
  /** Deck points per bridge piece object (8 m apart): keeps the bounding boxes small so chunks and colliders skip far pieces. */
  segPts: number;
  /** Concrete parapet (New Jersey barrier) height / width (m) instead of the water bridge railing. */
  rail: number; railW: number;
  /** Junction openings (`openJunctions`): parapet left out where it stands on another deck with its top within `junctionDy` m, `junctionIn` m inside that deck's edge. */
  junctionDy: number; junctionIn: number;
  /** RC-3c deck detail (ESTIMATES): New Jersey foot height, upper wall top width, steel handrail (above the wall, tube size), post width, lane width, median barrier of a two-way 4+ lane deck, expansion joint step / width, colours. */
  detail?: DeckDetailOptions;
  /** Where the deck is less than `fillBelow` m over the natural ground (the two end ramps) the ground is built up as an embankment, crown `bedDrop` m under the deck top. */
  fillBelow: number; bedDrop: number;
  /** Column section (across, along the road), crosshead depth and along-road length (m). */
  column: [number, number]; headDepth: number; headAlong: number;
  /** Pier collider: the column box reaches this far under the crosshead (m). */
  colliderDown: number;
}
export interface RoadLineOptions { width: number; lift: number; step: number; trails: boolean; surface: RoadSurfaceOptions; elevated?: ElevatedOptions }

export interface BridgePt { x: number; y: number; z: number }
/** One bridge: `pts` = the centre of the deck top every `piece` m, from the foot of one ramp to the foot of the other. */
export interface Bridge {
  line: number; cls: number; hw: number; /** Carriageway width (0 = no width record) and divided flag (W1). */ cw: number; div: boolean; d0: number; d1: number; pts: BridgePt[];
  minX: number; maxX: number; minZ: number; maxZ: number;
  /** RC-3b elevated deck (not a water crossing): own slab thickness / parapet height / parapet width (m) instead of the water-bridge values; its piers are in `RoadLines.piers`. */
  elev?: boolean; thick?: number; rail?: number; railW?: number;
  /** RC-3b junction: per piece segment j (pts j..j+1), 1 = no parapet on the right (+hw) / left (-hw) side, because that side lies on another deck at the same level (ramp nose, branch, same-level junction). */
  openR?: Uint8Array; openL?: Uint8Array;
}

/** What the roads need to know about the terrain (set once by the WorldManager). */
export interface TerrainProbe {
  groundAt(x: number, z: number): number;
  /** Water surface level at (x, z) when the ground there is under water, otherwise NaN. */
  waterAt(x: number, z: number): number;
}

const CELL = 250;
const key = (ix: number, iz: number): number => (ix + 4096) * 8192 + (iz + 4096);
const smooth = (t: number): number => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

export class RoadLines {
  readonly classes: string[];
  /** Road names (OSM file), index = line `n`. */
  readonly names: string[];
  private segs: Seg[] = [];
  private lines: Line[] = [];
  private grid = new Map<number, number[]>();
  private probe: TerrainProbe | null = null;
  /** Every bridge found so far (a line is scanned for water when the first chunk next to it is built). */
  readonly bridges: Bridge[] = [];
  /** RC-3b: piers of the elevated decks (columns in the median + crosshead), built by `buildElevated`. */
  readonly piers: ElevatedPier[] = [];
  private elevLines = new Map<string, Set<number>>();
  /** Elevated decks + piers built (debug / tests). */
  elevatedBuilt = 0;
  /** RC-3b: parapet segments left out at deck junctions (count, both sides). */
  junctionOpenings = 0;
  private readonly reach: number;

  /** Traffic (AI cars) gets every road line as its tile arrives; lines that are already loaded are replayed when the sink is set. */
  private trafficSink: ((l: TrafficLine) => void) | null = null;
  setTrafficSink(fn: ((l: TrafficLine) => void) | null): void {
    this.trafficSink = fn;
    if (fn) this.lines.forEach((L, id) => fn({ id, c: L.c, hn: L.hn, halfWidth: L.hw, median: L.median, bridge: L.bridge, xs: L.xs, zs: L.zs, length: L.length }));
  }

  /** Bumps every time a tile has been added (labels rebuild on it). */
  version = 0;
  private nameIdx = new Map<string, number>();
  private tiles: RoadTileSource | null;
  private tileSet = new Set<string>();
  private tileState = new Map<string, 'loading' | 'done'>();
  private bed: BedSink | null = null;
  /** Lines handed to the road bed (debug / tests). */
  bedLines = 0;

  /** `f` = one whole file (old bd_roads.json) or null; `tiles` = on-demand tiles (the game loads only what is near the player). */
  constructor(f: RoadLineFile | null, private opt: RoadLineOptions, tiles: RoadTileSource | null = null) {
    this.classes = f?.classes ?? tiles?.index.classes ?? [];
    this.names = [];
    const S = opt.surface;
    this.reach = Math.max(...S.halfWidth, S.maxHalf) + S.shoulder;
    this.tiles = tiles;
    if (tiles) for (const k of tiles.index.tiles) this.tileSet.add(k);
    if (tiles?.deck && opt.elevated?.enabled) for (const [k, v] of Object.entries(tiles.deck.lines)) this.elevLines.set(k, new Set(v)); // RC-3b: these lines ARE the elevated deck
    if (f) this.addFile(f);
  }

  /** Road bed (RD-2): profiled lines are handed to it. */
  setBed(b: BedSink | null): void { this.bed = b; }

  /**
   * RC-3b: makes the elevated decks (Bridge pieces, so mesh + collider code is shared with the water bridges) and their piers from the baked deck file,
   * and builds the two end ramps' embankment (where the deck is lower than `fillBelow` over the natural ground) into the road bed.
   * `natural` = natural ground height (no road bed), NaN under water. Call once, after `setBed` (the bed is optional).
   */
  buildElevated(natural: (x: number, z: number) => number): void {
    const O = this.opt.elevated, F = this.tiles?.deck;
    if (!O || !O.enabled || !F || this.elevatedBuilt) return;
    const u = F.u, D = F.design;
    for (const dk of F.decks) {
      const n = dk.x.length;
      const xs = new Float64Array(n), zs = new Float64Array(n), ys = new Float64Array(n);
      let ax = 0, az = 0, ay = 0;
      for (let i = 0; i < n; i++) { ax += dk.x[i]; az += dk.z[i]; ay += dk.y[i]; xs[i] = ax * u; zs[i] = az * u; ys[i] = ay * u; }
      let d0 = 0;
      for (let a = 0; a + 1 < n; a += O.segPts) {
        const b = Math.min(n - 1, a + O.segPts);
        const pts: BridgePt[] = [];
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, dl = 0;
        for (let i = a; i <= b; i++) {
          pts.push({ x: xs[i], y: ys[i], z: zs[i] });
          minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minZ = Math.min(minZ, zs[i]); maxZ = Math.max(maxZ, zs[i]);
          if (i > a) dl += Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
        }
        const m = dk.hw + 2;
        this.bridges.push({ line: -1, cls: 0, hw: dk.hw, cw: dk.cw, div: dk.div === 1, d0, d1: d0 + dl, pts, minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m, elev: true, thick: dk.th ?? D.thick, rail: O.rail, railW: O.railW });
        d0 += dl;
      }
      if (this.bed) { // end ramps (and any other low part) stand on an embankment, crown a little under the deck top so the asphalt does not fight the terrain
        let i = 0;
        while (i < n) {
          const low = (k: number): boolean => { const g = natural(xs[k], zs[k]); return !Number.isNaN(g) && ys[k] - g < O.fillBelow; };
          if (!low(i)) { i++; continue; }
          let j = i;
          while (j + 1 < n && low(j + 1)) j++;
          if (j > i) {
            const cr = new Float64Array(j - i + 1);
            for (let k = i; k <= j; k++) cr[k - i] = ys[k] - O.bedDrop;
            this.bed.addLine(0, dk.hw, xs.subarray(i, j + 1), zs.subarray(i, j + 1), cr);
          }
          i = j + 1;
        }
      }
    }
    for (const p of F.piers) this.piers.push({ x: p[0], z: p[1], yaw: p[2], soffit: p[3], len: p[4], median: p[5] === 1 });
    this.openJunctions(O.junctionDy, O.junctionIn);
    this.elevatedBuilt = this.bridges.length;
    this.version++;
  }

  /**
   * RC-3c DECK DETAIL of one 8 m piece segment j of an elevated deck (s0 = distance along the deck at its start, plen = its length):
   * New Jersey parapet (wide foot + narrow upper wall) with a steel handrail on posts, lane divider dashes per lane (3.65 m lanes), edge lines, the centre line of a two-way
   * deck (double when it has >= 4 lanes, then also a concrete median barrier), and a dark expansion joint across the deck every `jointStep` m. At a junction opening
   * the parapet, handrail and median barrier are left out. ESTIMATES (e:1), sizes in Config.roadLines.elevated.detail.
   */
  private deckDetail(
    br: Bridge, j: number, s0: number, plen: number,
    box: (ax: number, az: number, bx: number, bz: number, l0: number, l1: number, y0a: number, y1a: number, y0b: number, y1b: number, sideK: [number, number, number], topK: [number, number, number]) => void,
    lineQuad: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, o: number, w: number, k: [number, number, number]) => void,
    D: DeckDetailOptions,
  ): void {
    const SF = this.opt.surface, a = br.pts[j], b = br.pts[j + 1], hw = br.hw, rail = br.rail ?? 1.1, railW = br.railW ?? 0.45;
    const at = (t: number): { x: number; y: number; z: number } => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    const openR = !!br.openR?.[j], openL = !!br.openL?.[j];
    for (const side of [1, -1]) {
      if (side === 1 ? openR : openL) continue;
      const out = side * hw, inn = side * (hw - railW), top = side * (hw - D.wallTop); // l ranges are [min, max]
      box(a.x, a.z, b.x, b.z, Math.min(out, inn), Math.max(out, inn), a.y, a.y + D.footH, b.y, b.y + D.footH, SF.concrete, SF.concrete); // sloped foot (as a step)
      box(a.x, a.z, b.x, b.z, Math.min(out, top), Math.max(out, top), a.y + D.footH, a.y + rail, b.y + D.footH, b.y + rail, SF.concrete, SF.concrete); // upper wall
      const mid = side * (hw - D.wallTop / 2), h0 = rail + D.railUp - D.railTube, h1 = rail + D.railUp;
      box(a.x, a.z, b.x, b.z, mid - D.railTube / 2, mid + D.railTube / 2, a.y + h0, a.y + h1, b.y + h0, b.y + h1, D.steel, D.steel); // steel handrail
      const p0 = at(0), p1 = at(Math.min(1, D.postW / Math.max(plen, 0.01)));
      box(p0.x, p0.z, p1.x, p1.z, mid - D.postW / 2, mid + D.postW / 2, p0.y + rail, p0.y + h0, p1.y + rail, p1.y + h0, D.steel, D.steel); // one post per piece (8 m)
    }
    const W = SF.laneDash, lanesAll = Math.max(1, Math.round((br.cw > 0 ? br.cw : 2 * hw - 2) / D.laneW)), cw = br.cw > 0 ? br.cw : 2 * (hw - 0.9);
    const edge = cw / 2 - 0.2;
    lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, edge, 0.15, SF.lineEdge);
    lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, -edge, 0.15, SF.lineEdge);
    const dash = (o: number): void => { // dashes where (distance along mod period) < len
      for (let k = Math.floor(s0 / W.period) * W.period; k < s0 + plen; k += W.period) {
        const t0 = Math.max(0, (k - s0) / plen), t1 = Math.min(1, (k + W.len - s0) / plen);
        if (t1 <= t0) continue;
        const p = at(t0), q = at(t1);
        lineQuad(p.x, p.y, p.z, q.x, q.y, q.z, o, 0.12, SF.lineEdge);
      }
    };
    const lw = cw / lanesAll;
    if (br.div) { for (let k = 1; k < lanesAll; k++) dash(-cw / 2 + k * lw); } // one-way carriageway: dividers between its lanes
    else {
      const per = Math.max(1, Math.floor(lanesAll / 2)), lw2 = cw / 2 / per;
      for (let k = 1; k < per; k++) { dash(k * lw2); dash(-k * lw2); }
      const wide = lanesAll >= 4;
      if (wide) { lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, 0.22, 0.1, SF.lineCentre); lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, -0.22, 0.1, SF.lineCentre); } else lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, 0, 0.14, SF.lineCentre);
      if (wide && !openR && !openL) box(a.x, a.z, b.x, b.z, -D.medianW / 2, D.medianW / 2, a.y, a.y + D.medianH, b.y, b.y + D.medianH, SF.concrete, SF.concrete); // median barrier of a 4+ lane two-way deck
    }
    const jn = Math.ceil(s0 / D.jointStep) * D.jointStep; // expansion joint across the deck
    if (jn < s0 + plen) {
      const t0 = (jn - s0) / plen, t1 = Math.min(1, t0 + D.jointW / Math.max(plen, 0.01)), p = at(t0), q = at(t1), half = hw - railW;
      for (let o = -half; o < half - 0.01; o += 1) lineQuad(p.x, p.y + 0.005, p.z, q.x, q.y + 0.005, q.z, Math.min(o + 0.5, half - 0.5), 1.0, D.joint);
    }
  }

  /**
   * RC-3b JUNCTION OPENINGS: a parapet piece is left out where it stands ON another elevated deck at the same level (|deck top difference| < `dy` m and the parapet
   * is at least `inside` m inside that deck's edge): the ramp nose, a branch that starts on a deck, a same-level junction in the air. Then a car can drive from one deck
   * onto the other. Where two decks only pass each other at different heights nothing is opened. Deck pieces of one carriageway never open against themselves.
   */
  openJunctions(dy: number, inside: number): void {
    const decks = this.bridges.filter((b) => b.elev);
    const C = 32, grid = new Map<string, { b: number; j: number }[]>(), key = (x: number, z: number): string => `${Math.floor(x / C)},${Math.floor(z / C)}`;
    const owner = new Map<Bridge, number>(); // pieces of one deck are consecutive and share their end points: give them one id
    let id = -1;
    decks.forEach((b, k) => { const prev = decks[k - 1]; const pe = prev?.pts[prev.pts.length - 1]; if (!prev || !pe || Math.hypot(pe.x - b.pts[0].x, pe.z - b.pts[0].z) > 0.01 || Math.abs(pe.y - b.pts[0].y) > 0.06) id++; owner.set(b, id); });
    decks.forEach((b, bi) => {
      for (let j = 0; j + 1 < b.pts.length; j++) {
        const a = b.pts[j], c = b.pts[j + 1], seen = new Set<string>();
        for (let t = 0; t <= 1; t += 0.25) { const k = key(a.x + (c.x - a.x) * t, a.z + (c.z - a.z) * t); if (seen.has(k)) continue; seen.add(k); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push({ b: bi, j }); }
      }
    });
    /** Is the point (x, z) at height y on some other deck (inside its edge by `inside`, top within `dy`)? */
    const onOther = (self: number, x: number, z: number, y: number): boolean => {
      const l = grid.get(key(x, z));
      if (!l) return false;
      for (const { b, j } of l) {
        const o = decks[b];
        if (owner.get(o) === self) continue;
        const a = o.pts[j], c = o.pts[j + 1], vx = c.x - a.x, vz = c.z - a.z, L2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / L2));
        const d = Math.hypot(x - a.x - vx * t, z - a.z - vz * t);
        if (d < o.hw - inside && Math.abs(a.y + (c.y - a.y) * t - y) < dy) return true;
      }
      return false;
    };
    let opened = 0;
    for (const b of decks) {
      const self = owner.get(b)!, n = b.pts.length - 1, rail = b.railW ?? 0.45, off = b.hw - rail / 2;
      const oR = new Uint8Array(n), oL = new Uint8Array(n);
      let any = false;
      for (let j = 0; j < n; j++) {
        const a = b.pts[j], c = b.pts[j + 1], len = Math.hypot(c.x - a.x, c.z - a.z) || 1, rx = (c.z - a.z) / len, rz = -(c.x - a.x) / len;
        for (const t of [0, 0.5, 1]) { // a segment opens when its start, middle or end parapet point is on the other deck
          const x = a.x + (c.x - a.x) * t, z = a.z + (c.z - a.z) * t, y = a.y + (c.y - a.y) * t;
          if (!oR[j] && onOther(self, x + rx * off, z + rz * off, y)) oR[j] = 1;
          if (!oL[j] && onOther(self, x - rx * off, z - rz * off, y)) oL[j] = 1;
        }
        if (oR[j] || oL[j]) { any = true; opened += oR[j] + oL[j]; }
      }
      if (any) { b.openR = oR; b.openL = oL; }
    }
    this.junctionOpenings = opened;
  }

  /** Adds the lines of one file / tile; with `prof` (the profile tile) the lines also go to the road bed. Names are merged into the shared list. */
  addFile(f: RoadLineFile, prof: ProfFile | null = null, wid: Map<number, LineWidth> | null = null, tileKey = ''): void {
    const elevSet = this.elevLines.get(tileKey);
    const nameMap = (f.names ?? []).map((nm) => {
      let i = this.nameIdx.get(nm);
      if (i === undefined) { i = this.names.length; this.names.push(nm); this.nameIdx.set(nm, i); }
      return i;
    });
    const hwNames = this.tiles?.index.highway;
    for (let k = 0; k < f.lines.length; k++) {
      const l = f.lines[k];
      if (l.c === 3 && !this.opt.trails) continue;
      const hnm = l.h !== undefined && hwNames ? hwNames[l.h] : undefined;
      const w = wid?.get(k) ?? minorWidth(this.tiles?.widths?.minor, hnm, l.l, this.tiles?.widths?.maxLanesMinor); // W1: highway record, W2: type table for every other road
      const hw = w ? w.hw : this.halfWidth(l.c); // no record and no type entry: the class half width
      const elev = elevSet !== undefined && elevSet.has(k); // RC-3b: an elevated deck line has no road bed (no embankment under the deck) and no ground ribbon
      if (prof && this.bed && !elev) this.addToBed(l, prof.z[k], prof.u, hwNames, hw);
      const li = this.lines.length;
      const line: Line = { elev, hn: l.h !== undefined && hwNames ? hwNames[l.h] : undefined, median: l.m, bridge: l.b === 1, hw, w, c: l.c, length: 0, xs: [l.p[0]], zs: [l.p[1]], cum: [0], scanned: false, bridges: [] };
      this.lines.push(line);
      let x = l.p[0], z = l.p[1];
      for (let i = 2; i + 1 < l.p.length; i += 2) {
        const nx = x + l.p[i], nz = z + l.p[i + 1];
        const len = Math.hypot(nx - x, nz - z);
        if (len > 0.01) {
          const seg: Seg = { hw, ax: x, az: z, bx: nx, bz: nz, len, c: l.c, n: l.n !== undefined && l.n >= 0 ? nameMap[l.n] : -1, li, d0: line.length, minX: Math.min(x, nx), maxX: Math.max(x, nx), minZ: Math.min(z, nz), maxZ: Math.max(z, nz) };
          const si = this.segs.length;
          this.segs.push(seg);
          this.addToGrid(si, seg);
          line.length += len;
          line.xs.push(nx); line.zs.push(nz); line.cum.push(line.length);
        }
        x = nx; z = nz;
      }
      if (this.trafficSink && line.xs.length >= 2) this.trafficSink({ id: li, c: line.c, hn: line.hn, halfWidth: line.hw, median: line.median, bridge: line.bridge, xs: line.xs, zs: line.zs, length: line.length });
    }
    this.version++;
  }

  /** One profiled line -> road bed: vertices from `l.p` (first absolute, then deltas), crown from the delta coded profile `q` (units of `u` m). */
  private addToBed(l: RoadLineFile['lines'][number], q: number[] | undefined, u: number, hwNames: string[] | undefined, hw: number): void {
    const n = l.p.length >> 1;
    if (!q || q.length !== n || n < 2) return;
    const xs = new Float64Array(n), zs = new Float64Array(n), cr = new Float64Array(n);
    let x = l.p[0], z = l.p[1], y = q[0];
    xs[0] = x; zs[0] = z; cr[0] = y * u;
    for (let i = 1; i < n; i++) { x += l.p[i * 2]; z += l.p[i * 2 + 1]; y += q[i]; xs[i] = x; zs[i] = z; cr[i] = y * u; }
    const name = l.h !== undefined && hwNames ? hwNames[l.h] : undefined;
    const rank = (name !== undefined ? HW_RANK[name] : undefined) ?? (l.c <= 0 ? 0 : l.c === 1 ? 2 : 3);
    this.bed!.addLine(rank, hw, xs, zs, cr);
    this.bedLines++;
  }

  /**
   * True when every road tile that touches the rectangle (+ a margin for the ribbon / bridges) is loaded; starts loading the missing ones.
   * Chunks are built only when this is true, so a chunk never misses its roads. Without tiles (one whole file) it is always true.
   */
  ensure(x0: number, z0: number, x1: number, z1: number): boolean {
    const src = this.tiles;
    if (!src) return true;
    const T = src.index.tile, m = 80;
    let ready = true;
    for (let ix = Math.floor((x0 - m) / T); ix <= Math.floor((x1 + m) / T); ix++) for (let iz = Math.floor((z0 - m) / T); iz <= Math.floor((z1 + m) / T); iz++) {
      const k = `${ix}_${iz}`;
      if (!this.tileSet.has(k)) continue; // no road in this tile
      const st = this.tileState.get(k);
      if (st === 'done') continue;
      ready = false;
      if (st === 'loading') continue;
      this.tileState.set(k, 'loading');
      const pf = src.profile && src.profile.tiles.has(k) ? src.profile.load(k).catch(() => null) : Promise.resolve(null); // the profile tile comes with the road tile (RD-2)
      const wr = src.widths?.tiles[k];
      const wid = wr ? widthMap(wr, src.widths!.u) : null;
      Promise.all([src.load(k), pf]).then(([file, prof]) => { if (file) this.addFile(file, prof, wid, k); }).catch(() => undefined).finally(() => { this.tileState.set(k, 'done'); });
    }
    return ready;
  }


  get count(): number { return this.segs.length; }

  halfWidth(cls: number): number { return this.opt.surface.halfWidth[cls] ?? this.opt.surface.halfWidth[2]; }

  /** Gives the roads the terrain (needed to find water and the ground height for the bridges). */
  attachTerrain(p: TerrainProbe): void { this.probe = p; }

  private addToGrid(si: number, s: Seg): void {
    const r = this.reach + 2;
    const x0 = Math.floor((s.minX - r) / CELL), x1 = Math.floor((s.maxX + r) / CELL), z0 = Math.floor((s.minZ - r) / CELL), z1 = Math.floor((s.maxZ + r) / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = key(ix, iz);
      const a = this.grid.get(k);
      if (a) a.push(si); else this.grid.set(k, [si]);
    }
  }

  private distTo(s: Seg, x: number, z: number): number {
    const t = Math.max(0, Math.min(1, ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / (s.len * s.len)));
    return Math.hypot(x - (s.ax + (s.bx - s.ax) * t), z - (s.az + (s.bz - s.az) * t));
  }

  /** Real road name when the file has one, otherwise the class name. */
  private nameOf(n: number, cls: number): string { return (n >= 0 ? this.names[n] : '') || (this.classes[cls] ?? 'Road'); }

  /** Nearest centre line within `maxDist` m of (x, z): its name (or class name) and distance, or null. */
  nearest(x: number, z: number, maxDist = 25): { cls: number; name: string; dist: number } | null {
    let best = maxDist, cls = -1, nm = -1;
    const n = Math.ceil(maxDist / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let ix = cx - n; ix <= cx + n; ix++) for (let iz = cz - n; iz <= cz + n; iz++) {
      const cell = this.grid.get(key(ix, iz));
      if (!cell) continue;
      for (const si of cell) {
        const s = this.segs[si];
        if (x < s.minX - maxDist || x > s.maxX + maxDist || z < s.minZ - maxDist || z > s.maxZ + maxDist) continue;
        const d = this.distTo(s, x, z);
        if (d < best - 1 || (d <= best + 1 && (cls < 0 || s.c < cls))) { best = Math.min(best, d); cls = s.c; nm = s.n; } // at a junction the higher class wins (within 1 m)
      }
    }
    return cls < 0 ? null : { cls, name: this.nameOf(nm, cls), dist: best };
  }

  /** W1: width record (lanes, carriageway, shoulders, source, confidence) of the nearest line within `maxDist` m; null when no road is near or that road has none (only motorway / trunk / primary have one). */
  widthInfoAt(x: number, z: number, maxDist = 25): LineWidth | null {
    let best = maxDist, w: LineWidth | null = null;
    const n = Math.ceil(maxDist / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let ix = cx - n; ix <= cx + n; ix++) for (let iz = cz - n; iz <= cz + n; iz++) {
      const cell = this.grid.get(key(ix, iz));
      if (!cell) continue;
      for (const si of cell) {
        const sg = this.segs[si];
        if (x < sg.minX - maxDist || x > sg.maxX + maxDist || z < sg.minZ - maxDist || z > sg.maxZ + maxDist) continue;
        const d = this.distTo(sg, x, z);
        if (d < best) { best = d; w = this.lines[sg.li].w; }
      }
    }
    return w;
  }

  /** 0..1: 1 on the paved road, falling to 0 over the verge (`shoulder` m). Used by the ground shader, grass, trees and the surface kind under the wheels. */
  surfaceWeight(x: number, z: number): number {
    const cell = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return 0;
    const sh = this.opt.surface.shoulder;
    let w = 0;
    for (const si of cell) {
      const s = this.segs[si];
      const hw = s.hw;
      const r = hw + sh;
      if (x < s.minX - r || x > s.maxX + r || z < s.minZ - r || z > s.maxZ + r) continue;
      const d = this.distTo(s, x, z);
      if (d >= r) continue;
      const k = d <= hw ? 1 : smooth(1 - (d - hw) / sh);
      if (k > w) { w = k; if (w >= 1) break; }
    }
    return w;
  }

  /** True when (x, z) is closer than `margin` m to the EDGE of any road (the paved half width is added). */
  nearEdge(x: number, z: number, margin: number): boolean {
    const cell = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return false;
    for (const si of cell) {
      const s = this.segs[si];
      const r = s.hw + margin;
      if (x < s.minX - r || x > s.maxX + r || z < s.minZ - r || z > s.maxZ + r) continue;
      if (this.distTo(s, x, z) < r) return true;
    }
    return false;
  }

  /** Points for the name labels: one at the start of every line and then one every `spacing` m along it (at most `max` points; the longest lines first are NOT favoured: all lines get their start point). */
  labelPoints(spacing: number, max: number): { x: number; z: number; cls: number; name: string }[] {
    const out: { x: number; z: number; cls: number; name: string }[] = [];
    let acc = Infinity, last = -1, lastLi = -1, lx = 0, lz = 0;
    for (const s of this.segs) {
      if (Math.abs(s.ax - lx) > 0.5 || Math.abs(s.az - lz) > 0.5 || s.c !== last || s.li !== lastLi) acc = Infinity; // a new line starts here
      let t = 0;
      if (acc === Infinity) { out.push({ x: s.ax, z: s.az, cls: s.c, name: this.nameOf(s.n, s.c) }); acc = 0; }
      acc += s.len;
      while (acc >= spacing) { // a label inside this segment
        t = Math.max(0, Math.min(s.len, s.len - (acc - spacing)));
        out.push({ x: s.ax + (s.bx - s.ax) * (t / s.len), z: s.az + (s.bz - s.az) * (t / s.len), cls: s.c, name: this.nameOf(s.n, s.c) });
        acc -= spacing;
      }
      last = s.c; lastLi = s.li; lx = s.bx; lz = s.bz;
    }
    if (out.length <= max) return out;
    const k = out.length / max; // too many: keep an even share
    return Array.from({ length: max }, (_, i) => out[Math.floor(i * k)]);
  }

  /** The segments whose box touches the rectangle (each once). */
  private segsIn(x0: number, z0: number, x1: number, z1: number): Seg[] {
    const seen = new Set<number>();
    const out: Seg[] = [];
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
      const cell = this.grid.get(key(ix, iz));
      if (!cell) continue;
      for (const si of cell) {
        if (seen.has(si)) continue;
        seen.add(si);
        const s = this.segs[si];
        if (s.maxX < x0 || s.minX > x1 || s.maxZ < z0 || s.minZ > z1) continue;
        out.push(s);
      }
    }
    return out;
  }

  /** Calls `fn` for every centre-line piece whose box touches the rectangle (class index + end points, game metres). Used by the minimap. */
  forEachSegIn(x0: number, z0: number, x1: number, z1: number, fn: (cls: number, ax: number, az: number, bx: number, bz: number) => void): void {
    for (const s of this.segsIn(x0, z0, x1, z1)) fn(s.c, s.ax, s.az, s.bx, s.bz);
  }

  /** Ribbon geometry of the centre lines of one chunk (a piece belongs to the chunk that holds its start), or null when no line starts in it. `ox`, `oz` = chunk origin. */
  buildChunk(ox: number, oz: number, S: number, heightAt: (x: number, z: number) => number, extraLift = 0): THREE.BufferGeometry | null {
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const hw = this.opt.width / 2, lift = this.opt.lift + extraLift, step = this.opt.step;
    for (const s of this.segsIn(ox - hw, oz - hw, ox + S + hw, oz + S + hw)) {
      const dx = (s.bx - s.ax) / s.len, dz = (s.bz - s.az) / s.len, nx = -dz, nz = dx;
      const c = COLOURS[s.c] ?? COLOURS[2];
      for (let t = 0; t < s.len; t += step) {
        const t1 = Math.min(s.len, t + step);
        const px = s.ax + dx * t, pz = s.az + dz * t;
        if (px < ox || px >= ox + S || pz < oz || pz >= oz + S) continue;
        const qx = s.ax + dx * t1, qz = s.az + dz * t1;
        const b = pos.length / 3;
        const v = (x: number, z: number): void => { pos.push(x - ox, heightAt(x, z) + lift, z - oz); col.push(c[0], c[1], c[2]); };
        v(px + nx * hw, pz + nz * hw); v(px - nx * hw, pz - nz * hw); v(qx + nx * hw, qz + nz * hw); v(qx - nx * hw, qz - nz * hw);
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); // counter-clockwise seen from above (faces up; checked by test:stream)
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  // ------------------------------------------------------------------ bridges

  private pointAt(L: Line, d: number): { x: number; z: number } {
    const dd = Math.max(0, Math.min(L.length, d));
    let lo = 0, hi = L.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L.cum[m] <= dd) lo = m; else hi = m; }
    const span = L.cum[hi] - L.cum[lo];
    const t = span > 0 ? (dd - L.cum[lo]) / span : 0;
    return { x: L.xs[lo] + (L.xs[hi] - L.xs[lo]) * t, z: L.zs[lo] + (L.zs[hi] - L.zs[lo]) * t };
  }

  /** Finds the water crossings of one line (once) and makes its bridges. Needs `attachTerrain`. */
  private scanLine(li: number): void {
    const L = this.lines[li], P = this.probe;
    if (L.scanned || !P) return;
    L.scanned = true;
    if (L.elev) return; // RC-3b: the deck is made by buildElevated, not by the water scan
    const B = this.opt.surface.bridge, lift = this.opt.surface.lift;
    const wetAt = (d: number): number => { const p = this.pointAt(L, d); return P.waterAt(p.x, p.z); };
    // 1. wet runs along the line (coarse scan, the edges are refined by bisection)
    const runs: { a: number; b: number; lvl: number }[] = [];
    const n = Math.ceil(L.length / B.scanStep);
    let open: { a: number; lvl: number } | null = null;
    let prevD = 0;
    for (let i = 0; i <= n; i++) {
      const d = Math.min(L.length, i * B.scanStep);
      const w = wetAt(d);
      if (!Number.isNaN(w)) {
        if (!open) {
          let lo = prevD, hi = d; // dry at lo, wet at hi
          if (i === 0) lo = hi = 0;
          else for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (Number.isNaN(wetAt(m))) lo = m; else hi = m; }
          open = { a: hi, lvl: w };
        } else open.lvl = Math.max(open.lvl, w);
      } else if (open) {
        let lo = prevD, hi = d; // wet at lo, dry at hi
        for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (Number.isNaN(wetAt(m))) hi = m; else lo = m; }
        runs.push({ a: open.a, b: lo, lvl: open.lvl });
        open = null;
      }
      prevD = d;
    }
    if (open) runs.push({ a: open.a, b: L.length, lvl: open.lvl });
    // 2. runs that are close together share a bridge
    const merged: { a: number; b: number; lvl: number }[] = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r.a - last.b < B.mergeGap) { last.b = r.b; last.lvl = Math.max(last.lvl, r.lvl); } else merged.push({ ...r });
    }
    // 3. a bridge for every run (bridges whose ramps would overlap are joined)
    const out: { a: number; b: number; lvl: number }[] = [];
    for (const r of merged) {
      if (r.b - r.a < B.minSpan) continue;
      const last = out[out.length - 1];
      if (last) {
        const prev = this.bridgeExtent(L, last.a, last.b, last.lvl, B, lift, P);
        const next = this.bridgeExtent(L, r.a, r.b, r.lvl, B, lift, P);
        if (next.d0 <= prev.d1 + 5) { last.b = r.b; last.lvl = Math.max(last.lvl, r.lvl); continue; }
      }
      out.push({ ...r });
    }
    for (const r of out) {
      const br = this.makeBridge(li, L, r.a, r.b, r.lvl, B, lift, P);
      if (br) { L.bridges.push(br); this.bridges.push(br); }
    }
  }

  /** Where a bridge over the wet run [a, b] has its ramps' feet and how high the deck is. */
  private bridgeExtent(L: Line, a: number, b: number, lvl: number, B: BridgeOptions, lift: number, P: TerrainProbe): { sA: number; sB: number; top: number; d0: number; d1: number } {
    const sA = Math.max(0, a - B.pad), sB = Math.min(L.length, b + B.pad);
    const pa = this.pointAt(L, sA), pb = this.pointAt(L, sB);
    const gA = P.groundAt(pa.x, pa.z) + lift, gB = P.groundAt(pb.x, pb.z) + lift;
    const top = Math.max(lvl + B.clearance, gA, gB);
    const d0 = sA > 0 ? Math.max(0, sA - (top - gA) / B.maxGrade) : 0;
    const d1 = sB < L.length ? Math.min(L.length, sB + (top - gB) / B.maxGrade) : L.length;
    return { sA, sB, top, d0, d1 };
  }

  private makeBridge(li: number, L: Line, a: number, b: number, lvl: number, B: BridgeOptions, lift: number, P: TerrainProbe): Bridge | null {
    const e = this.bridgeExtent(L, a, b, lvl, B, lift, P);
    if (e.d1 - e.d0 < 1) return null;
    const pts: BridgePt[] = [];
    const count = Math.max(1, Math.ceil((e.d1 - e.d0) / B.piece));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i <= count; i++) {
      const d = e.d0 + ((e.d1 - e.d0) * i) / count;
      const p = this.pointAt(L, d);
      let y = e.top;
      if (d < e.sA) y = e.top - (e.sA - d) * B.maxGrade;
      else if (d > e.sB) y = e.top - (d - e.sB) * B.maxGrade;
      y = Math.max(y, P.groundAt(p.x, p.z) + lift); // never under the ground
      pts.push({ x: p.x, y, z: p.z });
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const hw = L.hw;
    return { line: li, cls: L.c, hw, cw: L.w && L.w.marked ? L.w.cw : 0, div: L.w ? L.w.divided : false, d0: e.d0, d1: e.d1, pts, minX: minX - hw - 2, maxX: maxX + hw + 2, minZ: minZ - hw - 2, maxZ: maxZ + hw + 2 };
  }

  private inBridge(L: Line, d: number): boolean {
    for (const b of L.bridges) if (d >= b.d0 && d <= b.d1) return true;
    return false;
  }

  // ------------------------------------------------------------------ road surface + bridge decks

  /**
   * Asphalt ribbon of one chunk (pieces that start in the chunk; none over a bridge) and the bridge decks that start in it.
   * `lod` 0 = a piece every `step` m with lines, each coarser LOD doubles the step and drops the lines. Positions are chunk-local.
   */
  buildSurface(ox: number, oz: number, S: number, heightAt: (x: number, z: number) => number, lod: number, extraLift = 0): { road: THREE.BufferGeometry | null; bridge: THREE.BufferGeometry | null } {
    const out: { road: THREE.BufferGeometry | null; bridge: THREE.BufferGeometry | null } = { road: null, bridge: null };
    if (!this.opt.surface.enabled) return out;
    const reach = this.reach;
    const segs = this.segsIn(ox - reach, oz - reach, ox + S + reach, oz + S + reach);
    for (const s of segs) this.scanLine(s.li);
    out.road = this.roadRibbon(segs, ox, oz, S, heightAt, lod, extraLift);
    out.bridge = this.bridgeMesh(ox, oz, S, heightAt);
    return out;
  }

  private roadRibbon(segs: Seg[], ox: number, oz: number, S: number, heightAt: (x: number, z: number) => number, lod: number, extraLift: number): THREE.BufferGeometry | null {
    const SF = this.opt.surface;
    const pos: number[] = [], col: number[] = [], idx: number[] = [], nor: number[] = [];
    const step = SF.step * Math.pow(2, Math.min(3, lod));
    const lift = SF.lift + extraLift;
    const quad = (a: number[], b: number[], c: number[], d: number[], k: [number, number, number]): void => { // a, b = start left / right; c, d = end left / right
      const i = pos.length / 3;
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      for (let n = 0; n < 4; n++) { col.push(k[0], k[1], k[2]); nor.push(0, 1, 0); }
      idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    };
    /** A vertical face (4 corners in order round it), turned so that it faces along `nm`. */
    const face = (p: number[][], k: [number, number, number], nm: number[]): void => {
      const i = pos.length / 3;
      for (const v of p) { pos.push(v[0], v[1], v[2]); col.push(k[0], k[1], k[2]); nor.push(nm[0], nm[1], nm[2]); }
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (c[0] * nm[0] + c[1] * nm[1] + c[2] * nm[2] >= 0) idx.push(i, i + 1, i + 2, i, i + 2, i + 3); else idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    };
    for (const s of segs) {
      const L = this.lines[s.li];
      if (L.elev) continue; // RC-3b: the deck mesh replaces the ground ribbon
      const hw = s.hw;
      const W = L.w; // W1: highway line with a width record (carriageway + shoulders + lane marking)
      const lines = lod === 0 && (W !== null ? W.marked : hw >= SF.linesFrom);
      const dx = (s.bx - s.ax) / s.len, dz = (s.bz - s.az) / s.len, nx = -dz, nz = dx;
      for (let t = 0; t < s.len; t += step) {
        const px = s.ax + dx * t, pz = s.az + dz * t;
        if (px < ox || px >= ox + S || pz < oz || pz >= oz + S) continue; // the chunk that holds the start draws the piece
        const t1 = Math.min(s.len, t + step);
        if (L.bridges.length && (this.inBridge(L, s.d0 + t) || this.inBridge(L, s.d0 + t1))) continue; // the bridge deck is there
        const qx = s.ax + dx * t1, qz = s.az + dz * t1;
        // cross-section at both ends: left / right ground heights (the strip follows the ground, no levelling)
        const hL0 = heightAt(px + nx * hw, pz + nz * hw) + lift, hR0 = heightAt(px - nx * hw, pz - nz * hw) + lift;
        const hL1 = heightAt(qx + nx * hw, qz + nz * hw) + lift, hR1 = heightAt(qx - nx * hw, qz - nz * hw) + lift;
        const P = (x: number, z: number, h: number): number[] => [x - ox, h, z - oz];
        if (W) { // carriageway in asphalt, a paved shoulder on each side in its own colour (same plane, no overlap)
          const c2 = W.cw / 2;
          const hs = (lat: number, a: number, b: number): number => a + (b - a) * ((hw - lat) / (2 * hw));
          const band = (l1: number, l0: number, k: [number, number, number]): void => quad(
            P(px + nx * l1, pz + nz * l1, hs(l1, hL0, hR0)), P(px + nx * l0, pz + nz * l0, hs(l0, hL0, hR0)),
            P(qx + nx * l1, qz + nz * l1, hs(l1, hL1, hR1)), P(qx + nx * l0, qz + nz * l0, hs(l0, hL1, hR1)), k);
          band(c2, -c2, SF.asphalt);
          if (hw > c2 + 0.01) { band(hw, c2, SF.shoulderColour); band(-c2, -hw, SF.shoulderColour); }
        } else {
          quad(P(px + nx * hw, pz + nz * hw, hL0), P(px - nx * hw, pz - nz * hw, hR0), P(qx + nx * hw, qz + nz * hw, hL1), P(qx - nx * hw, qz - nz * hw, hR1), SF.asphalt);
        }
        if (!lines) continue;
        if (W) { // lane marking: white edge lines, white dashed lane dividers, yellow centre line on a two-way road (double from 4 lanes), none between the carriageways of a divided road
          const c2 = W.cw / 2, laneW = W.cw / W.lanes;
          const mark = (o: number, w: number, k: [number, number, number], ta: number, tb: number): void => {
            const ax = s.ax + dx * ta, az = s.az + dz * ta, bx = s.ax + dx * tb, bz = s.az + dz * tb;
            const l0 = o + w / 2, r0 = o - w / 2;
            const hh = (x: number, z: number, lat: number): number => heightAt(x + nx * lat, z + nz * lat) + lift + 0.02;
            quad(P(ax + nx * l0, az + nz * l0, hh(ax, az, l0)), P(ax + nx * r0, az + nz * r0, hh(ax, az, r0)), P(bx + nx * l0, bz + nz * l0, hh(bx, bz, l0)), P(bx + nx * r0, bz + nz * r0, hh(bx, bz, r0)), k);
          };
          const D = SF.laneDash;
          const dash = (o: number): void => {
            for (let ds = Math.floor((s.d0 + t) / D.period) * D.period - s.d0; ds < t1; ds += D.period) {
              const ta = Math.max(t, ds), tb = Math.min(t1, ds + D.len);
              if (tb > ta + 0.05) mark(o, 0.12, SF.lineEdge, ta, tb);
            }
          };
          mark(c2 - 0.2, 0.15, SF.lineEdge, t, t1);
          mark(-(c2 - 0.2), 0.15, SF.lineEdge, t, t1);
          for (let n = 1; n < W.lanes; n++) {
            const o = -c2 + n * laneW;
            if (!W.divided && W.lanes % 2 === 0 && n === W.lanes / 2) {
              if (W.lanes >= 4) { mark(o + 0.12, 0.1, SF.lineCentre, t, t1); mark(o - 0.12, 0.1, SF.lineCentre, t, t1); } else mark(o, 0.14, SF.lineCentre, t, t1);
            } else dash(o);
          }
          if (W.divided && W.partner !== 0 && W.gap > 0) { // M07 median: kerb along this carriageway's inner edge, this line's half of the concrete barrier in the middle
            const M = SF.median, sg = W.partner, free = W.gap - 2 * hw;
            const box = (a: number, b: number, h: number, k: [number, number, number]): void => { // lateral range [a, b], h m high
              const l0 = Math.min(a, b), l1 = Math.max(a, b), lc = (l0 + l1) / 2;
              const y0 = heightAt(px + nx * lc, pz + nz * lc) + lift, y1 = heightAt(qx + nx * lc, qz + nz * lc) + lift;
              const pt = (x: number, z: number, lat: number, y: number): number[] => P(x + nx * lat, z + nz * lat, y);
              quad(pt(px, pz, l1, y0 + h), pt(px, pz, l0, y0 + h), pt(qx, qz, l1, y1 + h), pt(qx, qz, l0, y1 + h), k);
              face([pt(px, pz, l1, y0), pt(qx, qz, l1, y1), pt(qx, qz, l1, y1 + h), pt(px, pz, l1, y0 + h)], k, [nx, 0, nz]);
              face([pt(px, pz, l0, y0), pt(qx, qz, l0, y1), pt(qx, qz, l0, y1 + h), pt(px, pz, l0, y0 + h)], k, [-nx, 0, -nz]);
            };
            if (free >= M.minForBarrier) {
              if (free >= M.minForKerb) box(sg * hw, sg * (hw + M.kerbW), M.kerbH, SF.concrete);
              box(sg * (W.gap / 2 - M.barrierW / 2), sg * W.gap / 2, M.barrierH, SF.concrete);
            }
          }
          continue;
        }
        // a strip at lateral offset `o` (m, + = left) and width `w`, 2 cm above the asphalt
        const strip = (o: number, w: number, k: [number, number, number]): void => {
          const f = (lat: number, hA: number, hB: number): number => hA + (hB - hA) * ((hw - lat) / (2 * hw));
          const l0 = o + w / 2, r0 = o - w / 2;
          quad(
            P(px + nx * l0, pz + nz * l0, f(l0, hL0, hR0) + 0.02), P(px + nx * r0, pz + nz * r0, f(r0, hL0, hR0) + 0.02),
            P(qx + nx * l0, qz + nz * l0, f(l0, hL1, hR1) + 0.02), P(qx + nx * r0, qz + nz * r0, f(r0, hL1, hR1) + 0.02), k,
          );
        };
        strip(0, 0.14, SF.lineCentre);
        strip(hw - 0.4, 0.12, SF.lineEdge);
        strip(-(hw - 0.4), 0.12, SF.lineEdge);
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  }

  private bridgeMesh(ox: number, oz: number, S: number, heightAt: (x: number, z: number) => number): THREE.BufferGeometry | null {
    const SF = this.opt.surface, B = SF.bridge;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    /** One flat face (4 corners around it), turned so that its normal points away from `inside`. */
    const face = (p: number[][], k: [number, number, number], inside: number[]): void => {
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const cx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4 - inside[0], cy = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4 - inside[1], cz = (p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4 - inside[2];
      const q = n[0] * cx + n[1] * cy + n[2] * cz >= 0 ? [p[0], p[1], p[2], p[3]] : [p[0], p[3], p[2], p[1]];
      const i = pos.length / 3;
      for (const v of q) { pos.push(v[0], v[1], v[2]); col.push(k[0], k[1], k[2]); }
      idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    };
    /** A box between two cross-sections: centres a and b (x, z), lateral range [l0, l1] (+ = right), heights [y0a..y1a] at a and [y0b..y1b] at b. */
    const box = (ax: number, az: number, bx: number, bz: number, l0: number, l1: number, y0a: number, y1a: number, y0b: number, y1b: number, sideK: [number, number, number], topK: [number, number, number]): void => {
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const rx = (bz - az) / len, rz = -(bx - ax) / len;
      const c = (x: number, z: number, l: number, y: number): number[] => [x + rx * l - ox, y, z + rz * l - oz];
      const A0 = c(ax, az, l0, y0a), A1 = c(ax, az, l1, y0a), A2 = c(ax, az, l1, y1a), A3 = c(ax, az, l0, y1a);
      const B0 = c(bx, bz, l0, y0b), B1 = c(bx, bz, l1, y0b), B2 = c(bx, bz, l1, y1b), B3 = c(bx, bz, l0, y1b);
      const mid = [(A0[0] + B2[0]) / 2, (A0[1] + B2[1]) / 2, (A0[2] + B2[2]) / 2];
      face([A3, A2, B2, B3], topK, mid); // top
      face([A0, A1, B1, B0], sideK, mid); // bottom
      face([A0, A3, B3, B0], sideK, mid); // side l0
      face([A1, A2, B2, B1], sideK, mid); // side l1
      face([A0, A1, A2, A3], sideK, mid); // end a
      face([B0, B1, B2, B3], sideK, mid); // end b
    };
    const lineQuad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, o: number, w: number, k: [number, number, number]): void => {
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const rx = (bz - az) / len, rz = -(bx - ax) / len;
      const p = (x: number, y: number, z: number, l: number): number[] => [x + rx * l - ox, y + 0.025, z + rz * l - oz];
      face([p(ax, ay, az, o - w / 2), p(ax, ay, az, o + w / 2), p(bx, by, bz, o + w / 2), p(bx, by, bz, o - w / 2)], k, [(ax + bx) / 2 - ox, Math.min(ay, by) - 5, (az + bz) / 2 - oz]);
    };
    const DD = this.opt.elevated?.detail;
    for (const br of this.bridges) {
      if (br.maxX < ox || br.minX > ox + S || br.maxZ < oz || br.minZ > oz + S) continue;
      const hw = br.hw, T = br.thick ?? B.thickness, rail = br.rail ?? B.rail, railW = br.railW ?? B.railW;
      let along = br.d0;
      for (let j = 0; j + 1 < br.pts.length; j++) {
        const a = br.pts[j], b = br.pts[j + 1];
        const plen = Math.hypot(b.x - a.x, b.z - a.z);
        const s0 = along; along += plen;
        if (a.x < ox || a.x >= ox + S || a.z < oz || a.z >= oz + S) continue; // the chunk that holds the piece start draws it
        box(a.x, a.z, b.x, b.z, -hw, hw, a.y - T, a.y, b.y - T, b.y, SF.concrete, SF.asphalt); // deck slab, asphalt on top
        if (br.elev && DD) { // RC-3c: elevated deck detail (New Jersey parapet + steel handrail, lane dashes, median barrier, expansion joints)
          this.deckDetail(br, j, s0, plen, box, lineQuad, DD);
          continue;
        }
        if (!br.openR?.[j]) box(a.x, a.z, b.x, b.z, hw - railW, hw, a.y, a.y + rail, b.y, b.y + rail, SF.concrete, SF.concrete); // railings (left out at a junction opening)
        if (!br.openL?.[j]) box(a.x, a.z, b.x, b.z, -hw, -hw + railW, a.y, a.y + rail, b.y, b.y + rail, SF.concrete, SF.concrete);
        if (br.cw > 0 || hw >= SF.linesFrom) {
          const edge = br.cw > 0 ? br.cw / 2 - 0.2 : hw - 0.9; // W1: edge lines on the carriageway edge, no centre line between the carriageways of a divided road
          if (!br.div) lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, 0, 0.14, SF.lineCentre);
          lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, edge, 0.12, SF.lineEdge);
          lineQuad(a.x, a.y, a.z, b.x, b.y, b.z, -edge, 0.12, SF.lineEdge);
        }
        if (!br.elev && j % Math.max(1, Math.round(B.pierStep / Math.max(1, plen))) === 0) { // a pier down to the ground / river bed
          const g = heightAt(a.x, a.z), bottom = a.y - T;
          if (bottom - g > 1.0 && plen > 0.01) {
            const half = Math.min(hw * 0.5, 3.5), along = B.pierSize / 2;
            const fx = (b.x - a.x) / plen, fz = (b.z - a.z) / plen;
            box(a.x - fx * along, a.z - fz * along, a.x + fx * along, a.z + fz * along, -half, half, g - 0.8, bottom, g - 0.8, bottom, SF.concrete, SF.concrete);
          }
        }
      }
    }
    const EO = this.opt.elevated;
    if (EO && this.piers.length) { // RC-3b piers: a column down to the ground and a crosshead under the deck (in the median of a divided pair: one column, a long crosshead under both decks)
      for (const p of this.piers) {
        if (p.x < ox || p.x >= ox + S || p.z < oz || p.z >= oz + S) continue;
        const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), along = EO.headAlong / 2;
        const headTop = p.soffit, headBot = p.soffit - EO.headDepth, g = heightAt(p.x, p.z);
        box(p.x - fx * along, p.z - fz * along, p.x + fx * along, p.z + fz * along, -p.len / 2, p.len / 2, headBot, headTop, headBot, headTop, SF.concrete, SF.concrete);
        if (headBot - g > 0.3) {
          const ca = EO.column[1] / 2, cw = EO.column[0] / 2;
          box(p.x - fx * ca, p.z - fz * ca, p.x + fx * ca, p.z + fz * ca, -cw, cw, g - 0.8, headBot, g - 0.8, headBot, SF.concrete, SF.concrete);
        }
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
}

let current: RoadLines | null = null;
export function setBdRoadLines(r: RoadLines | null): void { current = r; }
export function getBdRoadLines(): RoadLines | null { return current; }
