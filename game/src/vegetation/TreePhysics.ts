import type RAPIER from '@dimforge/rapier3d-compat';
import { Config } from '../core/Config';
import type { Bus } from '../core/EventBus';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { FloatingOrigin } from '../world/FloatingOrigin';
import { chunkOriginX, chunkOriginZ } from '../world/WorldGrid';
import { TREE_KIND_COUNT, TREE_STRIDE, TREE_TRUNK, treeWidth, type TreeChunkData } from './TreeTypes';

const FLOATS = 6; // per tree in a cell: dx, y, dz (relative to the cell centre / ground), radius, half height, kind

interface Cell {
  key: string;
  /** World coordinates of the cell centre. */
  x: number;
  z: number;
  data: Float32Array;
  body: RAPIER.RigidBody | null;
}

/**
 * SOLID TREES (gach-er trunk collider), ported from EVCity (STAGE 7). Rapier cylinders, only near the player:
 * trees are grouped in squares (`Config.vegetation.collideCell`), one fixed body per square. A square gets its body when it comes within
 * `collideRadius` of the player and loses it beyond `collideKeep`. Bodies live in floating-origin LOCAL coordinates
 * (PhysicsWorld shifts them on origin:shift), same as TerrainPhysics and BridgePhysics.
 * Size of each trunk = TREE_TRUNK (TreeTypes.ts) x tree scale. Undergrowth / thin things (radius < passRadius) stay walk-through.
 */
export class TreePhysics {
  private cells = new Map<string, Cell>();
  private byChunk = new Map<string, string[]>();
  private timer = 1;
  private colliders = 0;

  constructor(private physics: PhysicsWorld, private origin: FloatingOrigin, bus: Bus) {
    bus.on('chunk:loaded', (e) => {
      this.dropChunk(e.key); // LOD swap or reload: same trees, rebuild from the new data
      if (e.trees) this.addChunk(e.key, e.cx, e.cz, e.trees);
      this.timer = 1;
    });
    bus.on('chunk:unloaded', (e) => this.dropChunk(e.key));
  }

  get activeBodies(): number {
    let n = 0;
    for (const c of this.cells.values()) if (c.body) n++;
    return n;
  }

  get activeColliders(): number { return this.colliders; }

  /** Call every frame with the player's WORLD position. Work is throttled to 5 Hz. */
  update(dt: number, px: number, pz: number): void {
    this.timer += dt;
    if (this.timer < 0.2) return;
    this.timer = 0;
    const V = Config.vegetation.trees;
    const half = V.collideCell / 2;
    const want: { cell: Cell; d: number }[] = [];
    for (const cell of this.cells.values()) {
      const dx = Math.max(Math.abs(px - cell.x) - half, 0);
      const dz = Math.max(Math.abs(pz - cell.z) - half, 0);
      const d = Math.hypot(dx, dz);
      if (!cell.body) { if (d <= V.collideRadius) want.push({ cell, d }); }
      else if (d > V.collideKeep) this.removeBody(cell);
    }
    want.sort((a, b) => a.d - b.d); // nearest first
    for (let i = 0; i < want.length && i < V.collideBuildPerTick; i++) this.createBody(want[i].cell);
  }

  private addChunk(key: string, cx: number, cz: number, trees: TreeChunkData): void {
    const V = Config.vegetation.trees;
    const S = Config.world.chunkSize, size = V.collideCell, per = Math.max(1, Math.round(S / size));
    const ox = chunkOriginX(cx), oz = chunkOriginZ(cz);
    const buckets = new Map<number, number[]>();
    for (let k = 0; k < TREE_KIND_COUNT; k++) {
      const d = trees[k];
      const spec = TREE_TRUNK[k];
      if (!d || !spec) continue;
      for (let o = 0; o < d.length; o += TREE_STRIDE) {
        const scale = d[o + 3];
        const radius = spec.r * treeWidth(k, scale);
        if (radius < V.passRadius || spec.h * scale < V.passHeight) continue; // undergrowth, deadwood, vines: walk through
        const lx = d[o], lz = d[o + 2];
        const ci = Math.min(per - 1, Math.max(0, Math.floor(lx / size)));
        const cj = Math.min(per - 1, Math.max(0, Math.floor(lz / size)));
        const id = cj * per + ci;
        let b = buckets.get(id);
        if (!b) buckets.set(id, (b = []));
        const h = Math.min(spec.h * scale, 5);
        b.push(lx - (ci + 0.5) * size, d[o + 1], lz - (cj + 0.5) * size, radius, h / 2, k);
      }
    }
    const keys: string[] = [];
    for (const [id, b] of buckets) {
      const ci = id % per, cj = Math.floor(id / per);
      const cellKey = `${key}#${id}`;
      this.cells.set(cellKey, { key: cellKey, x: ox + (ci + 0.5) * size, z: oz + (cj + 0.5) * size, data: new Float32Array(b), body: null });
      keys.push(cellKey);
    }
    this.byChunk.set(key, keys);
  }

  private dropChunk(key: string): void {
    const keys = this.byChunk.get(key);
    if (!keys) return;
    for (const k of keys) {
      const cell = this.cells.get(k);
      if (cell) this.removeBody(cell);
      this.cells.delete(k);
    }
    this.byChunk.delete(key);
  }

  private createBody(cell: Cell): void {
    const R = this.physics.RAPIER, world = this.physics.world;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(cell.x - this.origin.origin.x, 0, cell.z - this.origin.origin.z));
    const d = cell.data;
    for (let o = 0; o < d.length; o += FLOATS) {
      const half = d[o + 4];
      world.createCollider(R.ColliderDesc.cylinder(half, d[o + 3]).setTranslation(d[o], d[o + 1] + half, d[o + 2]), body);
    }
    this.colliders += d.length / FLOATS;
    cell.body = body;
  }

  private removeBody(cell: Cell): void {
    if (!cell.body) return;
    this.physics.world.removeRigidBody(cell.body); // removes its colliders too
    this.colliders -= cell.data.length / FLOATS;
    cell.body = null;
  }

  dispose(): void {
    for (const cell of this.cells.values()) this.removeBody(cell);
    this.cells.clear();
    this.byChunk.clear();
  }
}
