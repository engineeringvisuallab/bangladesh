/**
 * Headless streaming test (no browser): drives a camera through the test area and checks the chunk system.
 * Run: npx tsx scripts/stream-test.ts
 */
import * as THREE from 'three';
import { EventBus, type EngineEvents } from '../src/core/EventBus';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { WorldManager } from '../src/world/WorldManager';
import { Config } from '../src/core/Config';
import { chunkName, insidePlayable } from '../src/world/WorldGrid';
import { BdMap, setBdMap, type BdMeta } from '../src/terrain/BdMap';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

// Bangladesh map rasters (public/data) - the same files the browser loads
const dataDir = new URL('../public/data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('bd_meta.json', dataDir), 'utf8')) as BdMeta;
setBdMap(new BdMap(meta, PNG.sync.read(readFileSync(new URL('bd_a.png', dataDir))).data, PNG.sync.read(readFileSync(new URL('bd_b.png', dataDir))).data));

const bus = new EventBus<EngineEvents>();
const physics = await PhysicsWorld.create(bus);
const sky = { uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() } };
const scene = new THREE.Scene();
const world = new WorldManager(scene, bus, physics, sky);
const cam = new THREE.PerspectiveCamera();
cam.position.set(0, 12, 0);

let fail = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { fail++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const loaded = new Set<string>();
let dupLoads = 0;
bus.on('chunk:loaded', (e) => { loaded.add(e.key); });
bus.on('chunk:unloaded', (e) => { loaded.delete(e.key); });

let t = 0;
const step = (dt: number): void => { t += dt; world.update(dt, t, cam, true); };
const drive = (vx: number, vz: number, seconds: number): void => {
  for (let i = 0; i < seconds * 60; i++) { cam.position.x += vx / 60; cam.position.z += vz / 60; step(1 / 60); }
};

// 1. standing still: the area around the start loads
for (let i = 0; i < 600; i++) step(1 / 60);
const s0 = world.stats;
console.log('start', s0);
check(world.readyChunks === 9, `9 chunks around the start are built (${world.readyChunks})`);
const maxActive = (2 * Math.ceil(1000 / Config.world.chunkSize * 1.12) + 2) ** 2;
check(s0.active > 9 && s0.active <= maxActive, `active chunks bounded (${s0.active} <= ${maxActive})`);

// 2. drive north / south at 150 km/h for 3 minutes, then turn quickly
let peak = 0, gaps = 0;
const sampleAhead = (): void => {
  const s = world.stats;
  peak = Math.max(peak, s.active);
  // the chunk under the camera must always exist (no holes)
  if (!loaded.has(`${Math.floor(world.playerWorld.x / 500)},${Math.floor(world.playerWorld.z / 500)}`)) gaps++;
};
for (let leg = 0; leg < 3; leg++) {
  const dir = leg % 2 === 0 ? -1 : 1;
  for (let i = 0; i < 60 * 60; i++) { cam.position.z += dir * (150 / 3.6) / 60; cam.position.x = 0; step(1 / 60); if (i % 30 === 0) sampleAhead(); }
}
console.log('after driving', world.stats);
check(gaps === 0, `no missing chunk under the camera while driving at 150 km/h (gaps ${gaps})`);
check(peak <= maxActive, `peak active chunks ${peak} <= ${maxActive}`);
const s1 = world.stats;
check(s1.builtTotal > 30 && s1.disposedTotal > 20, `chunks were built (${s1.builtTotal}) and disposed (${s1.disposedTotal})`);
check(loaded.size === s1.active, `event bookkeeping equals active (${loaded.size} vs ${s1.active})`);

// 3. rapid direction changes at a chunk border
for (let i = 0; i < 600; i++) { cam.position.x += (i % 40 < 20 ? 1 : -1) * 30 / 60; cam.position.z += (i % 70 < 35 ? 1 : -1) * 30 / 60; step(1 / 60); }
check(world.stats.active <= maxActive, `chunk count stays bounded after zig-zag (${world.stats.active})`);
check(world.stats.queued < 12, `queue drains (${world.stats.queued})`);

// 4. ground colliders exist under the player, and the physics ground matches the terrain function
const { cx, cz } = world.playerChunk;
check(world.terrainPhysics.hasColliderAt(world.playerWorld.x, world.playerWorld.z), `ground collider under the camera (chunk ${chunkName(cx, cz)})`);

// 5. memory: geometries stay bounded over a long drive
const geos0 = world.stats.loadedGeometries;
for (let i = 0; i < 60 * 240; i++) { cam.position.z += (60 / 3.6) / 60 * (Math.floor(i / 3600) % 2 ? 1 : -1); step(1 / 60); }
const geos1 = world.stats.loadedGeometries;
check(geos1 <= geos0 * 1.8 + 10, `geometry count bounded over a long drive (${geos0} -> ${geos1})`);

// 6. terrain continuity: heights agree across a chunk seam; river exists; road is flat
const T = world.terrain;
let maxJump = 0;
for (let z = -400; z < 400; z += 7) for (const x of [499.9, 500.1]) maxJump = Math.max(maxJump, Math.abs(T.heightAt(x, z) - T.heightAt(x + (x < 500 ? 0.2 : -0.2), z)));
check(maxJump < 0.2, `no height jump across the chunk seam x=500 (max ${maxJump.toFixed(3)} m)`);
const s = T.makeSample();
// rivers: some water within 4 km of Khulna (the Rupsha / Bhairab side)
let riverHit = 0;
for (let z = -4000; z <= 4000; z += 100) for (let x = -4000; x <= 4000; x += 100) { T.sample(x, z, s); if (!Number.isNaN(s.water) && s.water > 0.05) riverHit++; }
check(riverHit > 20, `river water found near Khulna (${riverHit} sample points)`);
// sea: south of Khulna the coast is reached and the sea floor is under the water level 0
let seaHit = false;
for (let z = 60000; z <= 200000 && !seaHit; z += 500) { T.sample(0, z, s); if (s.h < -1 && s.water === 0) seaHit = true; }
check(seaHit, 'sea (level 0, floor below -1 m) found south of Khulna');
// hills: Bandarban side is high, the delta stays low, Dhaka region is a plain
T.sample(272334, 96492, s); const bandarban = s.h;
check(bandarban > 100, `hills near Bandarban (${bandarban.toFixed(0)} m)`);
T.sample(91034, -106065, s);
check(s.h < 30 && s.h > 1, `Dhaka area is a plain (${s.h.toFixed(1)} m)`);
check(insidePlayable(0, 0) && insidePlayable(91034, -106065) && !insidePlayable(-154078, -133740), 'playable: Khulna and Dhaka inside, India outside');

// 7. physics: a ball dropped at an off-centre spot comes to rest ON the terrain (checks the heightfield orientation)
{
  const R = physics.RAPIER;
  const o = world.origin.origin;
  // teleport the camera onto the flat plain near the start (the river banks are steep: a ball would roll down them)
  cam.position.set(100 - o.x, 12, 300 - o.z); // Khulna plain
  for (let i = 0; i < 400; i++) step(1 / 60);
  for (const [wx, wz] of [[137, 311], [17, 360]]) {
    const gy = T.heightAt(wx, wz);
    const body = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(wx - o.x, gy + 3, wz - o.z));
    physics.world.createCollider(R.ColliderDesc.ball(0.3), body);
    for (let i = 0; i < 240; i++) { world.terrainPhysics.update(1 / 60, wx, wz); physics.step(); }
    const y = body.translation().y;
    check(Math.abs(y - 0.3 - gy) < 0.35, `ball rests on the terrain at (${wx.toFixed(0)}, ${wz.toFixed(0)}): y ${y.toFixed(2)} vs ground ${gy.toFixed(2)}`);
  }
}

world.dispose();
console.log(fail === 0 ? '\nALL PASSED' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
