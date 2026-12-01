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
import { BdMap, setBdMap, getBdMap, type BdMeta } from '../src/terrain/BdMap';
import { holeFragment } from '../src/water/HorizonSea';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { BdRegions, getBdDistricts, setBdFinerRegions, setBdRegions, type RegionFile } from '../src/terrain/BdRegions';
import { gameToLatLon, setGeoOrigin } from '../src/geo/GameGeo';
import { CoordHud } from '../src/ui/CoordHud';
import { RoadLines, setBdRoadLines, type RoadLineFile } from '../src/roads/RoadLines';
import { MiniMap } from '../src/ui/MiniMap';
import { BridgePhysics } from '../src/roads/BridgePhysics';
import { GrassAssets, GrassManager, GrassPlacer, GrassTileSource } from '../src/vegetation';
import { GRASS_STRIDE } from '../src/vegetation/TreeTypes';
import { GodRays } from '../src/water/GodRays';
import { SeabedDecor } from '../src/water/SeabedDecor';
import { SplashRings } from '../src/water/SplashRings';
import { WaterParticles } from '../src/water/WaterParticles';
import { GROUND_FRAG_COLOR, GROUND_FRAG_HEADER } from '../src/terrain/GroundMaterial';

Config.roads.testRoads = true; // the Step 2a / 2b tests below use the 7 hand-written Khulna roads (off in the game since Step 2g)

// Bangladesh map rasters (public/data) - the same files the browser loads
const dataDir = new URL('../public/data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('bd_meta.json', dataDir), 'utf8')) as BdMeta;
setBdMap(new BdMap(meta, PNG.sync.read(readFileSync(new URL('bd_a.png', dataDir))).data, PNG.sync.read(readFileSync(new URL('bd_b.png', dataDir))).data));

setGeoOrigin(meta.originUtm46N);
const region = (file: string): BdRegions => new BdRegions(JSON.parse(readFileSync(new URL(file, dataDir), 'utf8')) as RegionFile);
setBdRegions(region('bd_regions.json'), region('bd_districts.json'));
setBdFinerRegions(region('bd_thanas.json'), region('bd_unions.json'));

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
const roadChunk = world.root.getObjectByName(chunkName(0, 0));
check(!!roadChunk && roadChunk.children.length >= 2, `road mesh is in the chunk at the start (${roadChunk ? roadChunk.children.length : 0} children)`);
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
// flat road: level along its length, asphalt in the middle, no water on it, ground beside it is not road
let roadMin = 1e9, roadMax = -1e9, roadWet = 0;
for (let z = -2000; z <= 2000; z += 10) { T.sample(24, z, s); roadMin = Math.min(roadMin, s.h - T.plainAt(z)); roadMax = Math.max(roadMax, s.h - T.plainAt(z)); if (!Number.isNaN(s.water)) roadWet++; }
check(roadWet === 0 && roadMax - roadMin < 0.01, `road is flat (${roadMin.toFixed(3)}..${roadMax.toFixed(3)} m above the plain) and dry`);
check(T.surfaceAt(24, 300) === 1 && T.surfaceAt(24 + 9, 300) === 2 && T.surfaceAt(24 + 40, 300) === 0, 'surface: asphalt on the road, gravel on the shoulder, ground beyond');
// Step 2b: every road of the list is flat (same height above the plain) and dry along the centre and both gravel edges
{
  let worstFlat = 0, wet = 0, pts = 0;
  for (const d of Config.roads.list) {
    for (let k = 0; k + 1 < d.pts.length; k++) {
      const [ax, az] = d.pts[k], [bx, bz] = d.pts[k + 1];
      const L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let u = 0; u <= L; u += 10) for (const off of [0, d.halfWidth + d.shoulder, -(d.halfWidth + d.shoulder)]) {
        const x = ax + (bx - ax) * u / L + nx * off, z = az + (bz - az) * u / L + nz * off;
        T.sample(x, z, s); pts++;
        if (!Number.isNaN(s.water)) wet++;
        if (off === 0) worstFlat = Math.max(worstFlat, Math.abs(s.h - T.plainAt(z) - Config.roads.lift));
      }
    }
  }
  check(wet === 0 && worstFlat < 0.01, `all ${Config.roads.list.length} roads are flat (max error ${worstFlat.toFixed(3)} m) and dry (${pts} sample points)`);
  // crossing (24, 0): asphalt in all four arms, and no centre dash inside the crossing
  check([[24, 0], [24 + 100, 0], [24 - 100, 0], [24, 100], [24, -100]].every(([x, z]) => T.surfaceAt(x, z) === 1), 'crossing x=24 / z=0: asphalt in all four arms');
  const cg = T.roads.buildChunk(-500, -500, 1000, (x, z) => T.heightAt(x, z))!;
  const dp = cg.dash.getAttribute('position');
  let dashInX = 0;
  for (let i = 0; i < dp.count; i++) { const dx = dp.getX(i) - 500 - 24, dz = dp.getZ(i) - 500 - 0; if (Math.abs(dx) < 7 && Math.abs(dz) < 7) dashInX++; }
  check(dashInX === 0, `no centre dash inside the crossing (${dashInX} dash vertices)`);
  // every triangle of the ribbon faces up (counter-clockwise from above), otherwise the road is invisible
  const rp = cg.road.getAttribute('position'), ri = cg.road.index!;
  let down = 0;
  for (let i = 0; i < ri.count; i += 3) {
    const a = ri.getX(i), b = ri.getX(i + 1), c = ri.getX(i + 2);
    const ny = (rp.getZ(b) - rp.getZ(a)) * (rp.getX(c) - rp.getX(a)) - (rp.getX(b) - rp.getX(a)) * (rp.getZ(c) - rp.getZ(a));
    if (ny < 0) down++;
  }
  check(down === 0 && ri.count > 0, `road ribbon faces up (${down} triangles face down of ${ri.count / 3})`);
  // bend (-800, 1900): the corner patch exists (a vertex at the bend centre, in the chunk that holds it)
  const bg = T.roads.buildChunk(-1000, 1500, 500, (x, z) => T.heightAt(x, z))!;
  const bp = bg.road.getAttribute('position');
  let patch = false;
  for (let i = 0; i < bp.count; i++) if (Math.abs(bp.getX(i) - (-800 + 1000)) < 1e-3 && Math.abs(bp.getZ(i) - (1900 - 1500)) < 1e-3) patch = true;
  check(patch, 'bend (-800, 1900) has a corner patch');
}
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
  for (const [wx, wz] of [[137, 311], [-60, 360]]) {
    const gy = T.heightAt(wx, wz);
    const body = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(wx - o.x, gy + 3, wz - o.z));
    physics.world.createCollider(R.ColliderDesc.ball(0.3), body);
    for (let i = 0; i < 240; i++) { world.terrainPhysics.update(1 / 60, wx, wz); physics.step(); }
    const y = body.translation().y;
    check(Math.abs(y - 0.3 - gy) < 0.35, `ball rests on the terrain at (${wx.toFixed(0)}, ${wz.toFixed(0)}): y ${y.toFixed(2)} vs ground ${gy.toFixed(2)}`);
  }
}

// Step T1: ground attribute for the ground shader: river cover, road weight (gravel shoulder), hill height; same count as the vertices
{
  const ch = world.root.getObjectByName(chunkName(0, 0)) as THREE.Group | undefined;
  const mesh = ch?.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).geometry.getAttribute('aGround')) as THREE.Mesh | undefined;
  const g = mesh?.geometry;
  const a = g?.getAttribute('aGround');
  check(!!g && !!a && a.count === g.getAttribute('position').count && a.itemSize === 3, `ground attribute aGround exists (${a ? a.count : 0} vertices)`);
  let maxRoad = 0, maxHill = 0, maxWet = 0;
  if (a) for (let i = 0; i < a.count; i++) { maxWet = Math.max(maxWet, a.getX(i)); maxRoad = Math.max(maxRoad, a.getY(i)); maxHill = Math.max(maxHill, a.getZ(i)); }
  check(maxRoad > 0.99 && maxHill < 1 && maxWet <= 1, `aGround values: road ${maxRoad.toFixed(2)} (road x=24 in this chunk), hill ${maxHill.toFixed(1)} m, river ${maxWet.toFixed(2)}`);
}

// Step 2c-HUD: latitude / longitude from game metres (reference values made with pyproj), and the division name
{
  const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) < tol;
  const o = gameToLatLon(0, 0), dh = gameToLatLon(91289.631, -106093.24), sy = gameToLatLon(240651.294, -224249.773), cx = gameToLatLon(249516.178, 159765.412);
  check(near(o.lat, 22.836097, 2e-6) && near(o.lon, 89.542457, 2e-6), `origin = ${o.lat.toFixed(5)} N ${o.lon.toFixed(5)} E`);
  check(near(dh.lat, 23.8103, 2e-6) && near(dh.lon, 90.4125, 2e-6), `Dhaka = ${dh.lat.toFixed(5)} N ${dh.lon.toFixed(5)} E`);
  check(near(sy.lat, 24.8949, 2e-6) && near(sy.lon, 91.8687, 2e-6) && near(cx.lat, 21.4272, 2e-6) && near(cx.lon, 91.983, 2e-6), 'Sylhet and Cox\'s Bazar lat / lon match');
  const names: [string, number, number][] = [['Khulna', 0, 0], ['Dhaka', 91289.6, -106093.2], ['Sylhet', 240651.3, -224249.8], ['Chittagong', 249516.2, 159765.4], ['Rajshahi', -91619.1, -172740.4]];
  for (const [n, x, z] of names) check(CoordHud.placeName(x, z).endsWith(`${n} Division`), `place name at ${n}: "${CoordHud.placeName(x, z)}"`);
  check(CoordHud.placeName(0, 140000) === 'Bay of Bengal', `place name in the sea: "${CoordHud.placeName(0, 140000)}"`);
  check(CoordHud.placeName(-60000, -400000) === 'Outside Bangladesh', `place name in India: "${CoordHud.placeName(-60000, -400000)}"`);
}

// Step 2c-ADMIN: district / thana / union names (reference names read from the ORIGINAL shapefiles at these points, not from the simplified json)
{
  const cases: [string, number, number, string[], string][] = [
    ['Khulna (game origin)', 0, 0, ['Ward No-14', 'Khalishpur Thana'], 'Khulna District, Khulna Division'],
    ['Dhaka', 91289.6, -106093.2, ['Ward No-98 (Rest. Area)', 'Cantonment Thana'], 'Dhaka District, Dhaka Division'],
    ["Cox's Bazar", 249516.2, 159765.4, ['Jhilwanja Union', "Cox's Bazar Sadar Thana"], "Cox's Bazar District, Chittagong Division"],
    ['Rajshahi', -91176.5, -173226.1, ['Ward No-20', 'Boalia Thana'], 'Rajshahi District, Rajshahi Division'],
    ['Bogura', -11265.2, -223284.3, ['Bogra Paurashava', 'Bogra Sadar Thana'], 'Bogra District, Rajshahi Division'],
    ['Barisal', 83032.8, 16689.8, ['Ward No-14', 'Barisal Sadar (Kotwali) Thana'], 'Barisal District, Barisal Division'],
  ];
  for (const [n, x, z, lines, place] of cases) {
    const got = CoordHud.adminLines(x, z);
    check(got.length === lines.length && got.every((l, i) => l === lines[i]) && CoordHud.placeName(x, z) === place, `admin names at ${n}: ${got.join(' | ')} | ${CoordHud.placeName(x, z)}`);
  }
  const syd = getBdDistricts()?.at(240651.3, -224249.8) ?? null;
  check(syd === 'Sylhet', `Sylhet district polygon: ${syd}`);
  check(CoordHud.adminLines(0, 140000).length === 0 && CoordHud.adminLines(-60000, -400000).length === 0, 'no union / thana line at sea or in India');
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) CoordHud.adminLines(-90000 + i * 90, -170000 + (i % 40) * 60);
  const ms = performance.now() - t0;
  check(ms < 1500, `2000 union + thana lookups in ${ms.toFixed(0)} ms (the readout asks 10 times a second)`);
}

// Step 2d-ROADS: real road centre lines (BGD_roads shapefile), ribbon per chunk, class readout
{
  const file = JSON.parse(readFileSync(new URL('bd_roads.json', dataDir), 'utf8')) as RoadLineFile;
  const rl = new RoadLines(file, Config.roadLines);
  setBdRoadLines(rl);
  const trailCount = file.lines.filter((l) => l.c === 3).length;
  check(file.lines.length === 885 && trailCount > 300 && rl.count > 1000, `road file: ${file.lines.length} lines (${trailCount} trails, not drawn), ${rl.count} segments`);
  const prim = file.lines.find((l) => l.c === 0)!;
  const px = prim.p[0], pz = prim.p[1];
  check(rl.nearest(px, pz, 25)?.name === 'Primary Route' && rl.nearest(px + 5000, pz + 5000, 25) === null, 'nearest road on a primary line vertex = Primary Route, none 7 km away');
  check(CoordHud.roadLine(px, pz) === 'Road: Primary Route' && CoordHud.roadLine(0, 140000) === null, `HUD road line: "${CoordHud.roadLine(px, pz)}"`);
  const S = Config.world.chunkSize, ox = Math.floor(px / S) * S, oz = Math.floor(pz / S) * S;
  const g = rl.buildChunk(ox, oz, S, () => 3);
  const posA = g?.getAttribute('position'), idxA = g?.getIndex();
  let up = 0, down = 0;
  if (posA && idxA) for (let i = 0; i < idxA.count; i += 3) {
    const a = idxA.getX(i), b = idxA.getX(i + 1), c = idxA.getX(i + 2);
    const ny = (posA.getZ(b) - posA.getZ(a)) * (posA.getX(c) - posA.getX(a)) - (posA.getX(b) - posA.getX(a)) * (posA.getZ(c) - posA.getZ(a));
    if (ny > 0) up++; else down++;
  }
  check(!!g && up > 0 && down === 0, `road chunk ribbon: ${up} triangles face up, ${down} face down, height ${posA ? posA.getY(0).toFixed(2) : '-'} m (terrain 3 + lift ${Config.roadLines.lift})`);
  check(rl.buildChunk(0, 140000 - 140000 % S + 100000, S, () => 0) === null, 'no road ribbon in an empty (sea) chunk');
}

// Step 2g: road surface (flat ribbon on the ground) + automatic bridges over water + bridge colliders
{
  const rl = new RoadLines(JSON.parse(readFileSync(new URL('bd_roads.json', dataDir), 'utf8')) as RoadLineFile, Config.roadLines);
  setBdRoadLines(rl);
  const T = world.terrain, sc = T.makeSample(), S = Config.world.chunkSize, SF = Config.roadLines.surface, B = SF.bridge;
  rl.attachTerrain({ groundAt: (x, z) => T.heightAt(x, z), waterAt: (x, z) => { T.sample(x, z, sc); return !Number.isNaN(sc.water) && sc.h < sc.water ? sc.water : NaN; } });
  const file = JSON.parse(readFileSync(new URL('bd_roads.json', dataDir), 'utf8')) as RoadLineFile;
  const prim = file.lines.find((l) => l.c === 0)!;
  const px = prim.p[0], pz = prim.p[1];
  let wBad = 0, eBad = 0, wN = 0;
  for (let i = 0; i < 4000; i++) { // random points round the first primary road vertex: weight / nearEdge agree with the nearest centre line
    const x = px + ((i * 7919) % 6001) - 3000, z = pz + ((i * 104729) % 6001) - 3000, nr = rl.nearest(x, z, 40);
    wN++;
    if (nr === null) { if (rl.surfaceWeight(x, z) !== 0 || rl.nearEdge(x, z, 3)) wBad++; }
    else if (nr.dist <= 1.5 && rl.surfaceWeight(x, z) < 0.999) wBad++;
    if (nr !== null && nr.dist <= 1.5 && !rl.nearEdge(x, z, 3)) eBad++;
  }
  check(Math.abs(rl.surfaceWeight(px, pz) - 1) < 1e-6 && wBad === 0 && eBad === 0, `surface weight / nearEdge agree with the nearest centre line (${wN} points, ${wBad} + ${eBad} wrong)`);
  // find a road that crosses the river: walk every non-trail line in 60 m steps until the water test says wet
  let hit: { x: number; z: number } | null = null;
  for (const l of file.lines) {
    if (l.c === 3 || hit) continue;
    let x = l.p[0], z = l.p[1];
    for (let i = 2; i + 1 < l.p.length && !hit; i += 2) {
      const dx = l.p[i], dz = l.p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 60));
      for (let k = 0; k <= n; k++) { T.sample(x + (dx * k) / n, z + (dz * k) / n, sc); if (!Number.isNaN(sc.water) && sc.h < sc.water && sc.water > 0.5) { hit = { x: x + (dx * k) / n, z: z + (dz * k) / n }; break; } }
      x += dx; z += dz;
    }
  }
  check(!!hit, 'a road crosses the river somewhere');
  if (hit) {
    const cx0 = Math.floor(hit.x / S) * S, cz0 = Math.floor(hit.z / S) * S;
    const t0 = performance.now();
    let road = 0, deck = 0;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const r = rl.buildSurface(cx0 + a * S, cz0 + b * S, S, (x, z) => T.heightAt(x, z), 0); if (r.road) road++; if (r.bridge) deck++; }
    const ms = performance.now() - t0;
    check(rl.bridges.length > 0 && deck > 0 && road > 0, `bridge found at the river crossing (${rl.bridges.length} bridges, ${deck} chunks with a deck, ${road} with road surface, ${ms.toFixed(0)} ms for 25 chunks)`);
    const br = rl.bridges.reduce((best, q) => Math.hypot(q.pts[0].x - hit!.x, q.pts[0].z - hit!.z) < Math.hypot(best.pts[0].x - hit!.x, best.pts[0].z - hit!.z) ? q : best);
    let maxLvl = -Infinity, worstGrade = 0, under = 0;
    for (let j = 0; j < br.pts.length; j++) {
      const p = br.pts[j];
      T.sample(p.x, p.z, sc);
      if (!Number.isNaN(sc.water) && sc.h < sc.water) maxLvl = Math.max(maxLvl, sc.water);
      if (p.y < T.heightAt(p.x, p.z) + SF.lift - 1e-3) under++;
      if (j > 0 && p.y - T.heightAt(p.x, p.z) > 0.3 && br.pts[j - 1].y - T.heightAt(br.pts[j - 1].x, br.pts[j - 1].z) > 0.3) worstGrade = Math.max(worstGrade, Math.abs(p.y - br.pts[j - 1].y) / Math.max(0.01, Math.hypot(p.x - br.pts[j - 1].x, p.z - br.pts[j - 1].z))); // only the pieces that stand clear of the ground (a deck that hugs a steep hillside just follows it)
    }
    const mid = br.pts[Math.floor(br.pts.length / 2)];
    check(maxLvl === -Infinity || mid.y >= maxLvl + B.clearance - 0.01, `deck is ${(mid.y - (maxLvl === -Infinity ? 0 : maxLvl)).toFixed(1)} m above the water (clearance ${B.clearance} m), ${br.pts.length} pieces`);
    check(worstGrade <= B.maxGrade + 0.01 && under === 0, `ramps: steepest piece ${(worstGrade * 100).toFixed(1)} % (max ${B.maxGrade * 100} %), ${under} points under the ground`);
    const bp = new BridgePhysics(physics, world.origin, () => rl);
    bp.update(1, mid.x, mid.z);
    const near = bp.activeCount;
    bp.update(1, mid.x + 20000, mid.z);
    check(near > 0 && bp.activeCount === 0, `bridge colliders: ${near} bodies near the deck, ${bp.activeCount} 20 km away`);
    // a ball dropped on the middle of the deck must stay on it (collider works, nothing falls through to the river)
    bp.update(1, mid.x, mid.z);
    const R = physics.RAPIER, o = world.origin.origin;
    const ball = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(mid.x - o.x, mid.y + 3, mid.z - o.z));
    physics.world.createCollider(R.ColliderDesc.ball(0.4), ball);
    for (let i = 0; i < 180; i++) physics.step();
    const by = ball.translation().y;
    check(Math.abs(by - (mid.y + 0.4)) < 0.15, `a ball dropped on the deck rests on it (y ${by.toFixed(2)}, deck ${mid.y.toFixed(2)})`);
    physics.world.removeRigidBody(ball);
    bp.update(1, mid.x + 20000, mid.z);
  }
  // the surface ribbon faces up and follows the ground
  const g0 = rl.buildSurface(Math.floor(px / S) * S, Math.floor(pz / S) * S, S, () => 3, 0);
  const pos = g0.road?.getAttribute('position'), ix = g0.road?.getIndex();
  let up = 0, dn = 0;
  if (pos && ix) for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2); const ny = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a)); if (ny > 0) up++; else dn++; }
  check(up > 0 && dn === 0, `road surface ribbon: ${up} triangles face up, ${dn} face down`);
  // no trees on the road
  const tp = new (await import('../src/vegetation/TreePlacement')).TreePlacer(T, Config.world.seed);
  let onRoad = 0, nTrees = 0;
  const cx = Math.floor(px / S), cz = Math.floor(pz / S);
  const td = tp.place(cx, cz);
  if (td) for (const arr of td) for (let i = 0; i + 5 < arr.length; i += 6) { nTrees++; if (rl.nearEdge(cx * S + arr[i], cz * S + arr[i + 2], 0.5)) onRoad++; }
  check(onRoad === 0, `no trees on / at the edge of a road (${nTrees} trees in the chunk of a primary road, ${onRoad} too close)`);
}

// Step T2: horizon sea (flat sea beyond the chunks, from the map's sea mask) + offshore sea floor shape
{
  const bd = getBdMap()!;
  const hs = world.horizonSea;
  check(!!hs && hs.stats.quads > 100, `horizon sea exists: ${hs?.stats.quads} quads (${hs?.stats.nearQuads} near the coast, ${hs?.stats.mergedQuads} merged deep-water runs), ${hs?.stats.cellsSea} of ${hs?.stats.cells} cells`);
  if (hs) {
    const g = hs.mesh.geometry, pos = g.getAttribute('position'), ox = hs.mesh.position.x, oz = hs.mesh.position.z;
    check(g.getAttribute('aDepth').count === pos.count && g.getAttribute('aFlow').count === pos.count && g.getAttribute('aStep').count === pos.count, 'horizon sea has the water attributes (aDepth, aFlow, aStep)');
    check(pos.count < 400_000, `horizon sea is small: ${pos.count} vertices`);
    // faces up (CCW from above)
    const ix = g.index!;
    let down = 0;
    for (let q = 0; q < Math.min(ix.count, 6000); q += 3) {
      const a = ix.getX(q), b = ix.getX(q + 1), c = ix.getX(q + 2);
      const e1x = pos.getX(b) - pos.getX(a), e1z = pos.getZ(b) - pos.getZ(a), e2x = pos.getX(c) - pos.getX(a), e2z = pos.getZ(c) - pos.getZ(a);
      if (e1z * e2x - e1x * e2z <= 0) down++; // y component of cross(e1, e2) = e1z*e2x - e1x*e2z
    }
    check(down === 0, 'horizon sea triangles face up');
    const covered = (x: number, z: number): boolean => {
      for (let q = 0; q < pos.count; q += 4) {
        const x0 = pos.getX(q) + ox, z0 = pos.getZ(q) + oz, x1 = pos.getX(q + 3) + ox, z1 = pos.getZ(q + 3) + oz;
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
      }
      return false;
    };
    check(covered(0, 140000), 'horizon sea covers the Bay of Bengal (0, 140 km)');
    check(covered(0, 250000), 'horizon sea covers the open sea 250 km south of Khulna');
    check(!covered(91289, -106093), 'no horizon sea over Dhaka');
    check(!covered(-60000, -400000) || bd.seaCoast(-60000, -400000) >= 0, 'no horizon sea over India (-60 km, -400 km)');
    check(!covered(0, 0) && !covered(2000, 0), 'no horizon sea over Khulna and the river 2 km east');
    check(hs.stats.z1 > bd.meta.z0 + bd.meta.rows * bd.meta.cell + 100000, `the sea mesh goes ${(Math.round((hs.stats.z1 - (bd.meta.z0 + bd.meta.rows * bd.meta.cell)) / 1000))} km beyond the raster edge`);
    cam.position.set(1234, 20, -777);
    for (let i = 0; i < 5; i++) step(1 / 60);
    const hl = hs.hole;
    check(Math.abs(hl.x - world.playerWorld.x) < 1e-6 && Math.abs(hl.z - world.playerWorld.z) < 1e-6 && hl.r === Config.horizonSea.holeR && hl.fade > hl.r, `the hole follows the player (${hl.x.toFixed(0)}, ${hl.z.toFixed(0)}), r ${hl.r} m, fade to ${hl.fade} m`);
    check(holeFragment('uniform float uTime;\nvoid main() {\n  gl_FragColor = vec4(colU, mix(0.9, 1.0, F));\n  gl_FragColor = vec4(col, alpha);\n}').includes('discard'), 'hole patch fits the water fragment shader');
    check(hs.mesh.material instanceof THREE.ShaderMaterial && (hs.mesh.material as THREE.ShaderMaterial).fragmentShader.includes('uHoleC') && (hs.mesh.material as THREE.ShaderMaterial).uniforms.uSunDir === sky.uSunDir, 'horizon material = water shader with hole, shares the sky uniforms');
  }
  // sea floor: unchanged near the coast, shaped (x0.35 .. x1.35) offshore, always under water, same answer twice
  const T = Config.terrain;
  let zc = 0;
  while (zc < 300000 && !(bd.coast(0, zc) > 0 && Math.max(bd.land(0, zc), bd.foreign(0, zc)) < 0.3)) zc += 250;
  const sp = world.terrain.makeSample();
  let nearOk = true, farOk = true, varied = 0, minF = 9, maxF = 0, wet = true, prevSeed = 0;
  for (let k = 0; k < 400; k++) {
    const x = (k % 20) * 700 - 7000, z = zc + 200 + Math.floor(k / 20) * 600;
    const c = bd.coast(x, z);
    if (!(c > 0) || Math.max(bd.land(x, z), bd.foreign(x, z)) > 0.1) continue;
    world.terrain.sample(x, z, sp);
    const base = T.seabedMin + Math.min(c, T.seabedFarM) * T.seabedSlope;
    if (c < T.seabedVarStartM) { if (Math.abs(sp.h + base) > 1e-6) nearOk = false; }
    else {
      const f = -sp.h / base;
      minF = Math.min(minF, f); maxF = Math.max(maxF, f);
      if (-sp.h < T.seabedMin - 1e-6 || f > 1.35 + 1e-6 || (f < 0.35 - 1e-6 && -sp.h > T.seabedMin + 1e-6)) farOk = false;
      if (Math.abs(f - 1) > 0.05) varied++;
      prevSeed += sp.h;
    }
    if (!(sp.water === 0)) wet = false;
  }
  check(nearOk, `sea floor within ${T.seabedVarStartM} m of the coast = the old slope exactly`);
  check(farOk && varied > 20, `offshore sea floor varies: depth factor ${minF.toFixed(2)} .. ${maxF.toFixed(2)} of the slope depth (${varied} points differ by > 5 %), never above 0.6 m deep, never over x1.35`);
  check(wet, 'the offshore sea has a water surface at level 0 everywhere');
  const s2 = world.terrain.makeSample();
  world.terrain.sample(-3000, zc + 9000, sp); world.terrain.sample(-3000, zc + 9000, s2);
  check(sp.h === s2.h, 'sea floor is deterministic');
}

// Minimap: north up, heading from a look direction
{
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
  check(near(MiniMap.heading(0, -1), 0) && near(MiniMap.heading(1, 0), Math.PI / 2) && near(Math.abs(MiniMap.heading(0, 1)), Math.PI) && near(MiniMap.heading(-1, 0), -Math.PI / 2), 'minimap heading: -z = north (0), +x = east, +z = south, -x = west');
  const c = MiniMap.toPx(100, 100, 100, 100), n = MiniMap.toPx(100, -500, 100, 100), e = MiniMap.toPx(700, 100, 100, 100);
  check(near(c.px, MiniMap.SIZE / 2) && n.py < c.py && e.px > c.px, 'minimap: north (-z) is up, east (+x) is right');
}

world.dispose();
// ---------------------------------------------------------------- Step T3a: grass
{
  const G = Config.vegetation.grass;
  const T = world.terrain;
  const placer = new GrassPlacer(T, Config.world.seed);
  placer.mul = 1;
  placer.dense = 1;
  const S = GRASS_STRIDE;
  const wxz = (d: Float32Array, k: number, tx: number, tz: number): [number, number] => [tx * G.tile + d[k * S], tz * G.tile + d[k * S + 2]];

  // Khulna open land, two tiles: some grass, deterministic, flags are 0 or 1 (no dense extras at dense = 1)
  const a = placer.place(2, 3, 1);
  const a2 = placer.place(2, 3, 1);
  check(a.length > 0 && a.length % S === 0, `grass tile (2,3) near Khulna has ${a.length / S} tufts / clumps`);
  check(a.length === a2.length && a.every((v, i) => v === a2[i]), 'grass placement is deterministic');
  let badFlag = 0;
  for (let k = 0; k < a.length / S; k++) if (a[k * S + 7] !== 0 && a[k * S + 7] !== 1) badFlag++;
  check(badFlag === 0, 'dense = 1: only flag 0 (tuft) and 1 (clump)');

  // a coarse ring (stride 2 / 4) is a subset of the fine ring (nothing jumps when a tile changes ring)
  const keyOf = (d: Float32Array, k: number): string => `${d[k * S].toFixed(4)}:${d[k * S + 2].toFixed(4)}`;
  const fine = new Set<string>();
  for (let k = 0; k < a.length / S; k++) fine.add(keyOf(a, k));
  let notSub = 0;
  for (const st of [2, 4]) {
    const c = placer.place(2, 3, st);
    for (let k = 0; k < c.length / S; k++) if (!fine.has(keyOf(c, k))) notSub++;
  }
  check(notSub === 0, 'coarse LOD rings (stride 2, 4) are a subset of the fine ring');

  // never on a road or in water; height matches the terrain
  const sm = T.makeSample();
  let onRoad = 0, inWater = 0, badH = 0, n = 0, maxDh = 0;
  const tiles: [number, number][] = [[0, 0], [0, -1], [-1, 0], [1, 1], [-25, 0], [25, 5], [38, 2], [40, 2], [41, 3], [0, 31], [0, -32], [2, 3]];
  for (const [tx, tz] of tiles) {
    const d = placer.place(tx, tz, 1);
    for (let k = 0; k < d.length / S; k++) {
      const [x, z] = wxz(d, k, tx, tz);
      n++;
      if (T.roadWeight(x, z) > 0.1) onRoad++;
      T.sample(x, z, sm);
      if (!Number.isNaN(sm.water) && sm.h < sm.water) inWater++;
      const dh = Math.abs(sm.h - 0.03 - d[k * S + 1]);
      if (dh > maxDh) maxDh = dh;
      if (dh > 0.35) badH++;
    }
  }
  check(n > 0 && onRoad === 0, `no grass on the roads (${n} tufts in ${tiles.length} tiles, ${onRoad} on a road)`);
  check(inWater === 0, `no grass under water (${inWater} of ${n})`);
  check(badH === 0, `grass sits on the ground (largest height error ${maxDh.toFixed(2)} m, ${badH} above 0.35 m)`);

  // the sea and the river have no grass: scan for open sea, and count tufts on the river tile
  const map = getBdMap();
  if (map) {
    let seaX = NaN, seaZ = NaN;
    for (let z = 20_000; z < 200_000 && Number.isNaN(seaX); z += 1000) if (map.land(0, z) < 0.05 && map.foreign(0, z) < 0.05 && map.coast(0, z) > 3000) { seaX = 0; seaZ = z; }
    if (!Number.isNaN(seaX)) {
      const d = placer.place(Math.floor(seaX / G.tile), Math.floor(seaZ / G.tile), 1);
      check(d.length === 0, `no grass in the open sea at (${seaX}, ${seaZ})`);
    } else check(false, 'found open sea south of Khulna for the grass test');
    let riverTufts = 0, riverTiles = 0;
    for (let x = 1100; x < 1700; x += G.tile) {
      const tx = Math.floor(x / G.tile);
      const d = placer.place(tx, 0, 1);
      riverTiles++;
      for (let k = 0; k < d.length / S; k++) {
        const [px, pz] = wxz(d, k, tx, 0);
        T.sample(px, pz, sm);
        if (!Number.isNaN(sm.water)) riverTufts++;
      }
    }
    check(riverTufts === 0, `no grass on the water of the river (${riverTiles} tiles at x 1100..1700, ${riverTufts} tufts on water)`);
  }

  // dense extras: dense = 4 adds flag-4 tufts (about 3 per tuft), keeps the flag-0 tufts, never a flag-4 in the coarse rings
  placer.dense = 4;
  const dn = placer.place(2, 3, 1);
  let f0 = 0, f4 = 0;
  for (let k = 0; k < dn.length / S; k++) { const f = dn[k * S + 7]; if (f === 0) f0++; else if (f === 4) f4++; }
  let a0 = 0;
  for (let k = 0; k < a.length / S; k++) if (a[k * S + 7] === 0) a0++;
  check(f0 === a0 && f4 > 2 * a0 && f4 <= 3 * a0, `dense = 4: ${f0} tufts (same as dense 1) + ${f4} extras`);
  check(placer.place(2, 3, 2).every((_, i, arr) => i % S !== 7 || arr[i] !== 4), 'no extra tufts in the coarse rings');
  placer.dense = 1;

  // Quality mul thins the SAME set (a subset)
  placer.mul = 0.5;
  const th = placer.place(2, 3, 1);
  let thNot = 0;
  for (let k = 0; k < th.length / S; k++) if (!fine.has(keyOf(th, k))) thNot++;
  check(th.length < a.length && thNot === 0, `Quality mul 0.5: ${th.length / S} of ${a.length / S} tufts, all of them from the full set`);
  placer.mul = 1;

  // the manager builds tiles round a player on land (headless: the atlas is null, models and instancing still work), fast travel makes none, high flight removes them
  const root = new THREE.Group();
  const assets = new GrassAssets();
  const src = new GrassTileSource(T, Config.world.seed);
  const gm = new GrassManager(root, src, assets);
  const ground = (x: number, z: number): number => T.heightAt(x, z);
  const px = 70, pz = 80, py = ground(px, pz) + 1.7;
  for (let f = 0; f < 120; f++) { src.pump(); await Promise.resolve(); gm.update(0.05, px, py, pz, ground); }
  check(gm.tileCount > 0 && gm.meshCount > 0 && gm.tuftCount > 0, `grass manager: ${gm.tileCount} tiles, ${gm.meshCount} meshes, ${gm.tuftCount} tufts round the player`);
  let far = 0;
  root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh && Math.hypot(o.position.x + G.tile / 2 - px, o.position.z + G.tile / 2 - pz) > G.keep + G.tile) far++; });
  check(far === 0, 'no grass tile beyond the keep distance');
  for (let f = 0; f < 10; f++) { src.pump(); await Promise.resolve(); gm.update(0.05, px, py + 60, pz, ground); }
  check(gm.tileCount === 0 && gm.meshCount === 0, 'camera high above the ground (free-fly): all grass tiles are removed');
  for (let f = 0; f < 120; f++) { src.pump(); await Promise.resolve(); gm.update(0.05, px, py, pz, ground); }
  check(gm.tileCount > 0, 'grass comes back when the camera is low again');
  gm.dispose();
  check(root.children.length === 0 && gm.tileCount === 0, 'grass manager dispose frees every tile');
  assets.dispose();
  src.dispose();
}

// ---------- T4a: underwater look (god rays, splash rings, particles, caustics shader) ----------
{
  const root = new THREE.Group();
  const rings = new SplashRings(root);
  rings.trigger(10, 0, 20, 1);
  rings.update(0.5);
  let vis = 0; root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) vis++; });
  check(vis >= 1, `splash: ${vis} foam ring(s) visible half a second after the splash`);
  rings.update(2.5);
  vis = 0; root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) vis++; });
  check(vis === 0, 'splash rings are gone after 3 s');
  rings.dispose();
  check(root.children.length === 0, 'splash rings dispose removes the meshes');

  const root2 = new THREE.Group();
  const rays = new GodRays(root2);
  const grp = root2.children[0] as THREE.Group;
  const cam = new THREE.Vector3(0, -3, 0);
  const sun = new THREE.Vector3(0.3, 0.8, 0.2).normalize();
  const tint = new THREE.Color(0.02, 0.2, 0.3);
  rays.setQuality(2);
  rays.update(1, cam, 0, 0, sun, 1, tint);
  check(!grp.visible, 'god rays: hidden while the camera is in the air');
  rays.update(1, cam, 0, 1, sun, 1, tint);
  const nVis = grp.children.filter((c) => c.visible).length;
  check(grp.visible && nVis === 28, `god rays: ${nVis} beams under water at quality 2 (sun up)`);
  rays.setQuality(1);
  rays.update(1, cam, 0, 1, sun, 1, tint);
  check(grp.children.filter((c) => c.visible).length === 14, 'god rays: 14 beams at quality 1');
  rays.update(1, cam, 0, 1, new THREE.Vector3(0.9, 0.01, 0.1).normalize(), 1, tint);
  check(!grp.visible, 'god rays: none when the sun is on the horizon');
  rays.update(1, cam, 0, 1, sun, 0, tint);
  check(!grp.visible, 'god rays: none at night');
  rays.setQuality(0);
  rays.update(1, cam, 0, 1, sun, 1, tint);
  check(!grp.visible, 'god rays: off at quality 0');
  // beams stay inside the square round the camera while the camera moves
  rays.setQuality(2);
  let outside = 0;
  for (let k = 0; k < 40; k++) {
    cam.set(k * 37.3, -3, -k * 21.1);
    rays.update(1 + k * 0.1, cam, 0, 1, sun, 1, tint);
    for (const c of grp.children) if (Math.abs(c.position.x - cam.x) > 48.01 || Math.abs(c.position.z - cam.z) > 48.01) outside++;
  }
  check(outside === 0, 'god rays wrap round the camera (0 beams outside the 96 m square while moving 1.7 km)');
  rays.dispose();
  check(root2.children.length === 0, 'god rays dispose removes the group');

  const root3 = new THREE.Group();
  const parts = new WaterParticles(root3);
  parts.setQuality(2);
  let threw = false;
  try {
    parts.emitBubbles(0, -2, 0, 12, 0.3);
    parts.emitSpray(0, 0, 0, 1);
    for (let f = 0; f < 60; f++) parts.update(1 / 60, f / 60, new THREE.Vector3(0, -2, 0), 1, 0, 720, 60, 1);
    for (let f = 0; f < 60; f++) parts.update(1 / 60, 1 + f / 60, new THREE.Vector3(0, 5, 0), 0, 0, 720, 60, 1);
  } catch { threw = true; }
  check(!threw, 'water particles: bubbles, spray and marine snow update without errors (under water and in the air)');
  parts.dispose();
  check(root3.children.length === 0, 'water particles dispose removes the points');

  check(GROUND_FRAG_HEADER.includes('uniform float uCaustic') && GROUND_FRAG_HEADER.includes('float bdCaustic('), 'ground shader declares the caustic uniforms and function');
  check(GROUND_FRAG_COLOR.indexOf('bdCaustic(ap') > GROUND_FRAG_COLOR.indexOf('pow(col, vec3(2.2))'), 'ground shader: caustics are added after the colour is made linear');
}

// ---------- T4b: water plants on the bed (sea grass, seaweed, lily pads, lotus) ----------
{
  const Tw = world.terrain, sc2 = Tw.makeSample();
  // a river point (fresh water > 0.5 m, 1.5 .. 5 m deep) near Khulna and an open-sea point
  let river: { x: number; z: number } | null = null;
  for (let z = -4000; z <= 4000 && !river; z += 50) for (let x = 0; x <= 4000 && !river; x += 50) { Tw.sample(x, z, sc2); if (!Number.isNaN(sc2.water) && sc2.water > 0.6 && sc2.water - sc2.h > 1.5 && sc2.water - sc2.h < 5) river = { x, z }; }
  const sea = { x: 0, z: 128000 };
  const run = (at: { x: number; z: number }, quality: number) => {
    const root = new THREE.Group();
    const d = new SeabedDecor(root, Tw);
    d.setQuality(quality);
    for (let f = 0; f < 140; f++) d.update(0.3, f * 0.3, at.x, at.z);
    const counts: Record<string, number> = {};
    let aboveWater = 0, belowBed = 0, total = 0;
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    for (const o of root.children as THREE.InstancedMesh[]) {
      counts[o.name] = o.count;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m); p.setFromMatrixPosition(m);
        Tw.sample(p.x, p.z, sc2);
        total++;
        if (Number.isNaN(sc2.water)) { aboveWater++; continue; }
        if (o.name !== 'lilyPad' && o.name !== 'lotusBloom' && p.y > sc2.water) aboveWater++;
        if (p.y < sc2.h - 0.5) belowBed++;
      }
    }
    return { d, root, counts, aboveWater, belowBed, total };
  };
  check(river !== null, `water plants test: river point found (${river?.x}, ${river?.z})`);
  if (river) {
    const r = run(river, 1);
    check((r.counts.lilyPad ?? 0) > 0 && (r.counts.seaGrass ?? 0) === 0, `river: ${r.counts.lilyPad} lily pads, ${r.counts.lotusBloom} lotus, ${r.counts.seaweed} river weeds, no sea grass`);
    check(r.aboveWater === 0 && r.belowBed === 0, `river plants: none on dry ground / above the water, none buried (${r.total} plants)`);
    r.d.dispose();
    check(r.root.children.length === 0, 'water plants dispose removes the meshes');
  }
  const s1 = run(sea, 1);
  check((s1.counts.seaGrass ?? 0) + (s1.counts.seaweed ?? 0) > 0 && (s1.counts.lilyPad ?? 0) === 0 && (s1.counts.lotusBloom ?? 0) === 0, `sea: ${s1.counts.seaGrass} sea grass, ${s1.counts.seaweed} seaweed, no lily pads`);
  check(s1.aboveWater === 0 && s1.belowBed === 0, `sea plants: none above the surface, none buried (${s1.total} plants)`);
  s1.d.dispose();
  const land = run({ x: 24, z: 300 }, 2);
  check(land.total === 0, 'no water plants on dry land (Khulna start, 70..100 m radius)');
  land.d.dispose();
  const q0 = run(sea, 0), q2 = run(sea, 2);
  check(q0.total <= s1.total && s1.total <= q2.total, `quality scales the plants: ${q0.total} / ${s1.total} / ${q2.total}`);
  q0.d.dispose(); q2.d.dispose();
}

console.log(fail === 0 ? '\nALL PASSED' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
