import * as THREE from 'three';

/**
 * BUS STOPS (Step 2h, prototype). From public/data/bd_busstops.json (made by tools/preprocess/make_bd_busstops.py from the HOT/OSM roads POINT shapefile,
 * highway = bus_stop). File: { names: string[], stops: [x0, z0, n0, x1, z1, n1, ...] } in game metres (n = name index, -1 = none).
 *
 * Prototype look: a pole with a blue round bus sign (seen from both sides) and a small shelter roof. Real shelters replace it later.
 * These are roadside STOPS; big bus terminals (amenity=bus_station) are not in this data.
 * Streaming: whole file read once (0.1 MB); one InstancedMesh set per 1000 m cell near the player, freed when far.
 */
export interface BusStopFile { names: string[]; stops: number[] }
export interface BusStopOptions { enabled: boolean; cell: number; loadRadius: number; unloadRadius: number; perFrame: number }

interface Cell { group: THREE.Group; meshes: THREE.InstancedMesh[] }

export class BusStops {
  readonly names: string[];
  readonly count: number;
  private byCell = new Map<string, number[]>();
  private cells = new Map<string, Cell>();
  private groundAt: (x: number, z: number) => number = () => 0;
  private lastX = 1e12; private lastZ = 1e12;
  private geo: { pole: THREE.BufferGeometry; sign: THREE.BufferGeometry; dot: THREE.BufferGeometry; roof: THREE.BufferGeometry } | null = null;
  private mat: { pole: THREE.Material; sign: THREE.Material; dot: THREE.Material; roof: THREE.Material } | null = null;

  constructor(private f: BusStopFile, private opt: BusStopOptions) {
    this.names = f.names; this.count = Math.floor(f.stops.length / 3);
    for (let i = 0; i < this.count; i++) {
      const k = `${Math.floor(f.stops[i * 3] / opt.cell)}_${Math.floor(f.stops[i * 3 + 1] / opt.cell)}`;
      const a = this.byCell.get(k); if (a) a.push(i); else this.byCell.set(k, [i]);
    }
  }

  get loadedCells(): number { return this.cells.size; }
  attachTerrain(groundAt: (x: number, z: number) => number): void { this.groundAt = groundAt; }

  /** MINIMAP: calls `cb(x, z)` for every bus stop inside the rectangle (uses the 1000 m cells). */
  forEachIn(x0: number, z0: number, x1: number, z1: number, cb: (x: number, z: number) => void): void {
    const C = this.opt.cell;
    for (let ix = Math.floor(x0 / C); ix <= Math.floor(x1 / C); ix++) for (let iz = Math.floor(z0 / C); iz <= Math.floor(z1 / C); iz++) for (const i of this.byCell.get(`${ix}_${iz}`) ?? []) {
      const x = this.f.stops[i * 3], z = this.f.stops[i * 3 + 1];
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) cb(x, z);
    }
  }

  /** Name of the nearest stop within `maxDist` m (empty string if it has none), or null. */
  nearest(x: number, z: number, maxDist = 30): { name: string; dist: number } | null {
    const C = this.opt.cell, cx = Math.floor(x / C), cz = Math.floor(z / C);
    let best = maxDist, bi = -1;
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) for (const i of this.byCell.get(`${ix}_${iz}`) ?? []) {
      const d = Math.hypot(x - this.f.stops[i * 3], z - this.f.stops[i * 3 + 1]);
      if (d < best) { best = d; bi = i; }
    }
    if (bi < 0) return null;
    const n = this.f.stops[bi * 3 + 2];
    return { name: n >= 0 ? this.names[n] : '', dist: best };
  }

  private shared(): NonNullable<BusStops['geo']> & { m: NonNullable<BusStops['mat']> } {
    if (!this.geo) {
      this.geo = {
        pole: new THREE.CylinderGeometry(0.04, 0.04, 3.0, 6).translate(0, 1.5, 0),
        sign: new THREE.CylinderGeometry(0.32, 0.32, 0.04, 20).rotateX(Math.PI / 2).translate(0, 2.8, 0),
        dot: new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16).rotateX(Math.PI / 2).translate(0, 2.8, 0),
        roof: new THREE.BoxGeometry(2.6, 0.1, 1.3).translate(1.6, 2.5, 0),
      };
      this.mat = {
        pole: new THREE.MeshStandardMaterial({ color: 0x6d7076, roughness: 0.7 }),
        sign: new THREE.MeshStandardMaterial({ color: 0x1565c0, roughness: 0.6 }),
        dot: new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.6 }),
        roof: new THREE.MeshStandardMaterial({ color: 0x2e7d5b, roughness: 0.8 }),
      };
    }
    return Object.assign({}, this.geo, { m: this.mat! });
  }

  private build(key: string): Cell {
    const list = this.byCell.get(key) ?? [], S = this.shared();
    const group = new THREE.Group(); group.name = `BusStops_${key}`;
    const parts: [THREE.BufferGeometry, THREE.Material][] = [[S.pole, S.m.pole], [S.sign, S.m.sign], [S.dot, S.m.dot], [S.roof, S.m.roof]];
    const meshes = parts.map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, list.length); im.frustumCulled = true; im.castShadow = true; group.add(im); return im; });
    const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    list.forEach((i, k) => {
      const x = this.f.stops[i * 3], z = this.f.stops[i * 3 + 1];
      q.setFromAxisAngle(up, ((i * 2654435761) % 628) / 100); // the facing is not known from the data: a fixed pseudo-random turn per stop
      mt.compose(p.set(x, this.groundAt(x, z), z), q, sc);
      for (const im of meshes) im.setMatrixAt(k, mt);
    });
    for (const im of meshes) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
    return { group, meshes };
  }

  update(px: number, pz: number, root: THREE.Object3D): void {
    if (!this.opt.enabled) return;
    const C = this.opt.cell, R = this.opt.loadRadius;
    if (Math.hypot(px - this.lastX, pz - this.lastZ) >= 50 || this.cells.size === 0) {
      this.lastX = px; this.lastZ = pz;
      for (const [k, c] of this.cells) {
        const [ix, iz] = k.split('_').map(Number);
        if (Math.hypot((ix + 0.5) * C - px, (iz + 0.5) * C - pz) > this.opt.unloadRadius + C * 0.71) { root.remove(c.group); for (const m of c.meshes) m.dispose(); this.cells.delete(k); }
      }
    }
    let built = 0;
    for (let ix = Math.floor((px - R) / C); ix <= Math.floor((px + R) / C) && built < this.opt.perFrame; ix++) for (let iz = Math.floor((pz - R) / C); iz <= Math.floor((pz + R) / C) && built < this.opt.perFrame; iz++) {
      const k = `${ix}_${iz}`;
      if (this.cells.has(k) || !this.byCell.has(k)) continue;
      if (Math.hypot((ix + 0.5) * C - px, (iz + 0.5) * C - pz) > R + C * 0.71) continue;
      const cell = this.build(k); root.add(cell.group); this.cells.set(k, cell); built++;
    }
  }

  dispose(root: THREE.Object3D): void {
    for (const c of this.cells.values()) { root.remove(c.group); for (const m of c.meshes) m.dispose(); }
    this.cells.clear();
    if (this.geo) for (const g of Object.values(this.geo)) g.dispose();
  }
}

let current: BusStops | null = null;
export function setBdBusStops(b: BusStops | null): void { current = b; }
export function getBdBusStops(): BusStops | null { return current; }
