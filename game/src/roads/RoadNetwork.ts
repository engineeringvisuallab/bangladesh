import * as THREE from 'three';
import { Config } from '../core/Config';

/**
 * FLAT ROADS (Step 2). A road is a polyline of straight pieces with a half width and a shoulder. The ground under it is flattened
 * (`weightAt` -> BdTerrain blends the height to the plain height + `lift`), the chunk builder draws a ribbon + centre dashes on top.
 * All roads come from `Config.roads.list`; real road data replaces that list later. Roads must not cross water (the terrain does not bridge).
 */
export interface RoadDef {
  id: string;
  /** Centre line points, game metres [x, z]. */
  pts: [number, number][];
  halfWidth: number;
  shoulder: number;
}

interface Seg { ax: number; az: number; bx: number; bz: number; len: number; dx: number; dz: number; hw: number; sh: number; s0: number; minX: number; maxX: number; minZ: number; maxZ: number }

const SEG_STEP = 4;      // ribbon quad length (m)
const DASH_ON = 6, DASH_PERIOD = 12;

export class RoadNetwork {
  private segs: Seg[] = [];

  constructor(defs: RoadDef[] = Config.roads.list) {
    for (const d of defs) {
      let s0 = 0;
      for (let i = 0; i + 1 < d.pts.length; i++) {
        const [ax, az] = d.pts[i], [bx, bz] = d.pts[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const m = d.halfWidth + d.shoulder;
        this.segs.push({
          ax, az, bx, bz, len, dx: (bx - ax) / len, dz: (bz - az) / len, hw: d.halfWidth, sh: d.shoulder, s0,
          minX: Math.min(ax, bx) - m, maxX: Math.max(ax, bx) + m, minZ: Math.min(az, bz) - m, maxZ: Math.max(az, bz) + m,
        });
        s0 += len;
      }
    }
  }

  get count(): number { return this.segs.length; }

  /** 0..1: 1 on the road surface, falling to 0 over the shoulder. */
  weightAt(x: number, z: number): number {
    let best = 0;
    for (const s of this.segs) {
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      const t = Math.max(0, Math.min(s.len, (x - s.ax) * s.dx + (z - s.az) * s.dz));
      const d = Math.hypot(x - (s.ax + s.dx * t), z - (s.az + s.dz * t));
      let w: number;
      if (d <= s.hw) w = 1;
      else if (d >= s.hw + s.sh) w = 0;
      else w = 1 - (d - s.hw) / s.sh;
      if (w > best) best = w;
    }
    return best;
  }

  /** Builds the ribbon (+ dashes) of one chunk, or null if no road starts inside it. `ox`, `oz` = chunk origin, `heightAt` = terrain height. */
  buildChunk(ox: number, oz: number, S: number, heightAt: (x: number, z: number) => number): { road: THREE.BufferGeometry; dash: THREE.BufferGeometry } | null {
    const rp: number[] = [], ri: number[] = [], dp: number[] = [], di: number[] = [];
    for (const s of this.segs) {
      if (s.maxX < ox || s.minX > ox + S || s.maxZ < oz || s.minZ > oz + S) continue;
      const nx = -s.dz, nz = s.dx;
      for (let t = 0; t < s.len; t += SEG_STEP) {
        const t1 = Math.min(s.len, t + SEG_STEP);
        const px = s.ax + s.dx * t, pz = s.az + s.dz * t;
        if (px < ox || px >= ox + S || pz < oz || pz >= oz + S) continue; // a quad belongs to the chunk that holds its start
        const qx = s.ax + s.dx * t1, qz = s.az + s.dz * t1;
        const lx = px - ox, lz = pz - oz, mx = qx - ox, mz = qz - oz;
        const y = (x: number, z: number): number => heightAt(x, z) + 0.04;
        const b = rp.length / 3;
        rp.push(
          lx + nx * s.hw, y(px + nx * s.hw, pz + nz * s.hw), lz + nz * s.hw,
          lx - nx * s.hw, y(px - nx * s.hw, pz - nz * s.hw), lz - nz * s.hw,
          mx + nx * s.hw, y(qx + nx * s.hw, qz + nz * s.hw), mz + nz * s.hw,
          mx - nx * s.hw, y(qx - nx * s.hw, qz - nz * s.hw), mz - nz * s.hw,
        );
        ri.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
        const ph = (s.s0 + t) % DASH_PERIOD;
        if (ph < DASH_ON && t1 - t >= SEG_STEP - 1e-6) { // one dash piece per 4 m quad while "on" (6 m on / 6 m off, so 4 m + 2 m: close enough)
          const dw = 0.15, e = t + Math.min(SEG_STEP, DASH_ON - ph);
          const ex = s.ax + s.dx * e - ox, ez = s.az + s.dz * e - oz;
          const dy0 = heightAt(px, pz) + 0.07, dy1 = heightAt(s.ax + s.dx * e, s.az + s.dz * e) + 0.07;
          const d0 = dp.length / 3;
          dp.push(lx + nx * dw, dy0, lz + nz * dw, lx - nx * dw, dy0, lz - nz * dw, ex + nx * dw, dy1, ez + nz * dw, ex - nx * dw, dy1, ez - nz * dw);
          di.push(d0, d0 + 1, d0 + 2, d0 + 2, d0 + 1, d0 + 3);
        }
      }
    }
    if (rp.length < 12) return null;
    const mk = (p: number[], i: number[]): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      const nn: number[] = [];
      for (let k = 0; k < p.length / 3; k++) nn.push(0, 1, 0);
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
      g.setIndex(i);
      g.computeBoundingSphere();
      return g;
    };
    return { road: mk(rp, ri), dash: mk(dp.length ? dp : [0, 0, 0, 0, 0, 0, 0, 0, 0], di.length ? di : [0, 0, 0]) };
  }
}
