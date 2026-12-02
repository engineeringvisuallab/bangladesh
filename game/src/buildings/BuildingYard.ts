import * as THREE from 'three';
import { BUILDING_MODELS } from './models/registry';
import type { BuiltBuilding } from './models/BuildingKit';

export interface YardDeps {
  /** World root of the game (positions are WORLD metres, the root carries the floating origin). */
  root: THREE.Object3D;
  /** Ground height (m) at a world point. */
  groundAt: (x: number, z: number) => number;
  /** World position of the yard's south-west corner (x east, z south). */
  x0: number;
  z0: number;
  /** Buildings per row and the gap (m) between neighbours. */
  perRow: number;
  gap: number;
}

/**
 * PROTOTYPE YARD: EVERY finished EVCity building model (BUILDING_MODELS, 55 of them) stands in a grid on the ground, grouped by kind
 * (residential, commercial, civic, ...), each on a flat pad at its own ground height. Built in small batches (a few per frame) so loading does not freeze.
 * Prototype only: no collision, no interiors switching, not yet placed on the real map (that is the next step).
 */
export class BuildingYard {
  private group = new THREE.Group();
  private built: BuiltBuilding[] = [];
  private queue: number[] = [];
  private order: typeof BUILDING_MODELS;
  /** Row layout: x/z (world) of each model, filled when the queue is made. */
  private pos: { x: number; z: number }[] = [];
  private padMat = new THREE.MeshStandardMaterial({ color: 0x8d8f8a, roughness: 0.95 });

  constructor(private d: YardDeps) {
    const rank: Record<string, number> = { residential: 0, commercial: 1, industrial: 2, civic: 3, education: 4, health: 5, religious: 6, utility: 7, transport: 8, recreation: 9 };
    this.order = [...BUILDING_MODELS].sort((a, b) => (rank[a.group] ?? 99) - (rank[b.group] ?? 99) || a.grade - b.grade);
    // two passes: build once to know the size of each model is too slow, so use a fixed cell that fits the biggest model
    const cell = 130 + d.gap;
    for (let i = 0; i < this.order.length; i++) {
      this.pos.push({ x: d.x0 + (i % d.perRow) * cell, z: d.z0 + Math.floor(i / d.perRow) * cell });
      this.queue.push(i);
    }
    d.root.add(this.group);
  }

  get total(): number { return this.order.length; }
  get count(): number { return this.built.length; }

  /** A few buildings per call until all stand. */
  update(perFrame = 1): void {
    for (let n = 0; n < perFrame && this.queue.length; n++) {
      const i = this.queue.shift()!;
      const def = this.order[i], p = this.pos[i];
      let b: BuiltBuilding;
      try {
        b = def.build(i + 1);
      } catch (e) {
        console.warn('[BuildingYard] could not build', def.id, e);
        continue;
      }
      const y = this.d.groundAt(p.x, p.z);
      // flat pad so a model never floats over lower ground
      const pw = Math.max(b.width, 8) + 6, pd = Math.max(b.depth, 8) + 6;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.4, pd), this.padMat);
      pad.position.set(p.x, y - 0.18, p.z);
      pad.receiveShadow = true;
      this.group.add(pad);
      b.root.position.set(p.x, y, p.z);
      b.root.name = `yard:${def.id}`;
      b.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      this.group.add(b.root);
      this.built.push(b);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const b of this.built) b.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry && m.material === this.padMat) m.geometry.dispose();
    });
    this.padMat.dispose();
    this.built.length = 0;
  }
}
