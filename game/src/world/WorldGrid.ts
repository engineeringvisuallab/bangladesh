import { Config } from '../core/Config';
import { getBdMap } from '../terrain/BdMap';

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

/**
 * Playable area: the Bangladesh land + 12 km of sea, from the map raster (signed distance, > 0 inside). Foreign land is outside.
 * Before the map is loaded (or if it fails) a 40 km box is used.
 */
export function insidePlayable(x: number, z: number, margin = 0): boolean {
  const m = getBdMap();
  if (m) return m.sdf(x, z) >= margin;
  return Math.abs(x) <= HALF - margin && Math.abs(z) <= HALF - margin;
}
/** How far (x, z) is beyond the playable edge (minus `margin`), as a vector pointing OUT (subtract it to come back inside). 0, 0 when inside. */
export function playableOvershoot(x: number, z: number, margin = 0, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const m = getBdMap();
  if (!m) {
    const L = HALF - margin;
    out.x = x < -L ? x + L : x > L ? x - L : 0;
    out.z = z < -L ? z + L : z > L ? z - L : 0;
    return out;
  }
  const d = m.sdf(x, z);
  if (d >= margin) { out.x = 0; out.z = 0; return out; }
  const e = 125;
  let gx = m.sdf(x + e, z) - m.sdf(x - e, z), gz = m.sdf(x, z + e) - m.sdf(x, z - e); // points inside
  let gl = Math.hypot(gx, gz);
  if (gl < 1e-6) { gx = -x; gz = -z; gl = Math.hypot(gx, gz) || 1; } // far outside (the signed distance saturates): head for Khulna
  const k = (margin - d) / gl;
  out.x = -gx * k; out.z = -gz * k;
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
