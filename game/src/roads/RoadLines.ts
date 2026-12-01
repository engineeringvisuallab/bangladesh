import * as THREE from 'three';

/**
 * REAL ROAD CENTRE LINES (Step 2d). From public/data/bd_roads.json (made by tools/preprocess/make_bd_roads.py from the BGD_roads shapefile):
 * only the centre line of every road, drawn as a thin coloured ribbon draped on the terrain. NO road surface, no levelling of the ground,
 * no collision (that is a later step). The shapefile has no road name / number, only a class, so that is all the readout can show.
 * File: { classes: string[], lines: [{ c: class, m: median 0 / 1 / 2, p: [x0, z0, dx1, dz1, ...] }] } in game metres.
 */
export interface RoadLineFile { classes: string[]; lines: { c: number; m: number; p: number[] }[] }

interface Seg { ax: number; az: number; bx: number; bz: number; len: number; c: number; minX: number; maxX: number; minZ: number; maxZ: number }

/** Class colours: primary red, secondary yellow, other road white, trail grey. */
export const COLOURS: [number, number, number][] = [[1, 0.23, 0.19], [1, 0.84, 0.04], [0.95, 0.95, 0.95], [0.6, 0.63, 0.66]];

export interface RoadLineOptions { width: number; lift: number; step: number; trails: boolean }

export class RoadLines {
  readonly classes: string[];
  private segs: Seg[] = [];

  constructor(f: RoadLineFile, private opt: RoadLineOptions) {
    this.classes = f.classes;
    for (const l of f.lines) {
      if (l.c === 3 && !opt.trails) continue;
      let x = l.p[0], z = l.p[1];
      for (let i = 2; i + 1 < l.p.length; i += 2) {
        const nx = x + l.p[i], nz = z + l.p[i + 1];
        const len = Math.hypot(nx - x, nz - z);
        if (len > 0.01) this.segs.push({ ax: x, az: z, bx: nx, bz: nz, len, c: l.c, minX: Math.min(x, nx), maxX: Math.max(x, nx), minZ: Math.min(z, nz), maxZ: Math.max(z, nz) });
        x = nx; z = nz;
      }
    }
  }

  get count(): number { return this.segs.length; }

  /** Nearest centre line within `maxDist` m of (x, z): its class name and distance, or null. */
  nearest(x: number, z: number, maxDist = 25): { cls: number; name: string; dist: number } | null {
    let best = maxDist, cls = -1;
    for (const s of this.segs) {
      if (x < s.minX - maxDist || x > s.maxX + maxDist || z < s.minZ - maxDist || z > s.maxZ + maxDist) continue;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / (s.len * s.len)));
      const d = Math.hypot(x - (s.ax + (s.bx - s.ax) * t), z - (s.az + (s.bz - s.az) * t));
      if (d < best - 1 || (d <= best + 1 && (cls < 0 || s.c < cls))) { best = Math.min(best, d); cls = s.c; } // at a junction the higher class wins (within 1 m)
    }
    return cls < 0 ? null : { cls, name: this.classes[cls] ?? 'Road', dist: best };
  }

  /** Points for the name labels: one at the start of every line and then one every `spacing` m along it (at most `max` points; the longest lines first are NOT favoured: all lines get their start point). */
  labelPoints(spacing: number, max: number): { x: number; z: number; cls: number; name: string }[] {
    const out: { x: number; z: number; cls: number; name: string }[] = [];
    let acc = Infinity, last = -1, lx = 0, lz = 0;
    for (const s of this.segs) {
      if (Math.abs(s.ax - lx) > 0.5 || Math.abs(s.az - lz) > 0.5 || s.c !== last) acc = Infinity; // a new line starts here
      let t = 0;
      if (acc === Infinity) { out.push({ x: s.ax, z: s.az, cls: s.c, name: this.classes[s.c] ?? 'Road' }); acc = 0; }
      acc += s.len;
      while (acc >= spacing) { // a label inside this segment
        t = Math.max(0, Math.min(s.len, s.len - (acc - spacing)));
        out.push({ x: s.ax + (s.bx - s.ax) * (t / s.len), z: s.az + (s.bz - s.az) * (t / s.len), cls: s.c, name: this.classes[s.c] ?? 'Road' });
        acc -= spacing;
      }
      last = s.c; lx = s.bx; lz = s.bz;
    }
    if (out.length <= max) return out;
    const k = out.length / max; // too many: keep an even share
    return Array.from({ length: max }, (_, i) => out[Math.floor(i * k)]);
  }

  /** Ribbon geometry of one chunk (a piece belongs to the chunk that holds its start), or null when no line starts in it. `ox`, `oz` = chunk origin. */
  buildChunk(ox: number, oz: number, S: number, heightAt: (x: number, z: number) => number, extraLift = 0): THREE.BufferGeometry | null {
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const hw = this.opt.width / 2, lift = this.opt.lift + extraLift, step = this.opt.step;
    for (const s of this.segs) {
      if (s.maxX < ox - hw || s.minX > ox + S + hw || s.maxZ < oz - hw || s.minZ > oz + S + hw) continue;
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
}

let current: RoadLines | null = null;
export function setBdRoadLines(r: RoadLines | null): void { current = r; }
export function getBdRoadLines(): RoadLines | null { return current; }
