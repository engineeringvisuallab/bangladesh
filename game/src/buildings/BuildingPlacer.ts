import { getSites } from '../world/Sites';
import * as THREE from 'three';
import { Config } from '../core/Config';
import type { TerrainGenerator } from '../terrain';
import { getBdPlaces } from '../terrain/BdPlaces';
import { GRAPH_CELL, type RoadGraph } from '../traffic/RoadGraph';
import { BuildingInstancer, type Placed } from './BuildingInstancer';
import { CityZone } from './CityZone';
import type { LandUse } from './LandUse';
import type { PatchLayer } from './PatchLayer';
import { cellKey, cellOf, CIVIC_RADIUS, hash3, planCivic, planLine, type Item, type PlanCtx } from './BuildingPlan';

export interface PlacerDeps {
  /** World root of the game (positions are WORLD metres, the root carries the floating origin). */
  root: THREE.Object3D;
  graph: RoadGraph;
  terrain: TerrainGenerator;
  /** Optional rectangle (world m) where nothing is built (the prototype yard). */
  avoid?: { x0: number; z0: number; x1: number; z1: number };
}

interface Site { level: string; x: number; z: number; id: number; name: string }
interface Cell { cx: number; cz: number; items: Placed[]; nLines: number; recs: Rec[]; empty: boolean; retryT: number }
interface Rec { x: number; z: number; hw: number; hd: number; c: number; s: number; r: number }

const OCC = 64;

/** Do two turned rectangles overlap (separating axis test, `m` = extra clearance in metres)? */
function overlap(a: Rec, b: Rec, m: number): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > a.r + b.r + m) return false;
  const dx = b.x - a.x, dz = b.z - a.z;
  const axes: [number, number][] = [[a.c, -a.s], [a.s, a.c], [b.c, -b.s], [b.s, b.c]];
  for (const [ux, uz] of axes) {
    const ra = a.hw * Math.abs(ux * a.c - uz * a.s) + a.hd * Math.abs(ux * a.s + uz * a.c);
    const rb = b.hw * Math.abs(ux * b.c - uz * b.s) + b.hd * Math.abs(ux * b.s + uz * b.c);
    if (Math.abs(dx * ux + dz * uz) > ra + rb + m) return false;
  }
  return true;
}

/**
 * BUILDINGS ON THE REAL MAP (Step B2 + B3, prototype, GENERATED - not surveyed): the cells (250 m, the road graph's cells) near the player get
 * buildings along their roads (see BuildingPlan.ts: city / town / village rows) and the civic buildings of the district / thana / union centres.
 * Cells further than `unloadRadius` are taken down again. Needs the road graph (roads stream in tile by tile), the city weight and the place list;
 * it waits for the city weight (and up to 15 s for the places) before it starts.
 */
export class BuildingPlacer {
  private inst: BuildingInstancer;
  private cells = new Map<number, Cell>();
  private occ = new Map<number, Rec[]>();
  private linePlans = new Map<number, Map<number, Item[]>>();
  private civicPlans = new Map<string, Item[]>();
  private sites = new Map<number, Site[]>();
  private civicCircles = new Map<number, { x: number; z: number; r: number }[]>();
  private zone: CityZone | null | undefined = undefined; // undefined = still loading
  private landUse: LandUse | null = null;
  private patches: PatchLayer | null = null;
  private sitesDone = false;
  private waited = 0;
  private lastX = 1e12; private lastZ = 1e12;
  private want: { cx: number; cz: number; d: number }[] = [];
  private pending: { cell: Cell; items: Item[] }[] = [];
  private s: ReturnType<TerrainGenerator['makeSample']>;
  private ctx: PlanCtx;

  constructor(private d: PlacerDeps) {
    this.inst = new BuildingInstancer(d.root, 200);
    this.s = d.terrain.makeSample();
    this.ctx = {
      graph: d.graph,
      ground: (x, z, out) => { d.terrain.sample(x, z, this.s); out.h = this.s.h; out.wet = !Number.isNaN(this.s.water) && this.s.h < this.s.water + 0.2; },
      zone: (x, z) => (this.zone ? this.zone.weight(x, z) : 0.1),
      share: (x, z) => (this.landUse ? this.landUse.share(x, z) : 0.6),
      patch: (x, z, out) => (this.patches ? this.patches.sample(x, z, out) : false),
      civicAt: (x, z) => this.inCivic(x, z),
    };
  }

  get count(): number { return this.inst.count; }
  /** Called when the city weight image has loaded (null = missing: everything is village). */
  setCityZone(z: CityZone | null): void { this.zone = z; }
  /** Called when the land-use image has loaded (null = missing: every cell counts as mixed). Call before setCityZone so the first plan already knows it. */
  setLandUse(l: LandUse | null): void { this.landUse = l; }
  /** Called when the satellite-read patches have loaded (null = none). Before setCityZone, like setLandUse. */
  setPatches(p: PatchLayer | null): void { this.patches = p; }

  private inCivic(x: number, z: number): boolean {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of this.civicCircles.get(cellKey(cellOf(x) + i, cellOf(z) + j)) ?? []) {
      if (Math.hypot(c.x - x, c.z - z) < c.r) return true;
    }
    return false;
  }

  private indexSites(): boolean {
    const pl = getBdPlaces();
    if (!pl) return false;
    for (const p of pl.all()) {
      const site: Site = { level: p.level, x: p.x, z: p.z, id: p.index, name: p.name };
      const k = cellKey(cellOf(p.x), cellOf(p.z));
      const a = this.sites.get(k);
      if (a) a.push(site); else this.sites.set(k, [site]);
      const r = CIVIC_RADIUS[p.level] ?? 110;
      const reach = Math.ceil(r / GRAPH_CELL);
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
        const ck = cellKey(cellOf(p.x) + i, cellOf(p.z) + j);
        const c = this.civicCircles.get(ck);
        if (c) c.push({ x: p.x, z: p.z, r }); else this.civicCircles.set(ck, [{ x: p.x, z: p.z, r }]);
      }
    }
    return true;
  }

  /** Every frame. `focus` = player world position. */
  update(dt: number, focus: THREE.Vector3): void {
    const B = Config.buildings;
    this.inst.beginFrame();
    this.inst.follow(focus.x, focus.z);
    if (this.zone === undefined) return;
    if (!this.sitesDone) {
      this.waited += dt;
      if (this.indexSites() || this.waited > 15) this.sitesDone = true;
      else return;
    }
    // ---- which cells are wanted (recomputed when the player has moved 40 m) ----
    if (Math.hypot(focus.x - this.lastX, focus.z - this.lastZ) > 40) {
      this.lastX = focus.x; this.lastZ = focus.z;
      this.want.length = 0;
      const R = B.loadRadius, c0x = cellOf(focus.x - R), c1x = cellOf(focus.x + R), c0z = cellOf(focus.z - R), c1z = cellOf(focus.z + R);
      for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
        const d = Math.hypot((cx + 0.5) * GRAPH_CELL - focus.x, (cz + 0.5) * GRAPH_CELL - focus.z);
        if (d < R + GRAPH_CELL * 0.7) this.want.push({ cx, cz, d });
      }
      this.want.sort((a, b) => a.d - b.d);
      // take down cells that are too far
      for (const [k, c] of this.cells) {
        if (Math.hypot((c.cx + 0.5) * GRAPH_CELL - focus.x, (c.cz + 0.5) * GRAPH_CELL - focus.z) > B.unloadRadius + GRAPH_CELL * 0.7) this.unload(k, c);
      }
      if (this.linePlans.size > 1500) this.linePlans.clear();
    }
    // ---- load one cell (a cell with no roads yet / with new roads is looked at again every 2 s) ----
    let loaded = 0;
    for (const w of this.want) {
      if (loaded >= 1) break;
      const k = cellKey(w.cx, w.cz);
      const cell = this.cells.get(k);
      const lines = this.d.graph.cellLines(w.cx, w.cz);
      if (cell) {
        if (cell.empty || cell.nLines !== lines.length) {
          cell.retryT -= dt;
          if (cell.retryT > 0) continue;
          cell.retryT = 2;
          if (cell.nLines === lines.length) continue;
          this.unload(k, cell);
        } else continue;
      }
      this.loadCell(w.cx, w.cz, lines.length);
      loaded++;
    }
    // ---- put up buildings (a few per frame) ----
    let n = 0;
    while (this.pending.length && n < B.addPerFrame) {
      const job = this.pending[0];
      const it = job.items.shift();
      if (!it) { this.pending.shift(); continue; }
      if (this.cells.get(cellKey(job.cell.cx, job.cell.cz)) !== job.cell) { this.pending.shift(); continue; }
      if (this.inst.count >= B.max) { this.pending.length = 0; break; }
      const r = this.put(job.cell, it);
      if (r === 'wait') { job.items.unshift(it); break; } // the model is being built (one new model per frame): same item next frame
      n++;
    }
  }

  private loadCell(cx: number, cz: number, nLines: number): void {
    const k = cellKey(cx, cz);
    const cell: Cell = { cx, cz, items: [], nLines, recs: [], empty: nLines === 0, retryT: 2 };
    this.cells.set(k, cell);
    const items: Item[] = [];
    for (const s of this.sites.get(k) ?? []) {
      const key = `${s.level}:${s.id}`;
      let plan = this.civicPlans.get(key);
      if (!plan) { plan = planCivic(s.level, s.x, s.z, hash3(s.id, s.level.length, 7), this.ctx); if (plan.length) this.civicPlans.set(key, plan); }
      items.push(...plan);
    }
    for (const L of this.d.graph.cellLines(cx, cz)) {
      let plan = this.linePlans.get(L.id);
      if (!plan) { plan = planLine(L, this.ctx); this.linePlans.set(L.id, plan); }
      const a = plan.get(k);
      if (a) items.push(...a);
    }
    if (items.length) this.pending.push({ cell, items });
  }

  /** Puts one building up unless something already stands there. 'wait' = model not built yet, try this item again next frame. */
  private put(cell: Cell, it: Item): 'ok' | 'skip' | 'wait' {
    const av = this.d.avoid;
    if (av && it.x > av.x0 && it.x < av.x1 && it.z > av.z0 && it.z < av.z1) return 'skip';
    if (getSites()?.blocked(it.x, it.z)) return 'skip'; // A1: the airport has its own buildings
    const rec: Rec = { x: it.x, z: it.z, hw: it.w / 2, hd: it.d / 2, c: Math.cos(it.yaw), s: Math.sin(it.yaw), r: Math.hypot(it.w, it.d) / 2 };
    const ck = cellKey(Math.floor(it.x / OCC), Math.floor(it.z / OCC));
    const reach = Math.ceil(70 / OCC);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      for (const o of this.occ.get(cellKey(Math.floor(it.x / OCC) + i, Math.floor(it.z / OCC) + j)) ?? []) if (overlap(rec, o, 0.6)) return 'skip';
    }
    const pl = this.inst.add(it.id, it.x, it.y, it.z, it.yaw, it.scale, it.w, it.d, it.fh);
    if (!pl) return this.inst.isReady(it.id) ? 'skip' : 'wait';
    cell.items.push(pl);
    cell.recs.push(rec);
    const a = this.occ.get(ck);
    if (a) a.push(rec); else this.occ.set(ck, [rec]);
    return 'ok';
  }

  private unload(k: number, cell: Cell): void {
    for (const pl of cell.items) this.inst.remove(pl);
    for (const r of cell.recs) {
      const ck = cellKey(Math.floor(r.x / OCC), Math.floor(r.z / OCC));
      const a = this.occ.get(ck);
      if (a) { const i = a.indexOf(r); if (i >= 0) a.splice(i, 1); if (!a.length) this.occ.delete(ck); }
    }
    this.cells.delete(k);
    this.pending = this.pending.filter((j) => j.cell !== cell);
  }

  dispose(): void {
    this.inst.dispose();
    this.cells.clear();
    this.occ.clear();
    this.pending.length = 0;
  }
}
