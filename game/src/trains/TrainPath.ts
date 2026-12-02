import type { RailFile } from '../rail/RailLines';

/** One decoded rail line (game metres). */
export interface RailLine { xs: number[]; zs: number[]; g: number }

/** A long continuous track a train can run on: the polyline and its running length. */
export interface TrackPath { xs: number[]; zs: number[]; cum: number[]; len: number; g: number }

export interface VRef { l: number; i: number }

const FINE = 5;
const COARSE = 500;
const key = (a: number, b: number): number => (a + 32768) * 65536 + (b + 32768);

/**
 * RAIL NETWORK for trains (prototype): decodes bd_railways.json lines and chains them into long tracks.
 * Lines that touch (a vertex within 4 m) are joined when the track continues smoothly (a train cannot take a sharp turn).
 * Tunnel lines (OSM layer < 0) are left out: the track ribbon is flat on the ground, a train would ride inside the hill.
 */
export class RailNet {
  readonly lines: RailLine[] = [];
  private fine = new Map<number, VRef[]>();
  private coarse = new Map<number, VRef[]>();

  constructor(f: RailFile) {
    for (const L of f.lines) {
      if ((L.v ?? 0) < 0 || L.p.length < 4) continue;
      const xs = [L.p[0]], zs = [L.p[1]];
      for (let i = 2; i + 1 < L.p.length; i += 2) {
        const x = xs[xs.length - 1] + L.p[i], z = zs[zs.length - 1] + L.p[i + 1];
        if (Math.hypot(x - xs[xs.length - 1], z - zs[zs.length - 1]) > 0.05) { xs.push(x); zs.push(z); }
      }
      if (xs.length < 2) continue;
      const li = this.lines.length;
      this.lines.push({ xs, zs, g: L.g });
      for (let i = 0; i < xs.length; i++) {
        push(this.fine, key(Math.floor(xs[i] / FINE), Math.floor(zs[i] / FINE)), { l: li, i });
        push(this.coarse, key(Math.floor(xs[i] / COARSE), Math.floor(zs[i] / COARSE)), { l: li, i });
      }
    }
  }

  /** A random rail vertex between rMin and rMax metres from (px, pz), or null. */
  randomVertex(px: number, pz: number, rMin: number, rMax: number, tries = 24): VRef | null {
    for (let n = 0; n < tries; n++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const qx = px + Math.cos(a) * r, qz = pz + Math.sin(a) * r;
      const cx = Math.floor(qx / COARSE), cz = Math.floor(qz / COARSE);
      const near: VRef[] = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of this.coarse.get(key(cx + i, cz + j)) ?? []) {
        const L = this.lines[v.l];
        if (Math.hypot(L.xs[v.i] - qx, L.zs[v.i] - qz) < 250) near.push(v);
      }
      if (near.length) return near[Math.floor(Math.random() * near.length)];
    }
    return null;
  }

  /** Track through (l, i): `maxLen` m each way, joined across lines where it continues smoothly. Also returns where (l, i) lies on it. */
  buildPath(l: number, i: number, maxLen: number): { path: TrackPath; at: number } {
    const back = this.walk(l, i, -1, maxLen);
    const fwd = this.walk(l, i, 1, maxLen);
    const xs: number[] = [], zs: number[] = [];
    for (let k = back.length - 1; k >= 1; k--) { xs.push(back[k][0]); zs.push(back[k][1]); }
    const startIdx = xs.length;
    for (const p of fwd) { xs.push(p[0]); zs.push(p[1]); }
    const cum = [0];
    for (let k = 1; k < xs.length; k++) cum.push(cum[k - 1] + Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]));
    return { path: { xs, zs, cum, len: cum[cum.length - 1], g: this.lines[l].g }, at: cum[startIdx] };
  }

  /** Points from vertex i of line l in direction dir (first point = the vertex itself). */
  private walk(l: number, i: number, dir: 1 | -1, maxLen: number): [number, number][] {
    const out: [number, number][] = [[this.lines[l].xs[i], this.lines[l].zs[i]]];
    const used = new Set<number>([l]);
    let total = 0;
    for (let guard = 0; guard < 600 && total < maxLen; guard++) {
      const L = this.lines[l];
      const ni = i + dir;
      if (ni >= 0 && ni < L.xs.length) {
        total += Math.hypot(L.xs[ni] - L.xs[i], L.zs[ni] - L.zs[i]);
        out.push([L.xs[ni], L.zs[ni]]);
        i = ni;
        continue;
      }
      // end of this line: look for another line that carries on smoothly
      const n = out.length;
      const hx = out[n - 1][0] - out[Math.max(0, n - 4)][0], hz = out[n - 1][1] - out[Math.max(0, n - 4)][1];
      const hl = Math.hypot(hx, hz) || 1;
      const ex = L.xs[i], ez = L.zs[i];
      let best: { l: number; i: number; d: 1 | -1; dot: number } | null = null;
      const cx = Math.floor(ex / FINE), cz = Math.floor(ez / FINE);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const v of this.fine.get(key(cx + a, cz + b)) ?? []) {
        if (used.has(v.l)) continue;
        const L2 = this.lines[v.l];
        if (Math.hypot(L2.xs[v.i] - ex, L2.zs[v.i] - ez) > 4) continue;
        for (const d of [1, -1] as const) {
          const k = v.i + d;
          if (k < 0 || k >= L2.xs.length) continue;
          const ox = L2.xs[k] - L2.xs[v.i], oz = L2.zs[k] - L2.zs[v.i];
          const dot = (ox * hx + oz * hz) / ((Math.hypot(ox, oz) || 1) * hl);
          if (dot > 0.6 && (!best || dot > best.dot)) best = { l: v.l, i: v.i, d, dot };
        }
      }
      if (!best) break;
      used.add(best.l);
      l = best.l; i = best.i; dir = best.d;
    }
    return out;
  }
}

/** Point of a track at distance d (clamped to the ends). */
export function pointAt(p: TrackPath, d: number, out: { x: number; z: number }): void {
  if (d <= 0) { out.x = p.xs[0]; out.z = p.zs[0]; return; }
  if (d >= p.len) { out.x = p.xs[p.xs.length - 1]; out.z = p.zs[p.zs.length - 1]; return; }
  let lo = 0, hi = p.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= d) lo = m; else hi = m; }
  const seg = p.cum[hi] - p.cum[lo] || 1, t = (d - p.cum[lo]) / seg;
  out.x = p.xs[lo] + (p.xs[hi] - p.xs[lo]) * t;
  out.z = p.zs[lo] + (p.zs[hi] - p.zs[lo]) * t;
}

function push<T>(m: Map<number, T[]>, k: number, v: T): void {
  const a = m.get(k);
  if (a) a.push(v); else m.set(k, [v]);
}
