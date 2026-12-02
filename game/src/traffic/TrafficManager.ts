import * as THREE from 'three';
import { Config } from '../core/Config';
import type { TerrainGenerator } from '../terrain';
import { SPECS, type Vehicle, type VehicleManager } from '../vehicles';
import type { VehicleId, VehicleSpec } from '../vehicles/VehicleSpec';
import { LaneDriver, type Other } from './LaneDriver';
import type { RoadGraph } from './RoadGraph';
import { Person } from '../people/Person';

export interface TrafficDeps {
  vehicles: VehicleManager;
  graph: RoadGraph;
  terrain: TerrainGenerator;
  /** True where the physics ground exists (a car spawned elsewhere would fall through). */
  hasGround: (x: number, z: number) => boolean;
  /** The player's feet (world) while on foot, null while driving or not ready. */
  onFoot: () => THREE.Vector3 | null;
}

interface Car { v: Vehicle; ai: LaneDriver; wreckT: number; offT: number; flipT: number }

/** Which vehicles use a road, by its cruise speed (m/s): [id, weight]. */
const MIX_FAST: [VehicleId, number][] = [['sedan', 4], ['bus', 2], ['truck', 2], ['pickup', 1], ['jeep', 1]];
const MIX_MID: [VehicleId, number][] = [['sedan', 3], ['auto', 3], ['rickshaw', 1], ['pickup', 1], ['bus', 1], ['jeep', 1], ['truck', 1]];
const MIX_SLOW: [VehicleId, number][] = [['auto', 3], ['rickshaw', 3], ['sedan', 1], ['pickup', 1]];
/** Share of the road speed each vehicle type drives at. */
const CRUISE: Partial<Record<VehicleId, number>> = { bus: 0.8, truck: 0.8, auto: 0.7, rickshaw: 0.5, pickup: 0.95 };
const PAINT = [0xb8302a, 0x2a5db8, 0xd9dde0, 0x1f1f1f, 0x2f7d4f, 0xe0b030, 0x8a8f94, 0x6b3fa0];
const PAINTED = new Set<VehicleId>(['sedan', 'jeep', 'pickup', 'auto', 'rickshaw']);

/**
 * LEAN TRAFFIC (Step 2a): a few AI cars around the player on the real roads. They appear 80..230 m away on a road,
 * drive it (LaneDriver) and are removed when they are far, stuck, wrecked for a while or have no ground.
 * No people inside yet, no signals, no overtaking.
 */
export class TrafficManager {
  private cars: Car[] = [];
  private pool: Other[] = [];
  private others: Other[] = [];
  private spawnT = 1;
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private vel = { x: 0, z: 0 };
  private sample: ReturnType<TerrainGenerator['makeSample']>;

  constructor(private d: TrafficDeps) {
    this.sample = d.terrain.makeSample();
  }

  get aiCount(): number { return this.cars.length; }

  /** 60 Hz, BEFORE VehicleManager.fixedUpdate (the vehicles read `ai.input` there). */
  fixedUpdate(dt: number): void {
    if (!this.cars.length) return;
    // everything a driver must not hit: all vehicles + the player on foot
    let n = 0;
    const put = (x: number, z: number, vx: number, vz: number, hx: number, hz: number, self: unknown): void => {
      let o = this.pool[n];
      if (!o) { o = { self: null, x: 0, z: 0, vx: 0, vz: 0, hx: 0, hz: 0 }; this.pool[n] = o; }
      o.self = self; o.x = x; o.z = z; o.vx = vx; o.vz = vz; o.hx = hx; o.hz = hz;
      n++;
    };
    for (const v of this.d.vehicles.vehicles) {
      v.physWorld(this.tmp);
      v.velocityXZ(this.vel);
      put(this.tmp.x, this.tmp.z, this.vel.x, this.vel.z, v.spec.half.x, v.spec.half.z, v);
    }
    const p = this.d.onFoot();
    if (p) put(p.x, p.z, 0, 0, 0.5, 0.5, null);
    this.others.length = 0;
    for (let i = 0; i < n; i++) this.others.push(this.pool[i]);

    for (const c of this.cars) {
      if (!c.v.enabled || c.v.state !== 'ok' || c.v.ai !== c.ai) continue;
      c.v.physWorld(this.tmp);
      c.v.forwardVector(this.fwd);
      c.ai.update(dt, this.tmp.x, this.tmp.z, this.fwd.x, this.fwd.z, c.v.forwardSpeed, c.v.spec.half.z, this.others, c.v);
    }
  }

  /** Every frame: spawn / remove. `focus` = player world position. */
  update(dt: number, focus: THREE.Vector3): void {
    const T = Config.traffic;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (!this.d.vehicles.vehicles.includes(c.v) || (c.v.ai !== c.ai && c.v.state === 'ok')) { this.cars.splice(i, 1); continue; } // gone, or the player took it
      c.v.getWorldPosition(this.tmp);
      const dist = Math.hypot(this.tmp.x - focus.x, this.tmp.z - focus.z);
      c.offT = c.v.enabled ? 0 : c.offT + dt;
      c.flipT = c.v.upY < 0.3 ? c.flipT + dt : 0;
      c.wreckT = c.v.state === 'wrecked' ? c.wreckT + dt : 0;
      const far = dist > 40;
      if (dist > T.removeDist || (far && (c.offT > 4 || c.flipT > 4 || c.wreckT > 60 || c.ai.stuck > 12)) || (c.ai.deadEnd && dist > 60)) {
        this.cars.splice(i, 1);
        const folks = c.v.occupants(); // driver + passengers go with the car
        this.d.vehicles.remove(c.v);
        for (const p of folks) { p.model.root.removeFromParent(); p.model.dispose(); }
      }
    }

    this.spawnT -= dt;
    if (this.spawnT > 0 || this.cars.length >= T.max) return;
    this.spawnT = T.interval;
    this.trySpawn(focus);
  }

  /** A driver behind the wheel and, by the spec's `pax` range, passengers on the free seats. */
  private seatPeople(v: Vehicle, spec: VehicleSpec): void {
    v.seatDriver(new Person());
    const pax = spec.pax;
    if (!pax) return;
    const n = pax[0] + Math.floor(Math.random() * (pax[1] - pax[0] + 1));
    for (let i = 0; i < n; i++) {
      const q = new Person();
      if (!v.seatPassenger(q)) { q.model.dispose(); break; }
    }
  }

  private trySpawn(focus: THREE.Vector3): void {
    const T = Config.traffic;
    const ter = this.d.terrain;
    const spot = this.d.graph.randomSpot(focus.x, focus.z, T.spawnMin, T.spawnMax, (x, z) => {
      if (!this.d.hasGround(x, z)) return false;
      ter.sample(x, z, this.sample);
      return Number.isNaN(this.sample.water) || this.sample.h >= this.sample.water; // not in a river / lake
    });
    if (!spot) return;
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const tdx = spot.dx * dir, tdz = spot.dz * dir;
    const L = spot.line;
    const off = L.divided ? 0 : Math.max(1.2, Math.min(3, L.halfWidth * 0.5));
    const x = spot.x + tdz * off, z = spot.z - tdx * off; // left lane
    for (const v of this.d.vehicles.vehicles) { // keep clear of anything already there
      v.getWorldPosition(this.tmp);
      if (Math.hypot(this.tmp.x - x, this.tmp.z - z) < 25) return;
    }
    const id = pick(L.speed >= 17 ? MIX_FAST : L.speed >= 9 ? MIX_MID : MIX_SLOW);
    const spec = SPECS[id];
    const brain = new LaneDriver(this.d.graph, spot, dir, CRUISE[id] ?? 1);
    this.tmp.set(x, ter.heightAt(x, z) + 1.4, z);
    const v = this.d.vehicles.spawnAI(spec, this.tmp, Math.atan2(tdx, tdz), brain, PAINTED.has(id) ? PAINT[Math.floor(Math.random() * PAINT.length)] : undefined);
    this.seatPeople(v, spec);
    this.cars.push({ v, ai: brain, wreckT: 0, offT: 0, flipT: 0 });
  }
}

function pick(mix: [VehicleId, number][]): VehicleId {
  let t = 0;
  for (const m of mix) t += m[1];
  let r = Math.random() * t;
  for (const m of mix) { r -= m[1]; if (r <= 0) return m[0]; }
  return mix[0][0];
}
