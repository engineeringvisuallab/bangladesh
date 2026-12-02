import * as THREE from 'three';
import type { OrbitCamera } from '../camera/OrbitCamera';
import type { Player } from '../characters';
import { Config } from '../core/Config';
import type { InputManager } from '../input/InputManager';
import { PhysicsConfig } from '../physics/PhysicsConfig';
import type { TerrainPhysics } from '../terrain';
import type { HUD } from '../ui/HUD';
import type { VehicleHUD } from '../ui/VehicleHUD';
import type { VehicleFx } from './VehicleFx';
import { Vehicle, type DriveInput, type Driver, type VehicleDeps } from './Vehicle';
import type { VehicleSpec } from './VehicleSpec';
import { VehicleAudio } from './VehicleAudio';
import type { AIDriver } from '../traffic/AIDriver';
import type { Person } from '../people/Person';

export interface VehicleManagerDeps {
  vehicle: VehicleDeps;
  terrainPhysics: TerrainPhysics;
  input: InputManager;
  player: Player;
  orbit: OrbitCamera;
  hud: HUD;
  vehicleHud: VehicleHUD;
  toast?: (text: string) => void;
  /** World position -> screen pixels (null if behind the camera). */
  project: (world: THREE.Vector3) => { x: number; y: number } | null;
}

/**
 * Bangladesh vehicle manager (lean version of the EVCity one: no fuel stations, gold, tankers, people or tanks yet; those return as separate steps).
 * Owns all vehicles: spawning, freezing the ones far from the player (no ground collider there), getting in / out (F),
 * mapping the keyboard to driving input, and the driving HUD.
 */
export class VehicleManager {
  readonly vehicles: Vehicle[] = [];
  driver: Vehicle | null = null;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private tmp3 = new THREE.Vector3();
  private drive: DriveInput = { throttle: false, brake: false, steer: 0, handbrake: false };
  private coastInput: DriveInput = { throttle: false, brake: false, steer: 0, handbrake: false };
  private byHandle = new Map<number, Vehicle>();
  private summoned: Vehicle[] = [];
  private boarding: { v: Vehicle; t: number } | null = null;
  private audio = new VehicleAudio();

  /** Set by the Engine: takes a person who was thrown out / pulled out of a vehicle (he is standing at `p.world`) and lets him run away. Without it the person is just removed. */
  onEject: ((p: Person, panic: boolean) => void) | null = null;

  constructor(private d: VehicleManagerDeps) {}

  setMuted(m: boolean): void { this.audio.setMuted(m); }
  setFx(fx: VehicleFx): void { this.d.vehicle.fx = fx; }
  byCollider(handle: number): Vehicle | null { return this.byHandle.get(handle) ?? null; }

  /** Height of a bridge deck / structure under (x, z), or null = ground. Filled in by the road / bridge step. */
  deckHeight(_x: number, _z: number, _footY: number): number | null { return null; }

  /** Where a person standing at (x, z) stands: the ground or the water surface. */
  standY(_v: Vehicle, x: number, z: number): number {
    const ter = this.d.vehicle.terrain;
    const s = ter.makeSample();
    ter.sample(x, z, s);
    return Number.isNaN(s.water) ? s.h : Math.max(s.h, s.water);
  }

  /** A parked, driverless vehicle (stays until removed). The player gets in with F. */
  summon(spec: VehicleSpec, x: number, z: number, yaw: number, deckY?: number): Vehicle {
    const y = Math.max(this.d.vehicle.terrain.heightAt(x, z), deckY ?? -Infinity) + 1.4;
    const v = new Vehicle(this.d.vehicle, spec, this.tmp3.set(x, y, z), yaw);
    v.persistent = true;
    this.vehicles.push(v);
    this.byHandle.set(v.collider.handle, v);
    this.summoned.push(v);
    while (this.summoned.length > 8) {
      const old = this.summoned.shift()!;
      if (old !== this.driver && !old.occupied) this.remove(old);
    }
    return v;
  }

  spawn(spec: VehicleSpec, world: THREE.Vector3, yaw: number, driver: Driver, body?: number): Vehicle {
    const s = body === undefined ? spec : { ...spec, look: { ...spec.look, body } };
    const v = new Vehicle(this.d.vehicle, s, world, yaw);
    v.seatDriver(driver);
    this.vehicles.push(v);
    this.byHandle.set(v.collider.handle, v);
    return v;
  }

  /** AI traffic car (Step 2a): driven by `brain`, no person inside (people come in a later step). Not persistent: TrafficManager removes it. */
  spawnAI(spec: VehicleSpec, world: THREE.Vector3, yaw: number, brain: AIDriver, body?: number): Vehicle {
    const s = body === undefined ? spec : { ...spec, look: { ...spec.look, body } };
    const v = new Vehicle(this.d.vehicle, s, world, yaw);
    v.ai = brain;
    this.vehicles.push(v);
    this.byHandle.set(v.collider.handle, v);
    return v;
  }

  remove(v: Vehicle): Driver | null {
    const i = this.vehicles.indexOf(v);
    if (i < 0 || v === this.driver) return null;
    const who = v.removeDriver();
    this.vehicles.splice(i, 1);
    this.byHandle.delete(v.collider.handle);
    v.dispose();
    return who;
  }

  /** 60 Hz, before the physics step. */
  fixedUpdate(dt: number): void {
    const k = (c: string): boolean => this.d.input.isDown(c);
    this.drive.throttle = k('KeyW');
    this.drive.brake = k('KeyS');
    this.drive.steer = (k('KeyA') ? 1 : 0) - (k('KeyD') ? 1 : 0);
    const td = this.d.input.touchDrive;
    if (td.active && this.driver) {
      if (td.steerAxis !== 0) this.drive.steer = -td.steerAxis;
      if (td.brake) { this.drive.brake = true; this.drive.throttle = false; }
      else if (td.gas) this.drive.throttle = true;
      else if (td.easy && this.driver.forwardSpeed < td.cruiseMps) this.drive.throttle = true;
    }
    this.drive.handbrake = k('Space');
    this.drive.up = this.drive.handbrake;
    this.drive.down = k('KeyX');
    this.drive.boost = k('ShiftLeft') || k('ShiftRight');
    this.drive.slow = k('ControlLeft') || k('ControlRight');
    for (const v of this.vehicles) v.fixedUpdate(dt, v.tourInput ?? (v === this.driver ? this.drive : v.ai ? v.ai.input : v.coast ? this.coastInput : null));
  }

  afterStep(): void {
    for (const v of this.vehicles) v.afterStep();
  }

  /** Key presses (once per frame). F = get in / out, E / Q = gear up / down, G = auto / manual, I = engine curve, R = flip upright, H = horn. */
  handleKeys(): void {
    const inp = this.d.input;
    if (inp.wasPressed('KeyF')) {
      if (this.driver) this.exit();
      else {
        const near = this.nearest(4);
        if (near && this.canBoard(near) && !this.boarding) {
          if (near.hasDoor()) {
            near.openDoor(0.9);
            this.boarding = { v: near, t: 0.35 };
          } else this.enter(near);
        }
      }
    }
    const v = this.driver;
    if (!v) return;
    if (inp.wasPressed('KeyE')) v.powertrain.requestShift(1);
    if (inp.wasPressed('KeyQ')) v.powertrain.requestShift(-1);
    if (inp.wasPressed('KeyG')) v.powertrain.auto = !v.powertrain.auto;
    if (inp.wasPressed('KeyI')) this.d.vehicleHud.toggleCurve();
    if (inp.wasPressed('KeyR')) v.reset();
    if (v.spec.amphibious) {
      // Suprim: N flight mode on / off, C dive / surface, T float on the water
      const say = (msg: string | null): void => { if (msg) this.d.toast?.(msg); };
      if (inp.wasPressed('KeyN')) say(v.toggleFlight());
      if (inp.wasPressed('KeyC')) say(v.toggleDive());
      if (inp.wasPressed('KeyT')) say(v.requestFloat());
    }
  }

  /** Every frame. `focus` = world position of the camera / player (decides which vehicles are simulated). */
  update(alpha: number, focus: THREE.Vector3, dt = 1 / 60): void {
    if (this.boarding) {
      this.boarding.t -= dt;
      if (this.boarding.t <= 0) {
        const v = this.boarding.v;
        this.boarding = null;
        if (!this.driver && this.vehicles.includes(v) && v.state !== 'wrecked' && this.canBoard(v)) this.enter(v);
      }
    }
    for (const v of [...this.vehicles]) {
      if (v.enabled) {
        v.tick(dt);
        this.handleEvents(v);
      } else v.tickOffline(dt);
    }
    for (const v of this.vehicles) {
      v.getWorldPosition(this.tmp);
      const dist = Math.hypot(this.tmp.x - focus.x, this.tmp.z - focus.z);
      const near = dist < PhysicsConfig.activeRadius * 0.9 && this.d.terrainPhysics.hasColliderAt(this.tmp.x, this.tmp.z);
      if (v.occupied || near) v.setEnabled(true);
      else if (dist > PhysicsConfig.activeRadius * 1.1) v.setEnabled(false);
      v.update(alpha, dist);
    }
    this.audio.update(dt, this.vehicles, this.driver, focus, this.d.project, this.d.input.isDown('KeyH'));

    const hud = this.d.hud;
    if (this.driver) {
      hud.hideMarker();
      this.d.vehicleHud.update(this.driver.telemetry(), this.driver.spec);
      if (this.driver.modeMsg) {
        this.d.toast?.(this.driver.modeMsg);
        this.driver.modeMsg = null;
      }
    } else {
      const near = this.d.player.active && this.d.player.ready && !this.d.player.inVehicle ? this.nearest(4) : null;
      if (near) {
        near.getWorldPosition(this.tmp);
        this.tmp.y += 2.4;
        hud.setMarker(this.d.project(this.tmp), 'car');
      } else hud.hideMarker();
    }
  }

  nearest(maxDist: number): Vehicle | null {
    this.d.player.getWorldPosition(this.tmp2);
    let best: Vehicle | null = null;
    let bd = maxDist;
    for (const v of this.vehicles) {
      if (v.state === 'wrecked') continue;
      v.getWorldPosition(this.tmp);
      const dd = Math.hypot(this.tmp.x - this.tmp2.x, this.tmp.z - this.tmp2.z);
      if (dd < bd) { bd = dd; best = v; }
    }
    return best;
  }

  /** Everybody except the player gets out beside the doors (left side first, the rest on the right) and runs off. */
  ejectPeople(v: Vehicle, panic = true): void {
    const people = v.ejectPeople();
    if (!people.length) return;
    v.physWorld(this.tmp3);
    v.forwardVector(this.tmp2);
    const cx = this.tmp3.x, cz = this.tmp3.z, fx = this.tmp2.x, fz = this.tmp2.z;
    const o = v.spec.half.x + 1.0;
    people.forEach((p, i) => {
      // the driver's door is on the -x side of the body (door = body position - left * o, see doorPosition); passengers alternate, extra ones step along the car
      const sd = i % 2 === 0 ? 1 : -1;
      const along = i < 2 ? 0 : (Math.floor(i / 2)) * 0.9 * (i % 4 < 2 ? 1 : -1);
      p.world.set(cx - fz * o * sd + fx * along, 0, cz + fx * o * sd + fz * along);
      p.world.y = this.standY(v, p.world.x, p.world.z);
      p.heading = Math.atan2(-sd * fz, sd * fx); // facing away from the car
      p.task = 'idle'; p.mode = 'idle'; p.speed = 0;
      if (this.onEject) this.onEject(p, panic);
      else { p.model.root.removeFromParent(); p.model.dispose(); }
    });
  }

  /** A moving AI car can be taken at walking pace of a slow city car; parked / player cars must be (almost) stopped. */
  private canBoard(v: Vehicle): boolean {
    return Math.abs(v.forwardSpeed) < (v.ai ? 7 : 2.5);
  }

  enter(v: Vehicle): void {
    this.ejectPeople(v, true); // the driver (and passengers) of an AI car are pulled out first
    v.removeDriver();
    v.seatDriver('player');
    v.ai = null;
    v.coast = false;
    this.driver = v;
    v.occupied = true;
    v.setEnabled(true);
    this.d.player.setInVehicle(true);
    const cam = v.spec.camera ?? { dist: 9, min: 5, max: 28 };
    this.d.orbit.setTarget(v, cam.dist, cam.min, cam.max);
    this.d.vehicleHud.show();
  }

  private exit(): void {
    const v = this.driver!;
    if (Math.abs(v.telemetry().speed) > 3) return; // only when (almost) stopped
    v.openDoor(1.1);
    this.leave(v);
  }

  private leave(v: Vehicle): void {
    v.doorPosition(this.tmp);
    this.tmp.y = this.standY(v, this.tmp.x, this.tmp.z) + Config.player.height / 2 + 0.3;
    this.driver = null;
    v.removeDriver();
    v.abandonedFor = 0;
    v.occupied = false;
    this.d.player.setInVehicle(false);
    this.d.player.teleportTo(this.tmp);
    this.d.orbit.setTarget(this.d.player, Config.orbit.distance, Config.orbit.minDistance, Config.orbit.maxDistance);
    this.d.vehicleHud.hide();
  }

  private forceExit(v: Vehicle): void {
    if (this.driver === v) this.leave(v);
  }

  private handleEvents(v: Vehicle): void {
    while (v.events.length) {
      const ev = v.events.shift()!;
      if (ev.type === 'explode') {
        v.physWorld(this.tmp3);
        if (v.driver === 'player') this.forceExit(v);
        this.ejectPeople(v, true);
        this.d.vehicle.fx?.explode(this.tmp3, Math.max(4.5, v.spec.half.z * 1.5), v.spec.mass > 5000 ? 110 : 70, ev.byPlayer, v);
      } else if (ev.type === 'totaled' || ev.type === 'fall') {
        if (v.driver === 'player') this.forceExit(v);
        this.ejectPeople(v, true); // people get out of a wrecked / burning / fallen vehicle
        v.ai = null;
      }
    }
  }

  dispose(): void {
    for (const v of this.vehicles) v.dispose();
    this.vehicles.length = 0;
  }
}
