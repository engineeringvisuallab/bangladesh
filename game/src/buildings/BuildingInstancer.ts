import * as THREE from 'three';
import { BUILDING_MODEL_BY_ID } from './models/registry';
import type { BuiltBuilding } from './models/BuildingKit';

interface Part { mesh: THREE.InstancedMesh; local: THREE.Matrix4; free: number[]; top: number }
interface Template { built: BuiltBuilding; parts: Part[] }

/** One placed building: where it stands (world metres) and which instance slot it uses in every part of its model. */
export interface Placed {
  id: string; x: number; y: number; z: number; yaw: number; scale: number;
  /** Footprint (m, already scaled) and the height (m) of the foundation block under it. */
  w: number; d: number; fh: number;
  slots: number[];
  foundSlot: number;
}

const M = new THREE.Matrix4(), R = new THREE.Matrix4(), S = new THREE.Matrix4(), TR = new THREE.Matrix4(), TMP = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * INSTANCED BUILDINGS: every EVCity model (a handful of merged meshes, one material each) becomes a set of InstancedMeshes, so a few hundred
 * buildings cost only (models in use x parts) draw calls. A model is built once, the first time it is needed (the interior is left out: far buildings are shells).
 * Matrices are stored relative to an `anchor` near the player (the anchor moves when the player is 1.2 km away) so float32 stays exact far from the map origin.
 * A foundation block (one more InstancedMesh) fills the gap between the building and sloping ground.
 */
export class BuildingInstancer {
  private templates = new Map<string, Template>();
  private anchor = new THREE.Vector3(1e12, 0, 1e12);
  private live = new Set<Placed>();
  private found: THREE.InstancedMesh;
  private foundFree: number[] = [];
  private foundTop = 0;
  private foundMat = new THREE.MeshStandardMaterial({ color: 0x8c877d, roughness: 0.95 });
  private foundGeo = new THREE.BoxGeometry(1, 1, 1);
  private builtThisFrame = 0;

  constructor(private root: THREE.Object3D, private capacity = 160) {
    this.found = new THREE.InstancedMesh(this.foundGeo, this.foundMat, capacity * 3);
    this.found.count = 0;
    this.found.frustumCulled = false;
    this.found.receiveShadow = true;
    this.found.castShadow = true;
    root.add(this.found);
  }

  get count(): number { return this.live.size; }
  /** Call once per frame (resets the "one new model per frame" budget). */
  beginFrame(): void { this.builtThisFrame = 0; }
  isReady(id: string): boolean { return this.templates.has(id); }

  /** Builds the model on first use; null = not now (only one new model per frame) or the model is unknown. */
  private ensure(id: string): Template | null {
    const have = this.templates.get(id);
    if (have) return have;
    if (this.builtThisFrame >= 1) return null;
    const def = BUILDING_MODEL_BY_ID[id];
    if (!def) return null;
    this.builtThisFrame++;
    const built = def.build(1);
    built.root.position.set(0, 0, 0);
    built.root.rotation.set(0, 0, 0);
    built.root.updateMatrixWorld(true);
    const parts: Part[] = [];
    const skip = built.interior;
    built.root.traverse((o) => {
      const me = o as THREE.Mesh;
      if (!me.isMesh || Array.isArray(me.material)) return;
      for (let p: THREE.Object3D | null = me; p; p = p.parent) if (p === skip) return;
      const mesh = new THREE.InstancedMesh(me.geometry, me.material, this.capacity);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (this.anchor.x < 1e11) mesh.position.copy(this.anchor);
      mesh.name = `bld:${id}`;
      this.root.add(mesh);
      parts.push({ mesh, local: me.matrixWorld.clone(), free: [], top: 0 });
    });
    const t: Template = { built, parts };
    this.templates.set(id, t);
    return t;
  }

  /** Puts a building up. null = cannot now (model not ready this frame / capacity full): try again later. */
  add(id: string, x: number, y: number, z: number, yaw: number, scale: number, w: number, d: number, fh: number): Placed | null {
    const t = this.ensure(id);
    if (!t) return null;
    for (const p of t.parts) if (!p.free.length && p.top >= this.capacity) return null;
    if (!this.foundFree.length && this.foundTop >= this.found.instanceMatrix.count) return null;
    if (this.anchor.x > 1e11) this.setAnchor(x, z);
    const pl: Placed = { id, x, y, z, yaw, scale, w, d, fh, slots: [], foundSlot: -1 };
    for (const p of t.parts) {
      const s = p.free.pop() ?? p.top++;
      pl.slots.push(s);
      if (s + 1 > p.mesh.count) p.mesh.count = s + 1;
    }
    pl.foundSlot = this.foundFree.pop() ?? this.foundTop++;
    if (pl.foundSlot + 1 > this.found.count) this.found.count = pl.foundSlot + 1;
    this.write(pl, t);
    this.live.add(pl);
    return pl;
  }

  remove(pl: Placed): void {
    if (!this.live.delete(pl)) return;
    const t = this.templates.get(pl.id)!;
    t.parts.forEach((p, i) => {
      const s = pl.slots[i];
      p.mesh.setMatrixAt(s, ZERO);
      p.mesh.instanceMatrix.needsUpdate = true;
      p.free.push(s);
    });
    this.found.setMatrixAt(pl.foundSlot, ZERO);
    this.found.instanceMatrix.needsUpdate = true;
    this.foundFree.push(pl.foundSlot);
  }

  /** Moves the anchor when the player is far from it (all instance matrices are rewritten). */
  follow(px: number, pz: number): void {
    if (this.anchor.x > 1e11 || Math.hypot(px - this.anchor.x, pz - this.anchor.z) < 1200) return;
    this.setAnchor(px, pz);
    for (const pl of this.live) this.write(pl, this.templates.get(pl.id)!);
  }

  private setAnchor(x: number, z: number): void {
    this.anchor.set(x, 0, z);
    for (const t of this.templates.values()) for (const p of t.parts) p.mesh.position.copy(this.anchor);
    this.found.position.copy(this.anchor);
  }

  private write(pl: Placed, t: Template): void {
    TR.makeTranslation(pl.x - this.anchor.x, pl.y, pl.z - this.anchor.z);
    R.makeRotationY(pl.yaw);
    S.makeScale(pl.scale, pl.scale, pl.scale);
    M.multiplyMatrices(TR, R).multiply(S);
    t.parts.forEach((p, i) => {
      p.mesh.setMatrixAt(pl.slots[i], TMP.multiplyMatrices(M, p.local));
      p.mesh.instanceMatrix.needsUpdate = true;
    });
    TR.makeTranslation(pl.x - this.anchor.x, pl.y - pl.fh / 2, pl.z - this.anchor.z);
    S.makeScale(pl.w * 0.98, pl.fh, pl.d * 0.98);
    this.found.setMatrixAt(pl.foundSlot, TMP.multiplyMatrices(TR, R).multiply(S));
    this.found.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const t of this.templates.values()) {
      for (const p of t.parts) { p.mesh.removeFromParent(); p.mesh.dispose(); }
      t.built.dispose();
    }
    this.found.removeFromParent();
    this.found.dispose();
    this.foundGeo.dispose();
    this.foundMat.dispose();
    this.templates.clear();
    this.live.clear();
  }
}
