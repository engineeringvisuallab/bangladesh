import { Config } from '../core/Config';

/**
 * World <-> chunk grid maths for Bangladesh.
 * World space: x east, z south, y up, metres; (0,0) is the centre of the test area (later: the projection origin of the real data).
 * Chunk (cx, cz) covers x in [cx*S, (cx+1)*S), z likewise, with S = Config.world.chunkSize (500 m default, configurable).
 * Chunk ids are signed so the grid has no fixed edge: the real country boundary decides what exists (see PROJECT_STEPS.md, step B2).
 */
const S = Config.world.chunkSize;
const HALF = Config.world.size / 2;

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}
export function worldToChunkCoord(x: number, z: number): { cx: number; cz: number } {
  return { cx: Math.floor(x / S), cz: Math.floor(z / S) };
}
export function chunkOriginX(cx: number): number { return cx * S; }
export function chunkOriginZ(cz: number): number { return cz * S; }

/** Readable id such as Chunk_-002_005. */
export function chunkName(cx: number, cz: number): string {
  const p = (n: number): string => (n < 0 ? '-' : '') + String(Math.abs(n)).padStart(3, '0');
  return `Chunk_${p(cx)}_${p(cz)}`;
}

/** Playable area: a box until the Bangladesh boundary polygon is loaded. */
export function insidePlayable(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= HALF - margin && Math.abs(z) <= HALF - margin;
}
export function playableOvershoot(x: number, z: number, margin = 0, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const L = HALF - margin;
  out.x = x < -L ? x + L : x > L ? x - L : 0;
  out.z = z < -L ? z + L : z > L ? z - L : 0;
  return out;
}
export const PLAY_BOX = {
  get x0(): number { return -HALF; },
  get x1(): number { return HALF; },
  get z0(): number { return -HALF; },
  get z1(): number { return HALF; },
};

/** Horizontal distance from a point to the nearest edge of a chunk (0 if inside). */
export function distanceToChunk(px: number, pz: number, cx: number, cz: number): number {
  const minX = chunkOriginX(cx);
  const minZ = chunkOriginZ(cz);
  const dx = Math.max(minX - px, 0, px - (minX + S));
  const dz = Math.max(minZ - pz, 0, pz - (minZ + S));
  return Math.hypot(dx, dz);
}
