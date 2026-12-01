import type { BdTerrain } from '../terrain/BdTerrain';
import { GrassPlacer } from './GrassPlacement';
import type { GrassResult, GrassSource } from './GrassManager';

interface Request {
  tx: number;
  tz: number;
  stride: number;
  resolve: (r: GrassResult) => void;
  reject: (e: unknown) => void;
}

/**
 * Makes the grass of a tile in the MAIN thread (Step T3a): requests wait in a queue and `pump()` (called once per frame) makes at most one tile per call,
 * so a tile (about 1000 terrain samples) never blocks a frame twice. A Web Worker version can replace this class later without touching GrassManager.
 */
export class GrassTileSource implements GrassSource {
  readonly placer: GrassPlacer;
  private queue: Request[] = [];

  constructor(terrain: BdTerrain, seed: number) {
    this.placer = new GrassPlacer(terrain, seed);
  }

  requestGrass(tx: number, tz: number, stride: number): Promise<GrassResult> {
    return new Promise((resolve, reject) => this.queue.push({ tx, tz, stride, resolve, reject }));
  }

  get waiting(): number {
    return this.queue.length;
  }

  /** Make the next waiting tile (call once per frame). */
  pump(): void {
    const r = this.queue.shift();
    if (!r) return;
    try {
      r.resolve({ data: this.placer.place(r.tx, r.tz, r.stride) });
    } catch (e) {
      r.reject(e);
    }
  }

  /** Forget all waiting requests. */
  dispose(): void {
    for (const r of this.queue) r.reject(new Error('disposed'));
    this.queue.length = 0;
  }
}
