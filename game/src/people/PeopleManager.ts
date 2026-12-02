import * as THREE from 'three';
import { Config } from '../core/Config';
import type { TerrainGenerator } from '../terrain';
import type { GLine, RoadGraph, VertexRef } from '../traffic/RoadGraph';
import type { VehicleManager } from '../vehicles';
import type { FloatingOrigin } from '../world/FloatingOrigin';
import { Person } from './Person';

export interface PeopleDeps {
  scene: THREE.Scene;
  origin: FloatingOrigin;
  terrain: TerrainGenerator;
  graph: RoadGraph;
  vehicles: VehicleManager;
  /** True where the physics ground exists (people are only put where the ground is loaded). */
  hasGround: (x: number, z: number) => boolean;
}

interface Walker {
  p: Person;
  line: GLine;
  /** Next vertex to walk to, walking direction along the line, side of the road (+1 left, -1 right of the walking direction). */
  j: number;
  dir: 1 | -1;
  side: 1 | -1;
  /** Centre-line point the person is at (the body is shifted sideways by `off`). */
  cx: number;
  cz: number;
  off: number;
  /** Stand still for `pause` s; the next pause starts in `pauseIn` s. */
  pause: number;
  pauseIn: number;
  deadT: number;
  /** Seconds he still runs (he was just thrown out / pulled out of a vehicle). */
  panic: number;
}

/**
 * LEAN PEOPLE (Step 2b): passers-by who walk along the edge of the real roads near the player (the same road graph the cars use).
 * No physics body: they are snapped to the ground and the AI cars brake for them. A fast vehicle that touches one knocks him down;
 * fire / blasts hurt them. No guns, police, stations or fleeing yet.
 */
export class PeopleManager {
  /** Everybody on foot (also the dead, `dead` tells). Read by Explosions / VehicleFire. */
  readonly onFoot: Person[] = [];
  private walkers: Walker[] = [];
  private spawnT = 1;
  private sample: ReturnType<TerrainGenerator['makeSample']>;
  private tmp = new THREE.Vector3();
  private tmpF = new THREE.Vector3();
  private joinBuf: VertexRef[] = [];

  constructor(private d: PeopleDeps) {
    this.sample = d.terrain.makeSample();
  }

  get count(): number { return this.walkers.length; }

  /** Fire / blast damage (the signature VehicleFire / Explosions use). */
  damage(p: { dead: boolean; world: { x: number; y: number; z: number } }, amount: number, _a?: boolean, _b?: boolean): void {
    const w = this.walkers.find((k) => k.p === p);
    if (!w || w.p.dead) return;
    w.p.health -= amount;
    if (w.p.health <= 0) this.kill(w);
  }

  /** Every frame. `focus` = player world position. */
  update(dt: number, focus: THREE.Vector3): void {
    const T = Config.people;
    const o = this.d.origin.origin;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i], p = w.p;
      const dist = Math.hypot(p.world.x - focus.x, p.world.z - focus.z);
      if (!p.dead) {
        this.walk(w, dt);
        this.hitByVehicle(w);
      } else w.deadT += dt;
      this.d.terrain.sample(p.world.x, p.world.z, this.sample);
      const wet = !Number.isNaN(this.sample.water) && this.sample.h < this.sample.water;
      p.world.y = this.sample.h;
      if (dist > T.removeDist || w.deadT > 40 || (wet && !p.dead)) { this.remove(i); continue; }
      p.model.root.position.set(p.world.x - o.x, p.world.y, p.world.z - o.z);
      p.model.setHeading(p.heading, dt);
      p.model.setLod(dist > 70 ? 1 : 0);
      p.model.update(dt, p.speed, p.mode);
    }
    this.spawnT -= dt;
    if (this.spawnT > 0 || this.walkers.length >= T.max) return;
    this.spawnT = T.interval;
    this.trySpawn(focus);
  }

  private trySpawn(focus: THREE.Vector3): void {
    const T = Config.people;
    const spot = this.d.graph.randomSpot(focus.x, focus.z, T.spawnMin, T.spawnMax, (x, z) => this.d.hasGround(x, z));
    if (!spot) return;
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const p = new Person();
    const w: Walker = { p, line: spot.line, j: dir > 0 ? spot.i + 1 : spot.i, dir, side, cx: spot.x, cz: spot.z, off: spot.line.halfWidth + 1.3, pause: 0, pauseIn: 6 + Math.random() * 20, deadT: 0, panic: 0 };
    this.place(w, dir * spot.dx, dir * spot.dz);
    this.d.terrain.sample(p.world.x, p.world.z, this.sample);
    if (!Number.isNaN(this.sample.water) && this.sample.h < this.sample.water) { p.model.dispose(); return; } // not into a river
    p.world.y = this.sample.h;
    p.task = 'sidewalk';
    this.d.scene.add(p.model.root);
    this.walkers.push(w);
    this.onFoot.push(p);
  }

  /** A person who just left a vehicle (thrown out, or pulled out by the player): he joins the walkers on the nearest road and runs off for a few seconds. */
  adopt(p: Person, panic: boolean): void {
    const spot = this.d.graph.nearestSpot(p.world.x, p.world.z, 80);
    if (!spot) { p.model.root.removeFromParent(); p.model.dispose(); return; } // no road near: he is gone
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const w: Walker = { p, line: spot.line, j: dir > 0 ? spot.i + 1 : spot.i, dir, side, cx: spot.x, cz: spot.z, off: spot.line.halfWidth + 1.3, pause: 0, pauseIn: 8 + Math.random() * 20, deadT: 0, panic: panic ? 6 + Math.random() * 4 : 0 };
    this.place(w, dir * spot.dx, dir * spot.dz);
    p.task = 'sidewalk';
    p.vehicle = null;
    p.model.setSeated(false);
    if (!p.model.root.parent) this.d.scene.add(p.model.root);
    this.walkers.push(w);
    this.onFoot.push(p);
  }

  /** Body position = centre-line point + `off` to the walker's side; heading along the walking direction. */
  private place(w: Walker, dx: number, dz: number): void {
    const l = Math.hypot(dx, dz) || 1;
    const nx = dz / l * w.side, nz = -dx / l * w.side;
    w.p.world.x = w.cx + nx * w.off;
    w.p.world.z = w.cz + nz * w.off;
    w.p.heading = Math.atan2(dx, dz);
  }

  private walk(w: Walker, dt: number): void {
    const p = w.p, L = w.line;
    if (w.panic > 0) { w.panic -= dt; w.pause = 0; }
    const run = w.panic > 0;
    if (w.pause > 0) {
      w.pause -= dt;
      p.speed = 0; p.mode = 'idle';
      return;
    }
    w.pauseIn -= dt;
    if (w.pauseIn <= 0) { w.pause = 3 + Math.random() * 5; w.pauseIn = 15 + Math.random() * 30; }
    const pace = run ? Config.people.run : p.pace;
    let step = pace * dt;
    for (let n = 0; n < 4 && step > 0; n++) {
      const vx = L.xs[w.j], vz = L.zs[w.j];
      const d = Math.hypot(vx - w.cx, vz - w.cz);
      if (d > step) {
        const k = step / d;
        const dx = vx - w.cx, dz = vz - w.cz;
        w.cx += dx * k; w.cz += dz * k;
        this.place(w, dx, dz);
        step = 0;
      } else {
        w.cx = vx; w.cz = vz;
        step -= d;
        if (!this.turn(w)) { p.speed = 0; p.mode = 'idle'; return; }
        if (w.line !== L) return; // took another road: carry on next frame
      }
    }
    p.speed = pace; p.mode = run ? 'run' : 'walk';
  }

  /** At a vertex: carry on, or turn onto a road that joins here (never straight back, never onto a bridge). False = end of the road. */
  private turn(w: Walker): boolean {
    const L = w.line, vx = L.xs[w.j], vz = L.zs[w.j];
    const pj = w.j - w.dir;
    const hx = vx - L.xs[pj], hz = vz - L.zs[pj], hl = Math.hypot(hx, hz) || 1;
    const nj = w.j + w.dir;
    const atEnd = nj < 0 || nj >= L.xs.length;
    const joins = this.d.graph.joins(vx, vz, L, 3.5, this.joinBuf);
    if (joins.length && (atEnd || Math.random() < 0.45)) {
      const v = joins[Math.floor(Math.random() * joins.length)];
      if (!v.line.bridge) {
        const opts: (1 | -1)[] = [];
        for (const dd of [1, -1] as const) {
          const k = v.i + dd;
          if (k < 0 || k >= v.line.xs.length) continue;
          const ox = v.line.xs[k] - v.line.xs[v.i], oz = v.line.zs[k] - v.line.zs[v.i];
          if ((ox * hx + oz * hz) / ((Math.hypot(ox, oz) || 1) * hl) > -0.35) opts.push(dd);
        }
        if (opts.length) {
          w.line = v.line; w.dir = opts[Math.floor(Math.random() * opts.length)]; w.j = v.i + w.dir;
          w.off = v.line.halfWidth + 1.3;
          return true;
        }
      }
    }
    if (atEnd) {
      if (L.bridge) return false;
      w.dir = (w.dir > 0 ? -1 : 1); // dead end: turn round
      w.j = w.j + w.dir;
      return w.j >= 0 && w.j < L.xs.length;
    }
    w.j = nj;
    return true;
  }

  /** A moving vehicle that touches a person knocks him down. */
  private hitByVehicle(w: Walker): void {
    for (const v of this.d.vehicles.vehicles) {
      if (Math.abs(v.forwardSpeed) < 4 || !v.enabled) continue;
      v.physWorld(this.tmp);
      const dx = w.p.world.x - this.tmp.x, dz = w.p.world.z - this.tmp.z;
      const r = v.spec.half.z + 1;
      if (dx * dx + dz * dz > r * r) continue; // cheap circle test first
      v.forwardVector(this.tmpF);
      const along = dx * this.tmpF.x + dz * this.tmpF.z, lat = dx * this.tmpF.z - dz * this.tmpF.x;
      if (Math.abs(along) < v.spec.half.z + 0.35 && Math.abs(lat) < v.spec.half.x + 0.35 && Math.abs(this.tmp.y - w.p.world.y) < 3) { this.kill(w); return; }
    }
  }

  private kill(w: Walker): void {
    w.p.health = 0;
    w.p.task = 'dead';
    w.p.mode = 'idle';
    w.p.speed = 0;
    w.p.model.setDead(true);
  }

  private remove(i: number): void {
    const w = this.walkers[i];
    this.walkers.splice(i, 1);
    const k = this.onFoot.indexOf(w.p);
    if (k >= 0) this.onFoot.splice(k, 1);
    w.p.model.root.removeFromParent();
    w.p.model.dispose();
  }

  dispose(): void {
    for (let i = this.walkers.length - 1; i >= 0; i--) this.remove(i);
  }
}
