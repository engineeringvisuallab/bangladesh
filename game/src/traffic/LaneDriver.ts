import type { DriveInput } from '../vehicles/Vehicle';
import type { AIDriver } from './AIDriver';
import type { GLine, RoadGraph, RoadSpot, VertexRef } from './RoadGraph';

/** Something the driver must not run into (another vehicle). World metres / m/s. */
export interface Other {
  self: unknown;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Half width / half length (m). */
  hx: number;
  hz: number;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/**
 * LEAN LANE DRIVER (Step 2a). Follows one road line vertex by vertex, drives on the LEFT of the road (Bangladesh),
 * picks another road at a shared node now and then, slows for bends and for whatever is in front.
 * No signals, no overtaking, no U-turns yet (later steps). The Vehicle reads `input` every physics step.
 */
export class LaneDriver implements AIDriver {
  readonly input: DriveInput = { throttle: false, brake: false, steer: 0, handbrake: false, throttleAmt: 0, brakeAmt: 0 };
  line: GLine;
  /** Index of the NEXT vertex to reach, and the walking direction along the line (+1 / -1). */
  private j: number;
  private dir: 1 | -1;
  /** True when the road ends and nothing joins it: the manager removes the car. */
  deadEnd = false;
  /** Seconds the car has wanted to go but did not move. */
  stuck = 0;
  private cruiseK: number;
  private tmp: VertexRef[] = [];
  /** Where the driver aims (world), for debugging. */
  aimX = 0;
  aimZ = 0;

  constructor(private graph: RoadGraph, spot: RoadSpot, dir: 1 | -1, cruiseK: number) {
    this.line = spot.line;
    this.dir = dir;
    this.j = dir > 0 ? spot.i + 1 : spot.i;
    this.cruiseK = cruiseK;
  }

  /** Unit direction of travel of the current piece (prev vertex -> next vertex). */
  heading(out: { x: number; z: number }): void {
    const L = this.line, pj = this.j - this.dir;
    const dx = L.xs[this.j] - L.xs[pj], dz = L.zs[this.j] - L.zs[pj];
    const l = Math.hypot(dx, dz) || 1;
    out.x = dx / l;
    out.z = dz / l;
  }

  /** Reached the vertex `j`: carry on straight, or turn onto a road that joins here. */
  private pass(): void {
    const L = this.line;
    const vx = L.xs[this.j], vz = L.zs[this.j];
    const pj = this.j - this.dir;
    const hx = vx - L.xs[pj], hz = vz - L.zs[pj];
    const hl = Math.hypot(hx, hz) || 1;
    const nj = this.j + this.dir;
    const atEnd = nj < 0 || nj >= L.xs.length;
    const joins = this.graph.joins(vx, vz, L, 3.5, this.tmp);
    if (joins.length && (atEnd || Math.random() < 0.4)) {
      const v = joins[Math.floor(Math.random() * joins.length)];
      const opts: { d: 1 | -1; dot: number }[] = [];
      for (const d of [1, -1] as const) {
        const k = v.i + d;
        if (k < 0 || k >= v.line.xs.length) continue;
        const ox = v.line.xs[k] - v.line.xs[v.i], oz = v.line.zs[k] - v.line.zs[v.i];
        const ol = Math.hypot(ox, oz) || 1;
        const dot = (ox * hx + oz * hz) / (ol * hl);
        if (dot > -0.35) opts.push({ d, dot }); // never turn straight back
      }
      if (opts.length) {
        const o = opts[Math.floor(Math.random() * opts.length)];
        this.line = v.line;
        this.dir = o.d;
        this.j = v.i + o.d;
        return;
      }
    }
    if (atEnd) { this.deadEnd = true; return; }
    this.j = nj;
  }

  /**
   * One physics step. (x, z) = position, (fx, fz) = unit nose direction, `speed` = signed speed along the nose,
   * `hz` = half length of this car, `cruise` its cruise factor already applied.
   */
  update(dt: number, x: number, z: number, fx: number, fz: number, speed: number, hz: number, others: readonly Other[], self: unknown): void {
    // 1. vertices passed
    for (let n = 0; n < 4 && !this.deadEnd; n++) {
      const L = this.line, pj = this.j - this.dir;
      const sx = L.xs[this.j] - L.xs[pj], sz = L.zs[this.j] - L.zs[pj];
      const sl = Math.hypot(sx, sz) || 1;
      if ((x - L.xs[this.j]) * sx / sl + (z - L.zs[this.j]) * sz / sl > -2.5) this.pass();
      else break;
    }
    if (this.deadEnd) { this.brakeOnly(speed); return; }

    // 2. aim point: a little ahead on the line, shifted to the left lane
    const L = this.line, pj = this.j - this.dir;
    let sx = L.xs[this.j] - L.xs[pj], sz = L.zs[this.j] - L.zs[pj];
    let sl = Math.hypot(sx, sz) || 1;
    sx /= sl; sz /= sl;
    const vx = L.xs[this.j], vz = L.zs[this.j];
    const rem = (vx - x) * sx + (vz - z) * sz; // distance still to go to the vertex along this piece
    const look = clamp(6 + Math.max(0, speed) * 0.8, 8, 28);
    let ex = sx, ez = sz;
    let tx: number, tz: number;
    if (rem >= look) {
      tx = vx - sx * rem + sx * look;
      tz = vz - sz * rem + sz * look;
    } else {
      tx = vx; tz = vz;
      let left = look - rem, k = this.j;
      while (left > 0 && k + this.dir >= 0 && k + this.dir < L.xs.length) {
        const nx = L.xs[k + this.dir] - L.xs[k], nz = L.zs[k + this.dir] - L.zs[k];
        const nl = Math.hypot(nx, nz);
        if (nl < 0.01) { k += this.dir; continue; }
        ex = nx / nl; ez = nz / nl;
        if (nl >= left) { tx += ex * left; tz += ez * left; left = 0; } else { tx += nx; tz += nz; left -= nl; k += this.dir; }
      }
    }
    const off = L.divided ? 0 : clamp(L.halfWidth * 0.5, 1.2, 3);
    tx += ez * off; // left of the travel direction (left = (dz, -dx))
    tz -= ex * off;
    this.aimX = tx; this.aimZ = tz;

    // 3. steering (+1 = left)
    const ax = tx - x, az = tz - z;
    const ang = Math.atan2(fz * ax - fx * az, fx * ax + fz * az);
    this.input.steer = clamp((ang * 1.7) / (1 + Math.max(0, speed) / 12), -1, 1);

    // 4. wanted speed: road class, bends (now and at the next vertex), the car in front
    let v = L.speed * this.cruiseK;
    const aa = Math.abs(ang);
    if (aa > 0.12) v *= clamp(1 - 1.4 * (aa - 0.12), 0.25, 1);
    if (this.j + this.dir >= 0 && this.j + this.dir < L.xs.length && rem < 14 + Math.max(0, speed) * 2) {
      const nx = L.xs[this.j + this.dir] - vx, nz = L.zs[this.j + this.dir] - vz;
      const nl = Math.hypot(nx, nz);
      if (nl > 0.01) {
        const turn = Math.acos(clamp((nx * sx + nz * sz) / nl, -1, 1));
        if (turn > 0.4) v = Math.min(v, 8 / (0.6 + turn));
      }
    }
    for (const o of others) {
      if (o.self === self) continue;
      const rx = o.x - x, rz = o.z - z;
      const along = rx * fx + rz * fz;
      if (along < -0.5 || along > 45) continue;
      const lat = rx * fz - rz * fx;
      if (Math.abs(lat) > 1.4 + o.hx) continue;
      const gap = along - hz - o.hz;
      const ov = Math.max(0, o.vx * fx + o.vz * fz);
      v = Math.min(v, gap < 2.5 ? 0 : (gap - 3.5) * 0.7 + ov * 0.5);
    }
    v = Math.max(0, v);

    // 5. pedals
    const err = v - speed;
    const inp = this.input;
    if (v < 0.2) {
      inp.throttleAmt = 0;
      inp.brakeAmt = speed > 0.6 ? 1 : 0; // never reverse: below walking pace just hold the car
      inp.handbrake = speed < 1.5;
    } else {
      inp.handbrake = false;
      inp.throttleAmt = err > 0.3 ? clamp(err * 0.4, 0.15, 1) : 0;
      inp.brakeAmt = err < -1 ? clamp(-err * 0.25, 0, 1) : 0;
    }
    inp.throttle = (inp.throttleAmt ?? 0) > 0.02;
    inp.brake = (inp.brakeAmt ?? 0) > 0.02;

    this.stuck = speed < 0.6 && v > 2 ? this.stuck + dt : 0;
  }

  private brakeOnly(speed: number): void {
    const inp = this.input;
    inp.steer = 0;
    inp.throttle = false; inp.throttleAmt = 0;
    inp.brake = speed > 0.6; inp.brakeAmt = speed > 0.6 ? 1 : 0;
    inp.handbrake = speed < 1.5;
  }
}
