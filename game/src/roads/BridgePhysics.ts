import type RAPIER from '@dimforge/rapier3d-compat';
import { Config } from '../core/Config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { PhysicsConfig } from '../physics/PhysicsConfig';
import type { FloatingOrigin } from '../world/FloatingOrigin';
import type { Bridge, RoadLines } from './RoadLines';

/**
 * Rapier colliders of the automatic bridge decks (Step 2g). The heightfield of the terrain only knows the ground, so every bridge piece
 * (deck slab + both railings, as closed boxes in one triangle mesh) gets its own fixed body while the player is near it
 * (PhysicsConfig.activeRadius) and loses it again when the player is away. A long bridge is cut into groups of about 120 m.
 * Bodies sit in floating-origin LOCAL coordinates (PhysicsWorld shifts them on origin:shift), like the terrain colliders.
 * The list `roads.bridges` only grows (a line is scanned for water when the first chunk next to it is built), so a bridge keeps its index.
 */
export class BridgePhysics {
  private active = new Map<string, RAPIER.RigidBody>();
  private timer = 1;

  constructor(private physics: PhysicsWorld, private origin: FloatingOrigin, private roads: () => RoadLines | null) {}

  get activeCount(): number { return this.active.size; }

  update(dt: number, px: number, pz: number): void {
    this.timer += dt;
    if (this.timer < 0.25) return;
    this.timer = 0;
    const rl = this.roads();
    if (!rl) return;
    const r = PhysicsConfig.activeRadius;
    const per = Math.max(1, Math.round(120 / Config.roadLines.surface.bridge.piece));
    const list = rl.bridges;
    for (let bi = 0; bi < list.length; bi++) {
      const br = list[bi];
      const near = px > br.minX - r - 70 && px < br.maxX + r + 70 && pz > br.minZ - r - 70 && pz < br.maxZ + r + 70;
      const groups = Math.ceil((br.pts.length - 1) / per);
      for (let g = 0; g < groups; g++) {
        const key = `${bi}:${g}`;
        const has = this.active.has(key);
        if (!near) { if (has) this.remove(key); continue; }
        const mid = br.pts[Math.min(br.pts.length - 1, g * per + (per >> 1))];
        const d = Math.hypot(mid.x - px, mid.z - pz);
        if (!has && d <= r) this.create(key, br, g * per, Math.min(br.pts.length - 1, (g + 1) * per));
        else if (has && d > r + 64) this.remove(key);
      }
    }
  }

  private create(key: string, br: Bridge, j0: number, j1: number): void {
    const B = Config.roadLines.surface.bridge;
    const R = this.physics.RAPIER;
    const o = br.pts[j0];
    const pos: number[] = [], idx: number[] = [];
    /** Closed box between two cross-sections (a, b), lateral range [l0, l1], heights [y0a, y1a] at a and [y0b, y1b] at b. */
    const box = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, l0: number, l1: number, dy0: number, dy1: number): void => {
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const rx = (bz - az) / len, rz = -(bx - ax) / len;
      const i = pos.length / 3;
      for (const [x, y, z] of [[ax, ay, az], [bx, by, bz]]) for (const l of [l0, l1]) for (const dy of [dy0, dy1]) pos.push(x + rx * l - o.x, y + dy - o.y, z + rz * l - o.z);
      // vertex order: (end, side, level) -> index = end * 4 + side * 2 + level
      const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6]];
      for (const q of quads) idx.push(i + q[0], i + q[1], i + q[2], i + q[0], i + q[2], i + q[3]);
    };
    const hw = br.hw;
    for (let j = j0; j < j1; j++) {
      const a = br.pts[j], b = br.pts[j + 1];
      box(a.x, a.y, a.z, b.x, b.y, b.z, -hw, hw, -B.thickness, 0);
      box(a.x, a.y, a.z, b.x, b.y, b.z, hw - B.railW, hw, 0, B.rail);
      box(a.x, a.y, a.z, b.x, b.y, b.z, -hw, -hw + B.railW, 0, B.rail);
    }
    const body = this.physics.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(o.x - this.origin.origin.x, o.y, o.z - this.origin.origin.z));
    this.physics.world.createCollider(R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx)).setFriction(1), body);
    this.active.set(key, body);
  }

  private remove(key: string): void {
    const body = this.active.get(key);
    if (!body) return;
    this.physics.world.removeRigidBody(body);
    this.active.delete(key);
  }
}
