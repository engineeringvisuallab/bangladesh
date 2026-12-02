import * as THREE from 'three';
import { Config } from '../core/Config';
import type { RailFile } from '../rail/RailLines';
import { RailNet, pointAt, type TrackPath } from './TrainPath';
import { TrainHorn } from './TrainHorn';

export interface TrainDeps {
  /** The rail data (RailLines.file). */
  file: RailFile;
  /** World root of the game (positions are WORLD metres, the root carries the floating origin). */
  root: THREE.Object3D;
  /** Ground height, or the water level over a river (the same function the track ribbon uses). */
  groundAt: (x: number, z: number) => number;
}

const CAR_LEN = 20, PITCH = 20.5, BOGIE = 7;
const RAIL_TOP = 0.12;
const tmpA = { x: 0, z: 0 }, tmpB = { x: 0, z: 0 };

/** Dark green + yellow locomotive, green + cream coaches (Bangladesh Railway look, prototype boxes). The nose points to +Z. */
function buildCar(loco: boolean): THREE.Group {
  const g = new THREE.Group();
  const mat = (c: number, emissive = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.15, emissive, emissiveIntensity: emissive ? 1.2 : 0 });
  const box = (w: number, h: number, l: number, m: THREE.Material, y: number, z = 0): void => {
    const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
    me.position.set(0, y, z);
    me.castShadow = true;
    g.add(me);
  };
  const body = mat(loco ? 0x1d5c3a : 0x2f7f55), dark = mat(0x16181b), roof = mat(loco ? 0x2a2d30 : 0xb9c0c4), band = mat(loco ? 0xe2b82d : 0xe9e2c8);
  box(2.9, 2.9, CAR_LEN - 1, body, 2.15);
  box(2.8, 0.55, CAR_LEN - 3, dark, 0.45);
  box(2.7, 0.28, CAR_LEN - 1.4, roof, 3.74);
  box(2.93, 0.28, CAR_LEN - 1.2, band, 1.45);
  if (loco) {
    box(2.93, 0.9, 7, dark, 2.75, 4.5);
    box(2.4, 1.0, 0.12, dark, 2.85, CAR_LEN / 2 - 0.45);
    box(2.95, 0.7, 0.2, band, 1.15, CAR_LEN / 2 - 0.5);
    box(0.5, 0.35, 0.15, mat(0xfff2b0, 0xffe9a0), 1.7, CAR_LEN / 2 - 0.4);
  } else {
    box(2.94, 0.95, CAR_LEN - 3, dark, 2.75);
  }
  for (const z of [-BOGIE, BOGIE]) box(2.4, 0.55, 3.2, dark, 0.38, z);
  return g;
}

/**
 * PROTOTYPE TRAIN: one train runs up and down a long piece of real track near the player (locomotive at both ends, coaches between),
 * follows curves bogie by bogie, brakes for the track end, waits, then goes back. Blows the Bangladesh horn now and then
 * (and when it comes close to the player). No collision with cars / people, no stations, no signals yet.
 */
export class TrainManager {
  private net: RailNet;
  private horn = new TrainHorn();
  private group = new THREE.Group();
  private cars: THREE.Group[] = [];
  private path: TrackPath | null = null;
  /** Distance (along the path) of the train's rear end, speed (m/s, >= 0) and travel direction along the path. */
  private a = 0;
  private v = 0;
  private dir: 1 | -1 = 1;
  private wait = 0;
  private respawnIn = 2;
  private hornIn = 6;
  private approached = false;
  private trainLen: number;
  /** World position of the front car. */
  readonly head = new THREE.Vector3();

  constructor(private d: TrainDeps) {
    this.net = new RailNet(d.file);
    const n = Math.max(3, Config.trains.cars);
    this.trainLen = n * PITCH;
    for (let i = 0; i < n; i++) {
      const c = buildCar(i === 0 || i === n - 1);
      c.userData.flip = i === 0; // the rear locomotive faces backwards
      this.cars.push(c);
      this.group.add(c);
    }
    this.group.visible = false;
    d.root.add(this.group);
  }

  get running(): boolean { return this.path !== null; }
  setMuted(m: boolean): void { this.horn.setMuted(m); }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
  }

  /** Every frame. `focus` = player world position. */
  update(dt: number, focus: THREE.Vector3): void {
    const T = Config.trains;
    if (!this.path) {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) { this.respawnIn = 4; this.spawn(focus); }
      return;
    }
    const p = this.path;
    // ---- motion: accelerate to cruise, brake for the end of the track, wait, turn round ----
    const toEnd = this.dir > 0 ? p.len - (this.a + this.trainLen) : this.a;
    if (this.wait > 0) {
      this.wait -= dt;
      this.v = 0;
      if (this.wait <= 0) this.dir = this.dir > 0 ? -1 : 1;
    } else {
      const vmax = Math.min(T.speed, Math.sqrt(2 * 0.7 * Math.max(0, toEnd - 6)));
      this.v += Math.sign(vmax - this.v) * Math.min(Math.abs(vmax - this.v), (vmax > this.v ? 0.6 : 1.2) * dt);
      this.a += this.dir * this.v * dt;
      if (toEnd < 8 && this.v < 0.4) { this.wait = 10; this.v = 0; this.a = this.dir > 0 ? p.len - this.trainLen - 6 : 6; }
    }

    // ---- cars: each one sits between its two bogie points ----
    const gh = this.d.groundAt;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const flip = !!c.userData.flip;
      const centre = this.a + i * PITCH + CAR_LEN / 2;
      pointAt(p, centre + BOGIE, tmpA);
      pointAt(p, centre - BOGIE, tmpB);
      const ya = gh(tmpA.x, tmpA.z), yb = gh(tmpB.x, tmpB.z);
      c.position.set((tmpA.x + tmpB.x) / 2, (ya + yb) / 2 + RAIL_TOP, (tmpA.z + tmpB.z) / 2);
      c.rotation.order = 'YXZ';
      c.rotation.y = Math.atan2(tmpA.x - tmpB.x, tmpA.z - tmpB.z) + (flip ? Math.PI : 0);
      c.rotation.x = -Math.atan2(ya - yb, 2 * BOGIE) * (flip ? -1 : 1);
    }
    const front = this.dir > 0 ? this.cars[this.cars.length - 1] : this.cars[0];
    this.head.copy(front.position);

    // ---- distance to the player: horn volume and timing, far away = remove (a new one starts near the player later) ----
    const dist = Math.hypot(this.head.x - focus.x, this.head.z - focus.z);
    this.group.visible = dist < T.range;
    this.horn.setDistance(dist);
    this.hornIn -= dt;
    if (dist < 350 && !this.approached) { this.approached = true; this.hornIn = Math.min(this.hornIn, 0.5); }
    if (dist > 600) this.approached = false;
    if (this.hornIn <= 0) {
      if (dist < T.range) this.horn.play();
      this.hornIn = T.hornMin + Math.random() * (T.hornMax - T.hornMin);
    }
    if (dist > T.range * 1.6) { this.path = null; this.group.visible = false; this.respawnIn = 3; }
  }

  /** Puts the train on a long track near the player (tries a few spots; none = no rail within reach). */
  private spawn(focus: THREE.Vector3): void {
    const T = Config.trains;
    for (let n = 0; n < 6; n++) {
      const v = this.net.randomVertex(focus.x, focus.z, 150, T.range * 0.8);
      if (!v) continue;
      const { path, at } = this.net.buildPath(v.l, v.i, 6000);
      if (path.len < this.trainLen + 300) continue; // too short a piece of track
      this.path = path;
      this.dir = Math.random() < 0.5 ? 1 : -1;
      this.a = Math.max(0, Math.min(path.len - this.trainLen, at - this.trainLen / 2));
      this.v = T.speed * 0.8; // already rolling when it appears
      this.wait = 0;
      this.hornIn = 3 + Math.random() * 8;
      this.approached = false;
      return;
    }
  }
}
