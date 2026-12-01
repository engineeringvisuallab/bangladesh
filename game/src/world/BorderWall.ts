import * as THREE from 'three';

/**
 * INTERNATIONAL BORDER WALL (step BORDER-WALL, v0.22).
 * A see-through wall, `height` m above the ground, along the REAL international boundary (International_Boundary shapefile -> public/data/bd_border.json,
 * made by tools/preprocess/make_bd_border.py). Visual only: it has no collider (the game still stops you at the playable edge of the map raster, `insidePlayable`).
 *
 * File: { lines: [[x0, z0, dx1, dz1, ...], ...] } in game metres (x east, z south), delta-coded.
 * The wall is built in square tiles (`tile` m) round the player, a few per update, and unloaded when far away: no big mesh, no jitter far from (0, 0)
 * (every tile mesh sits at its own tile origin; vertices are local). Parent = world.root, absolute world coordinates.
 * Look: soft cyan, a little more solid at the bottom, fading to the top, with a brighter thin line along the top edge. Fog applies.
 */
export interface BorderFile { lines: number[][] }

export interface BorderWallOptions {
  enabled: boolean;
  /** Wall height above the ground (m). */
  height: number;
  /** The wall goes this far below the ground / water surface (m), so no gap shows on slopes. */
  sink: number;
  /** Tile size (m). */
  tile: number;
  /** Tiles within `loadR` m of the player are built, tiles beyond `unloadR` m are removed. */
  loadR: number;
  unloadR: number;
  /** Longest piece of wall between two ground samples (m). */
  step: number;
  /** At most this many tiles are built in one update. */
  perUpdate: number;
  color: [number, number, number];
  /** Opacity at the bottom, at the top, and on the bright top edge line (thickness `edge` m). */
  alphaBottom: number;
  alphaTop: number;
  alphaEdge: number;
  edge: number;
}

interface Tile { mesh: THREE.Mesh | null }

const key = (tx: number, tz: number): number => (tx + 4096) * 8192 + (tz + 4096);

export class BorderWall {
  readonly group = new THREE.Group();
  /** Joined border lines, absolute game metres. */
  private xs: Float64Array[] = [];
  private zs: Float64Array[] = [];
  /** Per tile: segments [line, index of the first point] that touch it. */
  private grid = new Map<number, number[]>();
  private tiles = new Map<number, Tile>();
  private mat: THREE.MeshBasicMaterial;
  private acc = 1;
  private lengthM = 0;

  constructor(private parent: THREE.Object3D, f: BorderFile, private groundAt: (x: number, z: number) => number, private opt: BorderWallOptions) {
    this.group.name = 'BorderWall';
    parent.add(this.group);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const T = opt.tile;
    for (const p of f.lines) {
      const n = Math.floor(p.length / 2);
      if (n < 2) continue;
      const xs = new Float64Array(n), zs = new Float64Array(n);
      xs[0] = p[0]; zs[0] = p[1];
      for (let i = 1; i < n; i++) { xs[i] = xs[i - 1] + p[i * 2]; zs[i] = zs[i - 1] + p[i * 2 + 1]; }
      const li = this.xs.length;
      this.xs.push(xs); this.zs.push(zs);
      for (let i = 0; i + 1 < n; i++) {
        this.lengthM += Math.hypot(xs[i + 1] - xs[i], zs[i + 1] - zs[i]);
        const t0x = Math.floor(Math.min(xs[i], xs[i + 1]) / T), t1x = Math.floor(Math.max(xs[i], xs[i + 1]) / T);
        const t0z = Math.floor(Math.min(zs[i], zs[i + 1]) / T), t1z = Math.floor(Math.max(zs[i], zs[i + 1]) / T);
        for (let tx = t0x; tx <= t1x; tx++) for (let tz = t0z; tz <= t1z; tz++) {
          const k = key(tx, tz);
          let a = this.grid.get(k);
          if (!a) { a = []; this.grid.set(k, a); }
          a.push(li, i);
        }
      }
    }
  }

  /** Total length of the border lines (m). */
  get length(): number { return this.lengthM; }

  setVisible(on: boolean): void { this.group.visible = on; }

  private build(tx: number, tz: number, segs: number[]): THREE.Mesh | null {
    const o = this.opt;
    const ox = tx * o.tile, oz = tz * o.tile;
    // rows of the wall from the bottom: [height above the ground, opacity]
    const rows: [number, number][] = [[-o.sink, o.alphaBottom], [o.height - o.edge, o.alphaTop], [o.height, o.alphaEdge]];
    const R = rows.length;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const [cr, cg, cb] = o.color;
    let v = 0;
    for (let s = 0; s < segs.length; s += 2) {
      const xs = this.xs[segs[s]], zs = this.zs[segs[s]], i = segs[s + 1];
      const ax = xs[i], az = zs[i], bx = xs[i + 1], bz = zs[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(len / o.step));
      let px = ax, pz = az, ph = this.groundAt(ax, az);
      for (let k = 1; k <= n; k++) {
        const qx = ax + (bx - ax) * (k / n), qz = az + (bz - az) * (k / n), qh = this.groundAt(qx, qz);
        // only the pieces whose start is in this tile (a piece that crosses a tile edge belongs to the tile of its start point)
        if (Math.floor(px / o.tile) === tx && Math.floor(pz / o.tile) === tz) {
          for (let r = 0; r < R; r++) {
            pos.push(px - ox, ph + rows[r][0], pz - oz, qx - ox, qh + rows[r][0], qz - oz);
            col.push(cr, cg, cb, rows[r][1], cr, cg, cb, rows[r][1]);
          }
          for (let r = 0; r + 1 < R; r++) {
            const a0 = v + r * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
            idx.push(a0, a1, b1, a0, b1, b0);
          }
          v += R * 2;
        }
        px = qx; pz = qz; ph = qh;
      }
    }
    if (v === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.mat);
    m.name = `BorderWall_${tx}_${tz}`;
    m.position.set(ox, 0, oz);
    m.renderOrder = 5;
    this.group.add(m);
    return m;
  }

  private drop(t: Tile): void {
    if (!t.mesh) return;
    this.group.remove(t.mesh);
    t.mesh.geometry.dispose();
    t.mesh = null;
  }

  /** Call every frame with the player's world position. */
  update(dt: number, px: number, pz: number): void {
    if (!this.group.visible) return;
    this.acc += dt;
    if (this.acc < 0.4) return;
    this.acc = 0;
    const o = this.opt;
    const T = o.tile;
    const r = Math.ceil(o.loadR / T) + 1;
    const cx = Math.floor(px / T), cz = Math.floor(pz / T);
    // nearest tiles first
    const want: { tx: number; tz: number; d: number }[] = [];
    for (let tx = cx - r; tx <= cx + r; tx++) for (let tz = cz - r; tz <= cz + r; tz++) {
      const k = key(tx, tz);
      if (!this.grid.has(k) || this.tiles.has(k)) continue;
      const dx = Math.max(tx * T - px, 0, px - (tx + 1) * T), dz = Math.max(tz * T - pz, 0, pz - (tz + 1) * T);
      const d = Math.hypot(dx, dz);
      if (d <= o.loadR) want.push({ tx, tz, d });
    }
    want.sort((a, b) => a.d - b.d);
    for (let i = 0; i < want.length && i < o.perUpdate; i++) {
      const w = want[i];
      const k = key(w.tx, w.tz);
      this.tiles.set(k, { mesh: this.build(w.tx, w.tz, this.grid.get(k)!) });
    }
    for (const [k, t] of this.tiles) {
      const tz = (k % 8192) - 4096, tx = Math.floor(k / 8192) - 4096;
      const dx = Math.max(tx * T - px, 0, px - (tx + 1) * T), dz = Math.max(tz * T - pz, 0, pz - (tz + 1) * T);
      if (Math.hypot(dx, dz) > o.unloadR) { this.drop(t); this.tiles.delete(k); }
    }
  }

  /** Number of tiles with a mesh right now (debug). */
  get loadedTiles(): number { let n = 0; for (const t of this.tiles.values()) if (t.mesh) n++; return n; }

  dispose(): void {
    for (const t of this.tiles.values()) this.drop(t);
    this.tiles.clear();
    this.parent.remove(this.group);
    this.mat.dispose();
  }
}

let current: BorderFile | null = null;
export function setBdBorder(f: BorderFile | null): void { current = f; }
export function getBdBorder(): BorderFile | null { return current; }
