import * as THREE from 'three';
import { Config } from '../core/Config';

/**
 * UNION PACKAGE (Step SH-2b): the one place where ALL hand-made / extracted data of the Shimabari union lives, per 500 m chunk.
 *
 *   public/data/shimabari/pkg_index.json          manifest: which chunks have a file (and how many features of each category)
 *   public/data/shimabari/pkg/p_<cx>_<cz>.json    one file per chunk, ALL categories together (short keys)
 *
 * Categories (key in the chunk file): r roads, w water, b buildings, t trees, f fields. Format, units and rules: docs/SHIMABARI_PACKAGE_BN.md.
 * Coordinates in a chunk file are METRES in the chunk's own frame: origin = north-west corner of the chunk, x east, z south
 * (the same frame as the chunk group in WorldManager and as the satellite tile). A feature belongs to the chunk of its first point /
 * centre; its coordinates may run past 0..500 (no clipping), so a road or a pond that crosses a chunk border is stored ONCE.
 *
 * The streamer part: later steps (SH-3 roads, SH-4 water, SH-5 houses / trees / fields) register ONE builder per category. When a chunk is
 * built, WorldManager calls `attach()`: the chunk file is fetched (cached), validated, and every builder gets the features of its category and
 * returns an Object3D that is added to the chunk group and disposed with it. A missing or empty chunk file is NOT an error.
 * Without builders (SH-2b) the package loads, validates and streams, and draws nothing.
 */

export const PKG_VERSION = 1;
export const PKG_CATEGORIES = ['r', 'w', 'b', 't', 'f'] as const;
export type PkgCat = (typeof PKG_CATEGORIES)[number];

/** Common to every feature: `e` = 1 when the value is an ESTIMATE (auto-detected / guessed), absent when measured or confirmed by the user; `i` = optional id for user corrections. */
interface PkgBase { e?: 0 | 1; i?: string }
/** Road: centre line `p` = [x0, z0, x1, z1, ...]. k: 0 highway, 1 union / upazila road, 2 village road, 3 footpath / ail. w = width m, h = crown height above the surrounding ground m (rules: SHIMABARI_REF_BN.md 2a), br = 1 bridge. */
export interface PkgRoad extends PkgBase { k: 0 | 1 | 2 | 3; p: number[]; w?: number; h?: number; br?: 0 | 1; n?: string; /** crown height scale per point 0..1 (1 = full), fades the embankment out towards the union boundary (SH-3b) */ hs?: number[] }
/** Water: `p` = ring [x0, z0, ...] for a pond / wide river (area), or a centre line with `w` width for a khal / narrow river. k: 0 river, 1 khal, 2 pukur. d = depth m, bh = bank height above the ground m, line = 1 when `p` is a centre line. */
export interface PkgWater extends PkgBase { k: 0 | 1 | 2; p: number[]; line?: 0 | 1; w?: number; d?: number; bh?: number }
/** Building footprint ring `p`. k: 0 kacha (tin / mud), 1 pakka brick, 2 multi-storey, 3 shop, 4 mosque / school / public, 5 shed. f = floors, a = yaw (degrees, optional), pl = plinth: 0 at the nearest road level, 1 on the ground, 2 lower than the highway; ph = plinth height m (overrides). */
export interface PkgBuilding extends PkgBase { k: 0 | 1 | 2 | 3 | 4 | 5; p: number[]; f?: number; a?: number; pl?: 0 | 1 | 2; ph?: number }
/** Trees as one flat list per feature: `p` = [x0, z0, x1, z1, ...] points, k = species (0 mango, 1 banana, 2 coconut, 3 betel nut, 4 rain tree / mahogany, 5 palm, 6 bamboo, 7 other), h = height m. */
export interface PkgTrees extends PkgBase { k: number; p: number[]; h?: number }
/** Field / land cover ring `p`. k: 0 dhan (paddy), 1 vegetables, 2 orchard / bagan, 3 bare soil, 4 sand / silt, 5 yard (uthon), 6 grass. */
export interface PkgField extends PkgBase { k: 0 | 1 | 2 | 3 | 4 | 5 | 6; p: number[] }

export interface PkgChunk {
  v: number; cx: number; cz: number;
  r?: PkgRoad[]; w?: PkgWater[]; b?: PkgBuilding[]; t?: PkgTrees[]; f?: PkgField[];
}

export interface PkgIndex { v: number; chunk: number; chunks: [number, number, number, number, number, number, number][]; cats: string }

export type PkgResult = { ok: true; chunk: PkgChunk } | { ok: false; error: string };

const MAX_K: Record<PkgCat, number> = { r: 3, w: 2, b: 5, t: 7, f: 6 };
/** Coordinates may run past the chunk (features are not clipped) but never absurdly far. */
const COORD_LIMIT = 5000;

/** Checks a parsed chunk file. Anything wrong = `ok: false` with a short reason (the chunk is then skipped, the game goes on). */
export function validatePkgChunk(raw: unknown, cx: number, cz: number): PkgResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'not an object' };
  const o = raw as Record<string, unknown>;
  if (o.v !== PKG_VERSION) return { ok: false, error: `version ${String(o.v)} (expected ${PKG_VERSION})` };
  if (o.cx !== cx || o.cz !== cz) return { ok: false, error: `file says chunk ${String(o.cx)},${String(o.cz)} but was asked for ${cx},${cz}` };
  for (const cat of PKG_CATEGORIES) {
    const list = o[cat];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return { ok: false, error: `${cat}: not a list` };
    for (let n = 0; n < list.length; n++) {
      const f = list[n] as Record<string, unknown> | null;
      const tag = `${cat}[${n}]`;
      if (!f || typeof f !== 'object') return { ok: false, error: `${tag}: not an object` };
      if (typeof f.k !== 'number' || !Number.isInteger(f.k) || f.k < 0 || f.k > MAX_K[cat]) return { ok: false, error: `${tag}: bad k ${String(f.k)}` };
      const p = f.p;
      if (!Array.isArray(p) || p.length % 2 !== 0 || p.length === 0) return { ok: false, error: `${tag}: p must be a non-empty list of x, z pairs` };
      const need = cat === 't' ? 2 : cat === 'r' ? 4 : cat === 'w' && f.line ? 4 : cat === 'w' || cat === 'b' || cat === 'f' ? 6 : 2;
      if (p.length < need) return { ok: false, error: `${tag}: p needs at least ${need / 2} points` };
      for (const v of p) if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > COORD_LIMIT) return { ok: false, error: `${tag}: bad coordinate ${String(v)}` };
    }
  }
  return { ok: true, chunk: o as unknown as PkgChunk };
}

export interface PkgBuildContext { cx: number; cz: number; ox: number; oz: number; lod: number }
/** One builder per category (registered by SH-3 / SH-4 / SH-5). `build` returns what to add to the chunk group (local frame), or null. */
export interface PkgBuilder<T> {
  cat: PkgCat;
  /** Highest LOD (0 = most detailed) that gets this category; default 1. */
  maxLod?: number;
  build(features: T[], ctx: PkgBuildContext): THREE.Object3D | null;
  /** Custom cleanup; default: dispose every geometry under the object (materials are shared, so they are NOT disposed). */
  dispose?(obj: THREE.Object3D): void;
}

export interface PkgHandle { dispose(): void }

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => { const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; g?.dispose(); });
}

export type FetchJson = (url: string) => Promise<unknown | null>;

const defaultFetchJson: FetchJson = async (url) => {
  const r = await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

export class UnionPackage {
  ready = false;
  /** True when the manifest could not be loaded (the package stays off for good). */
  failed = false;
  private files = new Set<string>();
  private baseUrl = '';
  private fetchJson: FetchJson = defaultFetchJson;
  private builders: PkgBuilder<never>[] = [];
  private cache = new Map<string, PkgChunk | null>();
  private loading = new Map<string, Promise<PkgChunk | null>>();
  private onReady: (() => void)[] = [];
  /** Counters for the debug overlay / tests. */
  readonly stats = { loaded: 0, empty: 0, rejected: 0, builds: 0 };

  static get available(): boolean { return typeof document !== 'undefined' && typeof fetch !== 'undefined'; } // browser only (the headless test builds UnionPackage by hand)

  /** Loads the manifest (small). Never throws: without it the package stays off. */
  async load(baseUrl: string, fetchJson?: FetchJson): Promise<void> {
    this.baseUrl = baseUrl;
    if (fetchJson) this.fetchJson = fetchJson;
    try {
      const idx = (await this.fetchJson(`${baseUrl}data/shimabari/pkg_index.json`)) as PkgIndex | null;
      if (!idx || idx.v !== PKG_VERSION || !Array.isArray(idx.chunks)) throw new Error('pkg_index.json missing or wrong version');
      for (const c of idx.chunks) this.files.add(`${c[0]},${c[1]}`);
      this.ready = true;
      for (const f of this.onReady) f();
      this.onReady = [];
    } catch (e) {
      this.failed = true;
      console.warn('Shimabari package not loaded (nothing extra is built):', e);
    }
  }

  whenReady(f: () => void): void { if (this.ready) f(); else this.onReady.push(f); }
  has(cx: number, cz: number): boolean { return this.ready && this.files.has(`${cx},${cz}`); }
  register<T>(b: PkgBuilder<T>): void { this.builders.push(b as unknown as PkgBuilder<never>); }

  /**
   * Streams the package into chunk (cx, cz): fetch (cached) -> validate -> every builder -> objects added to `parent`.
   * `alive()` tells whether the chunk still exists when the data arrives. Returns null when the chunk has no file.
   */
  attach(cx: number, cz: number, lod: number, parent: THREE.Object3D, alive: () => boolean): PkgHandle | null {
    if (!this.has(cx, cz)) return null;
    const made: { obj: THREE.Object3D; b: PkgBuilder<never> }[] = [];
    let released = false;
    const handle: PkgHandle = {
      dispose: () => {
        if (released) return;
        released = true;
        for (const m of made) { parent.remove(m.obj); if (m.b.dispose) m.b.dispose(m.obj); else disposeObject(m.obj); }
        made.length = 0;
      },
    };
    void this.get(cx, cz).then((chunk) => {
      if (released) return;
      if (!chunk || !alive()) { handle.dispose(); return; }
      const ctx: PkgBuildContext = { cx, cz, ox: cx * Config.world.chunkSize, oz: cz * Config.world.chunkSize, lod };
      for (const b of this.builders) {
        if (lod > (b.maxLod ?? 1)) continue;
        const list = chunk[b.cat];
        if (!list || list.length === 0) continue;
        const obj = b.build(list as never, ctx);
        if (!obj) continue;
        obj.name = `pkg-${b.cat}`;
        parent.add(obj);
        made.push({ obj, b });
        this.stats.builds++;
      }
    });
    return handle;
  }

  /** The validated chunk (null = no file / empty / rejected). Cached (small LRU), concurrent calls share one fetch. */
  get(cx: number, cz: number): Promise<PkgChunk | null> {
    const key = `${cx},${cz}`;
    if (this.cache.has(key)) { const c = this.cache.get(key)!; this.cache.delete(key); this.cache.set(key, c); return Promise.resolve(c); }
    let p = this.loading.get(key);
    if (!p) {
      p = (async () => {
        try {
          const raw = await this.fetchJson(`${this.baseUrl}data/shimabari/pkg/p_${cx}_${cz}.json`);
          if (raw === null) return null;
          const res = validatePkgChunk(raw, cx, cz);
          if (!res.ok) { this.stats.rejected++; console.warn(`Package chunk ${cx},${cz} rejected: ${res.error}`); return null; }
          this.stats.loaded++;
          if (PKG_CATEGORIES.every((c) => !res.chunk[c] || res.chunk[c]!.length === 0)) this.stats.empty++;
          return res.chunk;
        } catch (e) {
          console.warn(`Package chunk ${cx},${cz} not loaded:`, e);
          return null;
        }
      })().then((c) => {
        this.loading.delete(key);
        this.cache.set(key, c);
        while (this.cache.size > 48) this.cache.delete(this.cache.keys().next().value as string);
        return c;
      });
      this.loading.set(key, p);
    }
    return p;
  }

  dispose(): void { this.cache.clear(); this.loading.clear(); this.builders = []; }
}
