import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Config } from '../core/Config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { FloatingOrigin } from './FloatingOrigin';

/**
 * SITES (step A1: Hazrat Shahjalal International Airport). A site is a hand-designed place read from a georeferenced satellite picture
 * (tools/preprocess/make_airport_from_image.py -> public/data/sites/<id>.json). The picture is not in the game, only this data:
 *   pad        polygon (game m) where the terrain is levelled to one height, faded back to the natural ground over `blend` m
 *   paved      grid turned to the runway axis: 0 none, 1 asphalt, 2 concrete (taxiways, aprons, roads inside the airport)
 *   runway     centre line ends (thresholds), width, shoulders, overrun -> asphalt + white markings (threshold bars, numbers, centre line,
 *              touchdown zone, aiming point, edge lines)
 *   buildings  footprint polygons + height + roof colour (terminals, concourse, hangars, cargo), control tower, fuel tanks
 * Inside a pad no trees, no generated buildings; no grass on paved cells. Buildings, tower and tanks get fixed Rapier bodies.
 * Everything is an ESTIMATE (e:1). The meshes of a site are made when the player comes within `Config.sites.showDist` m and kept.
 */
export interface SiteBuilding { kind: string; h: number; roof: [number, number, number]; p: [number, number][] }
export interface SiteFile {
  v: number; id: string; name: string; e?: number;
  pad: { y: number; blend: number; poly: [number, number][] };
  paved: { cell: number; ax: number; az: number; ux: number; uz: number; u0: number; v0: number; cols: number; rows: number; c: string[] };
  runway?: { a: [number, number]; b: [number, number]; width: number; shoulder: number; overrun: number; names: string[] };
  buildings: SiteBuilding[];
  tower?: { x: number; z: number; h: number };
  tanks?: { x: number; z: number; r: number; h: number }[];
}

const PAD_CELL = 10;

class Site {
  readonly f: SiteFile;
  readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number;
  readonly cx: number; readonly cz: number;
  /** Pad weight grid (0..1) over the bounding box + blend, PAD_CELL m. */
  private w: Float32Array; private wCols: number; private wRows: number; private wx0: number; private wz0: number;
  private paved: Uint8Array;
  group: THREE.Group | null = null;
  bodies: RAPIER.RigidBody[] = [];

  constructor(f: SiteFile) {
    this.f = f;
    const P = f.pad.poly, B = f.pad.blend;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.minX = x0; this.maxX = x1; this.minZ = z0; this.maxZ = z1; this.cx = (x0 + x1) / 2; this.cz = (z0 + z1) / 2;
    this.wx0 = x0 - B - PAD_CELL; this.wz0 = z0 - B - PAD_CELL;
    this.wCols = Math.ceil((x1 - x0 + 2 * B) / PAD_CELL) + 3; this.wRows = Math.ceil((z1 - z0 + 2 * B) / PAD_CELL) + 3;
    this.w = new Float32Array(this.wCols * this.wRows);
    for (let r = 0; r < this.wRows; r++) for (let c = 0; c < this.wCols; c++) {
      const x = this.wx0 + c * PAD_CELL, z = this.wz0 + r * PAD_CELL;
      if (inPoly(P, x, z)) { this.w[r * this.wCols + c] = 1; continue; }
      const d = distPoly(P, x, z);
      const t = d >= B ? 0 : 1 - d / B;
      this.w[r * this.wCols + c] = t * t * (3 - 2 * t);
    }
    const pv = f.paved;
    this.paved = new Uint8Array(pv.cols * pv.rows);
    for (let r = 0; r < pv.rows; r++) { const row = pv.c[r]; for (let c = 0; c < pv.cols; c++) this.paved[r * pv.cols + c] = row.charCodeAt(c) - 48; }
  }

  /** 0..1 how much the terrain at (x, z) is levelled to the pad height. */
  padWeight(x: number, z: number): number {
    const B = this.f.pad.blend;
    if (x < this.minX - B || x > this.maxX + B || z < this.minZ - B || z > this.maxZ + B) return 0;
    const u = (x - this.wx0) / PAD_CELL, v = (z - this.wz0) / PAD_CELL, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i + 1 >= this.wCols || j + 1 >= this.wRows) return 0;
    const fu = u - i, fv = v - j, W = this.w, n = this.wCols, k = j * n + i;
    return (W[k] * (1 - fu) + W[k + 1] * fu) * (1 - fv) + (W[k + n] * (1 - fu) + W[k + n + 1] * fu) * fv;
  }

  inside(x: number, z: number): boolean {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return false;
    return inPoly(this.f.pad.poly, x, z);
  }

  /** 0 none, 1 asphalt, 2 concrete. */
  pavedAt(x: number, z: number): number {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return 0;
    const p = this.f.paved, dx = x - p.ax, dz = z - p.az;
    const c = Math.floor((dx * p.ux + dz * p.uz - p.u0) / p.cell), r = Math.floor((dx * -p.uz + dz * p.ux - p.v0) / p.cell);
    if (c < 0 || r < 0 || c >= p.cols || r >= p.rows) return 0;
    return this.paved[r * p.cols + c];
  }
}

export class SiteLayer {
  readonly sites: Site[];
  constructor(files: SiteFile[]) { this.sites = files.map((f) => new Site(f)); }

  /** Terrain hook: the pad height and its weight at (x, z); weight 0 = natural ground. */
  pad(x: number, z: number, out: { y: number; w: number }): void {
    out.w = 0;
    for (const s of this.sites) { const w = s.padWeight(x, z); if (w > out.w) { out.w = w; out.y = s.f.pad.y; } }
  }
  /** Inside a site: no trees, no generated buildings. */
  blocked(x: number, z: number): boolean { for (const s of this.sites) if (s.inside(x, z)) return true; return false; }
  /** On a paved cell of a site (no grass). */
  paved(x: number, z: number): boolean { for (const s of this.sites) if (s.pavedAt(x, z) > 0) return true; return false; }
  /** Site whose pad holds (x, z), for the HUD / tests. */
  siteAt(x: number, z: number): SiteFile | null { for (const s of this.sites) if (s.inside(x, z)) return s.f; return null; }

  /** Makes the meshes + colliders of every site within `showDist` m of the player (once). */
  update(root: THREE.Object3D, px: number, pz: number, physics: PhysicsWorld | null, origin: FloatingOrigin | null): void {
    const D = Config.sites.showDist;
    for (const s of this.sites) {
      if (s.group) continue;
      const dx = Math.max(0, Math.abs(px - s.cx) - (s.maxX - s.minX) / 2), dz = Math.max(0, Math.abs(pz - s.cz) - (s.maxZ - s.minZ) / 2);
      if (Math.hypot(dx, dz) > D) continue;
      s.group = buildSiteMesh(s.f);
      root.add(s.group);
      if (physics && origin) s.bodies = buildSiteBodies(s.f, physics, origin);
    }
  }
}

// ------------------------------------------------------------------------------------------------ geometry helpers
export function inPoly(P: [number, number][], x: number, z: number): boolean {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > z) !== (zj > z) && x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) ins = !ins;
  }
  return ins;
}
function distPoly(P: [number, number][], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [ax, az] = P[j], [bx, bz] = P[i], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    d = Math.min(d, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return d;
}

type RGB = [number, number, number];
class MeshBuf {
  pos: number[] = []; col: number[] = []; idx: number[] = [];
  constructor(private ox: number, private oz: number) {}
  /** Flat quad (4 corners in order) at height y, facing up. */
  flat(p: [number, number][], y: number, k: RGB): void {
    const i = this.pos.length / 3;
    for (const [x, z] of p) { this.pos.push(x - this.ox, y, z - this.oz); this.col.push(k[0], k[1], k[2]); }
    // make it face up whatever the order
    const [a, b, c] = p, cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cr < 0) this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); else this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  /** Rectangle on the ground along the unit axis (ux, uz): along s0..s1 from (ax, az), across o0..o1 (right of the axis). */
  rect(ax: number, az: number, ux: number, uz: number, s0: number, s1: number, o0: number, o1: number, y: number, k: RGB): void {
    const vx = -uz, vz = ux, P = (s: number, o: number): [number, number] => [ax + ux * s + vx * o, az + uz * s + vz * o];
    this.flat([P(s0, o0), P(s1, o0), P(s1, o1), P(s0, o1)], y, k);
  }
  /** Vertical prism: footprint polygon, bottom y0, top y1, walls + flat roof. */
  prism(p: [number, number][], y0: number, y1: number, wall: RGB, roof: RGB): void {
    const n = p.length;
    for (let i = 0; i < n; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % n], s = this.pos.length / 3;
      this.pos.push(ax - this.ox, y0, az - this.oz, bx - this.ox, y0, bz - this.oz, bx - this.ox, y1, bz - this.oz, ax - this.ox, y1, az - this.oz);
      for (let k = 0; k < 4; k++) this.col.push(wall[0], wall[1], wall[2]);
      this.idx.push(s, s + 1, s + 2, s, s + 2, s + 3, s, s + 2, s + 1, s, s + 3, s + 2); // both sides (the footprint order is not known)
    }
    const tri = THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), []);
    const s = this.pos.length / 3;
    for (const [x, z] of p) { this.pos.push(x - this.ox, y1, z - this.oz); this.col.push(roof[0], roof[1], roof[2]); }
    for (const t of tri) this.idx.push(s + t[0], s + t[1], s + t[2], s + t[0], s + t[2], s + t[1]);
  }
  /** Upright cylinder (segments around), with a flat top. */
  cyl(x: number, z: number, r: number, y0: number, y1: number, k: RGB, top: RGB = k, seg = 16): void {
    const ring: [number, number][] = [];
    for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; ring.push([x + Math.cos(a) * r, z + Math.sin(a) * r]); }
    this.prism(ring, y0, y1, k, top);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** 7-segment digit strokes (a..g) as [along0, along1, across0, across1] in a 1 x 2 box (across 0..1 = width, along 0..2 = height, top = 0). */
const SEG: Record<string, number[][]> = {
  a: [[0, 0.2, 0, 1]], b: [[0, 1, 0.8, 1]], c: [[1, 2, 0.8, 1]], d: [[1.8, 2, 0, 1]], e: [[1, 2, 0, 0.2]], f: [[0, 1, 0, 0.2]], g: [[0.9, 1.1, 0, 1]],
};
const DIGIT: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

export function buildSiteMesh(f: SiteFile): THREE.Group {
  const S = Config.sites, g = new THREE.Group(); g.name = `Site:${f.id}`;
  const P = f.pad.poly; let cx = 0, cz = 0; for (const [x, z] of P) { cx += x; cz += z; } cx /= P.length; cz /= P.length;
  const Y = f.pad.y;
  g.position.set(cx, Y, cz);
  // 1. paved surface: runs of equal cells per row of the turned grid
  const ground = new MeshBuf(cx, cz), pv = f.paved;
  for (let r = 0; r < pv.rows; r++) {
    const row = pv.c[r];
    let c = 0;
    while (c < pv.cols) {
      const k = row.charCodeAt(c) - 48;
      if (k === 0) { c++; continue; }
      let e = c + 1;
      while (e < pv.cols && row.charCodeAt(e) - 48 === k) e++;
      ground.rect(pv.ax, pv.az, pv.ux, pv.uz, pv.u0 + c * pv.cell, pv.u0 + e * pv.cell, pv.v0 + r * pv.cell, pv.v0 + (r + 1) * pv.cell, S.pavedLift, k === 1 ? S.asphalt : S.concrete);
      c = e;
    }
  }
  // 2. runway: asphalt + shoulders + overrun, white markings
  const mk = new MeshBuf(cx, cz);
  const R = f.runway;
  if (R) {
    const L = Math.hypot(R.b[0] - R.a[0], R.b[1] - R.a[1]), ux = (R.b[0] - R.a[0]) / L, uz = (R.b[1] - R.a[1]) / L, hw = R.width / 2, ax = R.a[0], az = R.a[1];
    const y0 = S.pavedLift + 0.03, y1 = S.pavedLift + 0.06;
    ground.rect(ax, az, ux, uz, -R.overrun, L + R.overrun, -hw - R.shoulder, -hw, y0, S.shoulder);
    ground.rect(ax, az, ux, uz, -R.overrun, L + R.overrun, hw, hw + R.shoulder, y0, S.shoulder);
    ground.rect(ax, az, ux, uz, 0, L, -hw, hw, y0, S.runway);
    ground.rect(ax, az, ux, uz, -R.overrun, 0, -hw, hw, y0, S.overrun);
    ground.rect(ax, az, ux, uz, L, L + R.overrun, -hw, hw, y0, S.overrun);
    const W = S.white;
    mk.rect(ax, az, ux, uz, 0, L, -hw, -hw + 0.9, y1, W); mk.rect(ax, az, ux, uz, 0, L, hw - 0.9, hw, y1, W); // edge lines
    for (const end of [0, 1]) { // markings measured from each threshold inwards
      const sgn = end === 0 ? 1 : -1, base = end === 0 ? 0 : L, at = (s: number): number => base + sgn * s;
      const lane = (s0: number, s1: number, o0: number, o1: number): void => { const a = at(s0), b = at(s1); mk.rect(ax, az, ux, uz, Math.min(a, b), Math.max(a, b), sgn * o0 < sgn * o1 ? sgn * o0 : sgn * o1, sgn * o0 < sgn * o1 ? sgn * o1 : sgn * o0, y1, W); };
      for (let k = 0; k < 6; k++) { const o = 3 + k * 3.4; lane(6, 36, o, o + 1.8); lane(6, 36, -o - 1.8, -o); } // threshold bars (piano keys), 6 each side
      const name = R.names[end] ?? '';
      const ch = 9, cw = 4.5, gap = 1.5, total = name.length * cw + (name.length - 1) * gap; // runway number: read from the approach, left digit on the left
      for (let d = 0; d < name.length; d++) {
        const strokes = DIGIT[name[d]] ?? '';
        const left = -total / 2 + d * (cw + gap); // across from the left (approach view: left = -v for end 0)
        for (const sg of strokes) for (const [a0, a1, c0, c1] of SEG[sg]) {
          const s0 = 48 + (2 - a1) / 2 * ch, s1 = 48 + (2 - a0) / 2 * ch; // top of the digit is farther from the threshold
          const o0 = left + c0 * cw, o1 = left + c1 * cw;
          lane(Math.min(s0, s1), Math.max(s0, s1), o0, o1);
        }
      }
      for (let s = 80; s < L / 2 - 30; s += 50) lane(s, s + 30, -0.45, 0.45); // centre line dashes 30 m / 20 m gap
      lane(400, 460, 6, 16); lane(400, 460, -16, -6); // aiming point
      const tdz: [number, number][] = [[150, 3], [300, 3], [450, 2], [600, 2], [750, 1], [900, 1]]; // touchdown zone bars
      for (const [s, n] of tdz) for (let k = 0; k < n; k++) { const o = 4 + k * 3; lane(s, s + 22.5, o, o + 1.8); lane(s, s + 22.5, -o - 1.8, -o); }
    }
  }
  // 3. buildings, tower, tanks
  const bl = new MeshBuf(cx, cz);
  for (const b of f.buildings) {
    const wall = S.walls[b.kind] ?? S.walls.default;
    bl.prism(b.p, -1, b.h, wall, b.roof);
  }
  if (f.tower) {
    const T = f.tower, cab = S.tower;
    bl.cyl(T.x, T.z, cab.shaft, -1, T.h - cab.cabH, S.walls.tower ?? S.walls.default);
    bl.cyl(T.x, T.z, cab.cabR, T.h - cab.cabH, T.h - 0.6, S.glass, S.glass);
    bl.cyl(T.x, T.z, cab.cabR + 0.6, T.h - 0.6, T.h, S.walls.default, S.walls.default);
    bl.cyl(T.x, T.z, 0.25, T.h, T.h + 8, S.steel, S.steel, 6);
  }
  for (const t of f.tanks ?? []) bl.cyl(t.x, t.z, t.r, -0.5, t.h, S.tank, S.tank, 20);
  const matFlat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const matMark = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const matBld = new THREE.MeshLambertMaterial({ vertexColors: true });
  const m1 = new THREE.Mesh(ground.geometry(), matFlat); m1.name = 'paved'; m1.receiveShadow = true;
  const m2 = new THREE.Mesh(mk.geometry(), matMark); m2.name = 'markings'; m2.receiveShadow = true;
  const m3 = new THREE.Mesh(bl.geometry(), matBld); m3.name = 'buildings'; m3.castShadow = true; m3.receiveShadow = true;
  // the geometry was made relative to the polygon middle at y = 0, the group sits at the pad height
  g.add(m1, m2, m3);
  return g;
}

/** Fixed Rapier bodies: one convex hull per building, tower, tanks (floating-origin local x / z; PhysicsWorld shifts them on origin:shift). */
export function buildSiteBodies(f: SiteFile, physics: PhysicsWorld, origin: FloatingOrigin): RAPIER.RigidBody[] {
  const R = physics.RAPIER, out: RAPIER.RigidBody[] = [], Y = f.pad.y;
  const hull = (pts: [number, number][], y0: number, y1: number): void => {
    let cx = 0, cz = 0; for (const [x, z] of pts) { cx += x; cz += z; } cx /= pts.length; cz /= pts.length;
    const v: number[] = [];
    for (const [x, z] of pts) v.push(x - cx, y0, z - cz, x - cx, y1, z - cz);
    const desc = R.ColliderDesc.convexHull(new Float32Array(v));
    if (!desc) return;
    const body = physics.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(cx - origin.origin.x, Y, cz - origin.origin.z));
    physics.world.createCollider(desc.setFriction(1), body);
    out.push(body);
  };
  for (const b of f.buildings) hull(b.p, -1, b.h);
  const ring = (x: number, z: number, r: number): [number, number][] => { const a: [number, number][] = []; for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; a.push([x + Math.cos(t) * r, z + Math.sin(t) * r]); } return a; };
  if (f.tower) hull(ring(f.tower.x, f.tower.z, Config.sites.tower.cabR), -1, f.tower.h);
  for (const t of f.tanks ?? []) hull(ring(t.x, t.z, t.r), -0.5, t.h);
  return out;
}

let current: SiteLayer | null = null;
export function setSites(s: SiteLayer | null): void { current = s; }
export function getSites(): SiteLayer | null { return current; }

/** Browser: sites/index.json + every site it lists. Null when there are none. */
export async function loadSites(): Promise<SiteLayer | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const ir = await fetch(`${base}data/sites/index.json`);
    if (!ir.ok) return null;
    const idx = (await ir.json()) as { sites: string[] };
    const files: SiteFile[] = [];
    for (const id of idx.sites) {
      const r = await fetch(`${base}data/sites/${id}.json`);
      if (r.ok) files.push((await r.json()) as SiteFile);
    }
    return files.length ? new SiteLayer(files) : null;
  } catch { return null; }
}
