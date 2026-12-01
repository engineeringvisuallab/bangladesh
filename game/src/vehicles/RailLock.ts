import type { RailNetwork } from '../rail/RailNetwork';

/** A single rail as a polyline in absolute world metres (kept for the future railway step). */
export interface RailTrack {
  id: number; n: number;
  xs: Float64Array; zs: Float64Array; ys: Float64Array; cum: Float64Array; rad: Float64Array;
  length: number;
}
export interface RailPoint {
  track: number; i: number; t: number; x: number; y: number; z: number; tx: number; tz: number; dist: number;
}

/** Inert placeholder. Vehicle.ts only creates it when the terrain exposes a `rail` network, which the Bangladesh terrain does not yet. */
export class RailLock {
  readonly tracks: RailTrack[] = [];
  constructor(_rail: RailNetwork) {}
  nearest(_x: number, _z: number, _tol: number, _out: RailPoint, _onlyTrack?: number): boolean { return false; }
  minRadiusAhead(_p: RailPoint, _dir: number, _look: number): number { return Infinity; }
  advance(_p: RailPoint, _ds: number): boolean { return false; }
}
