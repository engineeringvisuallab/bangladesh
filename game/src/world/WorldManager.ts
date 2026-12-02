import { getSites } from './Sites';
import * as THREE from 'three';
import { Config } from '../core/Config';
import type { Bus } from '../core/EventBus';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { BdTerrain, TerrainPhysics } from '../terrain';
import { WaterMaterial, HorizonSea, type SkyUniforms } from '../water';
import { getBdMap } from '../terrain/BdMap';
import { GroundMaterial } from '../terrain/GroundMaterial';
import { FloatingOrigin } from './FloatingOrigin';
import { LOAD_DISTANCE, selectLod } from './LOD';
import { Seed } from './Seed';
import { chunkKey, chunkName, chunkOriginX, chunkOriginZ, distanceToChunk, playableOvershoot, worldToChunkCoord } from './WorldGrid';
import { maxAltitude } from './MapLimit';
import { GrassAssets, GrassManager, GrassTileSource, TreeAssets, TreeChunkBuilder, TreePhysics, TreePlacer, windGust } from '../vegetation';
import type { TreeChunkData } from '../vegetation/TreeTypes';
import { Q } from '../core/Quality';
import { getBdRoadLines } from '../roads/RoadLines';
import { RoadLabels } from '../roads/RoadLabels';
import { BorderWall, getBdBorder } from './BorderWall';
import { BridgePhysics } from '../roads/BridgePhysics';
import { getBdRailLines } from '../rail/RailLines';
import { getBdBusStops } from '../roads/BusStops';
import { SatelliteLayer, type SatHandle } from './SatelliteLayer';
import { UnionPackage, type PkgHandle } from './UnionPackage';
import { RoadBed } from './RoadBed';

/** Live numbers for the optional debug overlay (F3). */
export interface WorldStats {
  playerX: number; playerZ: number; chunkId: string;
  active: number; loading: number; unloading: number; queued: number;
  loadedGeometries: number; approxMB: number; builtTotal: number; disposedTotal: number;
  speedKmh: number;
}

interface LoadedChunk {
  cx: number; cz: number; lod: number;
  group: THREE.Group;
  geos: THREE.BufferGeometry[];
  /** The instanced trees of the chunk (Step T3b), null when it has none: their instance buffers are freed with the chunk. */
  trees?: THREE.Group | null;
  /** The terrain geometry of the chunk (shared with the satellite overlay) and the satellite overlay (Step SH-2a), null when the chunk has none. */
  terrainGeo?: THREE.BufferGeometry;
  sat?: SatHandle | null;
  /** Union package content of the chunk (Step SH-2b), null when the chunk has no package file. */
  pkg?: PkgHandle | null;
}

/**
 * Owns everything that makes up "the world": seed, terrain function, floating origin, chunk streaming, terrain physics.
 *
 *  - 500 m chunks (Config.world.chunkSize), loaded around the player within LOAD_DISTANCE (1000 m by default), 4 LOD levels, hysteresis.
 *  - Directional preloading: the player's velocity is measured; chunks AHEAD are queued first (lookahead = speed x 6 s, max 600 m).
 *  - Build budget per frame (Config.chunk.maxMeshesPerFrame) so driving fast never freezes the game; nothing is built twice.
 *  - Unloading disposes geometries (materials are shared) and removes the colliders: no leaks.
 *  - Far ground plane keeps the horizon continuous beyond the loaded chunks.
 *
 * Chunk contents come from `BdTerrain` today (placeholder). The real data (DEM, roads, rivers) plugs in there: PROJECT_STEPS.md B2..B5.
 */
export class WorldManager {
  readonly root = new THREE.Group();
  readonly seed = new Seed(Config.world.seed);
  readonly origin: FloatingOrigin;
  readonly terrain = new BdTerrain();
  readonly terrainPhysics: TerrainPhysics;
  /** Colliders of the automatic bridge decks (Step 2g). */
  readonly bridgePhysics: BridgePhysics;
  /** Solid tree trunks (Rapier cylinders near the player). */
  readonly treePhysics: TreePhysics;
  readonly water: WaterMaterial;
  /** Player / camera position in true world coordinates (updated every frame). */
  readonly playerWorld = new THREE.Vector3();

  private chunks = new Map<string, LoadedChunk>();
  private queue: { cx: number; cz: number; lod: number; pri: number }[] = [];
  private lastEval = new THREE.Vector2(1e9, 1e9);
  private prev = new THREE.Vector3(1e9, 0, 1e9);
  private vel = new THREE.Vector2();
  private speed = 0;
  private sampleScratch = this.terrain.makeSample();
  private clampTmp = { x: 0, z: 0 };
  /** Ground look (Step T1): painted textures + procedural colours; without a browser (headless test) plain vertex colours. */
  private ground: GroundMaterial | null = GroundMaterial.available ? new GroundMaterial() : null;
  /** The ground material (null without a browser): the underwater caustics are set on it by water/Underwater.ts. */
  get groundMaterial(): GroundMaterial | null { return this.ground; }
  private terrainMat: THREE.MeshLambertMaterial = this.ground ? this.ground.material : new THREE.MeshLambertMaterial({ vertexColors: true });
  private roadMat = new THREE.MeshLambertMaterial({ color: 0x2a2b2e, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  /** Real road centre lines (Step 2d): flat colour, no lighting, a little in front of the ground. */
  private lineMat = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  /** Real road surface (Step 2g): asphalt + lines as vertex colours, lit; bridge decks / railings / piers. */
  private surfaceMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private bridgeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private roadSc = this.terrain.makeSample();
  private dashMat = new THREE.MeshLambertMaterial({ color: 0xe8e8e0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  private farGround: THREE.Mesh;
  /** Flat sea beyond the loaded chunks (Step T2); null without a map or when switched off in Config.horizonSea. */
  readonly horizonSea: HorizonSea | null = null;
  /** Grass round the player (Step T3a); null when switched off in Config.vegetation.grass.enabled. */
  readonly grass: GrassManager | null = null;
  private grassAssets: GrassAssets | null = null;
  private grassSource: GrassTileSource | null = null;
  /** Trees (Step T3b); null when switched off in Config.vegetation.trees.enabled. */
  private treeAssets: TreeAssets | null = null;
  private treeBuilder: TreeChunkBuilder | null = null;
  private treePlacer: TreePlacer | null = null;
  /** Name labels of the road centre lines (key 3); null without road lines. */
  private roadLabels: RoadLabels | null = null;
  private borderWall: BorderWall | null = null;
  private borderSc = this.terrain.makeSample();
  /** Shimabari satellite ground (Step SH-2a); null without a browser or when Config.shimabari.satellite is off at start. */
  readonly satellite: SatelliteLayer | null = null;
  /** Shimabari union package (Step SH-2b): roads / water / houses / trees / fields per chunk; builders register here (SH-3..SH-5). */
  readonly unionPackage: UnionPackage | null = null;
  /** Road bed of every real road (Step RD-2): embankment + cutting to the road profile; null when Config.roadBed.enabled is off or there are no road tiles. */
  readonly roadBed: RoadBed | null = null;
  private roadLinesOn = Config.roadLines.startOn;
  private builtTotal = 0;
  private disposedTotal = 0;
  private unloadingNow = 0;

  constructor(private scene: THREE.Scene, private bus: Bus, private physics: PhysicsWorld, sky: SkyUniforms) {
    this.root.name = 'WorldRoot';
    scene.add(this.root);
    this.water = new WaterMaterial(sky);
    this.origin = new FloatingOrigin(this.root, bus);
    this.terrainPhysics = new TerrainPhysics(physics, this.origin, bus);
    this.bridgePhysics = new BridgePhysics(physics, this.origin, () => getBdRoadLines());
    this.treePhysics = new TreePhysics(physics, this.origin, bus);
    getBdRoadLines()?.attachTerrain({ // the roads look for water crossings and ground heights through these two
      groundAt: (x, z) => this.terrain.heightAt(x, z),
      waterAt: (x, z) => { const s = this.roadSc; this.terrain.sample(x, z, s); return !Number.isNaN(s.water) && s.h < s.water ? s.water : NaN; },
    });

    const rl1 = getBdRoadLines();
    if (rl1 && Config.roadBed.enabled) { // road embankment + cutting from the road profiles (RD-2): every road line of a tile with a profile goes to the bed when the tile arrives
      const bed = new RoadBed(Config.roadBed);
      (this as { roadBed: RoadBed | null }).roadBed = bed;
      this.terrain.attachBed(bed);
      rl1.setBed(bed);
    }
    rl1?.buildElevated((x, z) => { const q = this.roadSc; this.terrain.sampleNatural(x, z, q); return Number.isNaN(q.water) ? q.h : NaN; }); // RC-3b elevated decks + piers + end-ramp embankment (the natural ground, without the road bed)

    getBdRailLines()?.attachTerrain((x, z) => { // railways (Step R1) ride on the ground, or on the water level over a river (bridges come later)
      const s = this.roadSc; this.terrain.sample(x, z, s);
      return !Number.isNaN(s.water) && s.h < s.water ? s.water : s.h;
    });

    getBdBusStops()?.attachTerrain((x, z) => { const s = this.roadSc; this.terrain.sample(x, z, s); return !Number.isNaN(s.water) && s.h < s.water ? s.water : s.h; }); // bus stops (Step 2h) stand on the ground

    this.farGround = new THREE.Mesh(
      new THREE.PlaneGeometry(200_000, 200_000).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4d6b2e, depthWrite: false }), // no depth write + drawn first: the horizon sea (y = 0) is seen over it even where the fake plane is higher
    );
    this.farGround.renderOrder = -500;
    this.farGround.position.y = 0;
    this.farGround.frustumCulled = false;
    this.farGround.name = 'FarGround';
    scene.add(this.farGround);

    const bd = getBdMap();
    if (bd && Config.horizonSea.enabled) {
      this.horizonSea = new HorizonSea(this.water, bd);
      this.root.add(this.horizonSea.mesh);
    }

    if (Config.vegetation.grass.enabled) {
      this.grassAssets = new GrassAssets();
      this.grassSource = new GrassTileSource(this.terrain, Config.world.seed);
      this.grassSource.placer.mul = Q.grassMul;
      this.grassSource.placer.dense = Q.grassDense;
      this.grass = new GrassManager(this.root, this.grassSource, this.grassAssets);
    }

    this.lineMat.visible = this.roadLinesOn;
    const rl0 = getBdRoadLines();
    if (rl0 && GroundMaterial.available) {
      const L = Config.roadLines;
      this.roadLabels = new RoadLabels(this.root, rl0, (x, z) => this.terrain.heightAt(x, z), { spacing: L.labelSpacing, max: L.labelMax, showDist: L.labelDist, lift: L.labelLift });
      if (this.roadLinesOn) this.roadLabels.setVisible(true);
    }

    const bdBorder = getBdBorder();
    if (bdBorder && Config.borderWall.enabled) { // transparent wall along the international boundary: stands on the ground, or on the water surface where the border runs over a river / the sea
      const bs = this.borderSc;
      this.borderWall = new BorderWall(this.root, bdBorder, (x, z) => { this.terrain.sample(x, z, bs); return !Number.isNaN(bs.water) && bs.h < bs.water ? bs.water : bs.h; }, Config.borderWall);
    }

    if (Config.shimabari.satellite && SatelliteLayer.available) {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      const sat = new SatelliteLayer();
      this.satellite = sat;
      void sat.load(base);
      sat.whenReady(() => { // chunks built before the index arrived get their picture now
        for (const c of this.chunks.values()) this.attachSatellite(c);
      });
    }

    if (Config.shimabari.package && UnionPackage.available) {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      const pkg = new UnionPackage();
      this.unionPackage = pkg;
      void pkg.load(base);
      pkg.whenReady(() => { for (const c of this.chunks.values()) this.attachPackage(c); }); // chunks built before the manifest arrived
    }

    if (Config.vegetation.trees.enabled && GroundMaterial.available) { // needs a browser (canvas textures)
      this.treeAssets = new TreeAssets();
      this.treeBuilder = new TreeChunkBuilder(this.treeAssets);
      this.treePlacer = new TreePlacer(this.terrain, Config.world.seed);
      this.treePlacer.mul = Q.treeMul;
    }
  }

  /** Key 3: show / hide the real road centre lines and their class labels. Returns the new state, or null when there is no road data. */
  toggleRoadLines(): boolean | null {
    if (!getBdRoadLines()) return null;
    this.roadLinesOn = !this.roadLinesOn;
    this.lineMat.visible = this.roadLinesOn;
    this.roadLabels?.setVisible(this.roadLinesOn);
    return this.roadLinesOn;
  }

  /** Key 9: show / hide the Shimabari satellite picture. Returns the new state, or null when it is not available. */
  toggleSatellite(): boolean | null {
    const s = this.satellite;
    if (!s || !s.ready) return null;
    s.setEnabled(!s.enabled);
    return s.enabled;
  }

  /** Call every frame, after the camera moved. */
  update(dt: number, time: number, camera: THREE.Object3D, clampCamera: boolean): void {
    this.origin.update(camera);
    this.ground?.setOrigin(this.origin.origin.x, this.origin.origin.z);
    this.satellite?.setOrigin(this.origin.origin.x, this.origin.origin.z);
    this.origin.toWorld(camera.position, this.playerWorld);

    if (clampCamera) {
      const po = playableOvershoot(this.playerWorld.x, this.playerWorld.z, 0, this.clampTmp);
      camera.position.x -= po.x;
      camera.position.z -= po.z;
      this.origin.toWorld(camera.position, this.playerWorld);
      this.terrain.sample(this.playerWorld.x, this.playerWorld.z, this.sampleScratch);
      const surface = Math.max(this.sampleScratch.h, Number.isNaN(this.sampleScratch.water) ? -Infinity : this.sampleScratch.water, Config.terrain.seaLevel);
      const minY = surface + Config.camera.groundClearance;
      if (camera.position.y < minY) camera.position.y = minY;
      if (camera.position.y > maxAltitude()) camera.position.y = maxAltitude();
      this.origin.toWorld(camera.position, this.playerWorld);
    }

    // velocity (smoothed) for directional preloading
    if (this.prev.x < 1e8 && dt > 0) {
      const vx = (this.playerWorld.x - this.prev.x) / dt, vz = (this.playerWorld.z - this.prev.z) / dt;
      if (Math.hypot(vx, vz) < 400) { // ignore teleports
        const k = Math.min(1, dt * 2.5);
        this.vel.x += (vx - this.vel.x) * k;
        this.vel.y += (vz - this.vel.y) * k;
      } else this.vel.set(0, 0);
    }
    this.prev.copy(this.playerWorld);
    this.speed = this.vel.length();

    this.water.update(time, this.origin.origin.x, this.origin.origin.z);
    this.horizonSea?.update(this.playerWorld.x, this.playerWorld.z);
    // far horizon: flat plane just under the ground (green) or at the sea surface (blue) where the camera is; the real far sea is HorizonSea (Step T2)
    const gh = this.terrain.heightAt(this.playerWorld.x, this.playerWorld.z);
    const overSea = gh < -0.3;
    (this.farGround.material as THREE.MeshBasicMaterial).color.setHex(overSea ? 0x2c5b7a : 0x4d6b2e);
    this.farGround.position.set(camera.position.x, overSea ? -0.15 : gh - 3, camera.position.z); // scene space (outside the floating root), follows the camera

    this.stream(dt);
    this.terrainPhysics.update(dt, this.playerWorld.x, this.playerWorld.z);
    this.bridgePhysics.update(dt, this.playerWorld.x, this.playerWorld.z);
    this.treePhysics.update(dt, this.playerWorld.x, this.playerWorld.z);

    this.roadLabels?.update(dt, this.playerWorld.x, this.playerWorld.z);
    getBdRailLines()?.update(this.playerWorld.x, this.playerWorld.z, this.root);
    getBdBusStops()?.update(this.playerWorld.x, this.playerWorld.z, this.root);
    getSites()?.update(this.root, this.playerWorld.x, this.playerWorld.z, this.physics, this.origin); // A1 airport meshes + colliders (once, when near)
    this.borderWall?.update(dt, this.playerWorld.x, this.playerWorld.z);
    if (this.grass && this.grassAssets && this.grassSource) {
      windGust.update(time);
      this.grassAssets.update(time);
      this.grassSource.pump();
      this.grass.update(dt, this.playerWorld.x, this.playerWorld.y, this.playerWorld.z, (x, z) => this.terrain.heightAt(x, z));
    }
  }

  get playerChunk(): { cx: number; cz: number } {
    return worldToChunkCoord(this.playerWorld.x, this.playerWorld.z);
  }

  /** Number of chunks near the player that are built (used to hold the splash until the ground exists). */
  get readyChunks(): number {
    const { cx, cz } = this.playerChunk;
    let n = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (this.chunks.has(chunkKey(cx + dx, cz + dz))) n++;
    return n;
  }

  get stats(): WorldStats {
    let geos = 0, bytes = 0;
    for (const c of this.chunks.values()) {
      geos += c.geos.length;
      for (const g of c.geos) for (const a of Object.values(g.attributes)) bytes += (a as THREE.BufferAttribute).array.byteLength;
    }
    const { cx, cz } = this.playerChunk;
    return {
      playerX: this.playerWorld.x, playerZ: this.playerWorld.z, chunkId: chunkName(cx, cz),
      active: this.chunks.size, loading: Math.min(this.queue.length, Config.chunk.maxMeshesPerFrame), unloading: this.unloadingNow, queued: this.queue.length,
      loadedGeometries: geos, approxMB: bytes / 1048576, builtTotal: this.builtTotal, disposedTotal: this.disposedTotal,
      speedKmh: this.speed * 3.6,
    };
  }

  // ------------------------------------------------------------------ streaming
  private stream(_dt: number): void {
    const px = this.playerWorld.x, pz = this.playerWorld.z;
    if (Math.hypot(px - this.lastEval.x, pz - this.lastEval.y) >= Config.chunk.reevaluateDistance || this.chunks.size === 0) {
      this.lastEval.set(px, pz);
      this.evaluate(px, pz);
    }
    // build a few chunks per frame, nearest-to-predicted-position first
    let budget = Config.chunk.maxMeshesPerFrame;
    const rl = getBdRoadLines();
    const S = Config.world.chunkSize;
    const waiting: typeof this.queue = [];
    while (budget > 0 && this.queue.length > 0) {
      const job = this.queue.shift()!;
      // road tiles are loaded on demand: a chunk is built only when the road tiles under it have arrived (so it never misses its roads / trees-off-road)
      const x0 = chunkOriginX(job.cx), z0 = chunkOriginZ(job.cz);
      const roadsReady = rl ? rl.ensure(x0, z0, x0 + S, z0 + S) : true;
      if (!roadsReady) { waiting.push(job); continue; } // the road bed arrives with the road tile (RD-2), so a chunk waits for its embankment too
      budget--;
      this.build(job.cx, job.cz, job.lod);
    }
    if (waiting.length) this.queue.unshift(...waiting);
  }

  private evaluate(px: number, pz: number): void {
    const S = Config.world.chunkSize;
    const look = Math.min(600, this.speed * 6);
    const fx = this.speed > 1 ? px + (this.vel.x / this.speed) * look : px;
    const fz = this.speed > 1 ? pz + (this.vel.y / this.speed) * look : pz;
    const R = LOAD_DISTANCE;
    const range = Math.ceil((R + look) / S) + 1;
    const { cx: pcx, cz: pcz } = worldToChunkCoord(px, pz);

    const want = new Map<string, { cx: number; cz: number; lod: number; pri: number }>();
    for (let dz = -range; dz <= range; dz++) {
      for (let dx = -range; dx <= range; dx++) {
        const cx = pcx + dx, cz = pcz + dz;
        const d = distanceToChunk(px, pz, cx, cz);
        const dAhead = distanceToChunk(fx, fz, cx, cz);
        if (d > R && dAhead > R) continue;
        const key = chunkKey(cx, cz);
        const cur = this.chunks.get(key);
        // chunks ahead are loaded at their detail level measured from the PREDICTED position (so there are no holes at speed); chunks behind use the real position
        const dl = Math.min(d, dAhead);
        const lod = selectLod(dl, cur?.lod);
        want.set(key, { cx, cz, lod, pri: dAhead * 1.0 + d * 0.25 });
      }
    }

    // unload: anything not wanted (hysteresis comes from the 1.12 factor on the load radius)
    this.unloadingNow = 0;
    for (const [key, c] of this.chunks) {
      if (want.has(key)) continue;
      const d = Math.min(distanceToChunk(px, pz, c.cx, c.cz), distanceToChunk(fx, fz, c.cx, c.cz));
      if (d > R * 1.12) { this.unload(key); this.unloadingNow++; }
    }

    // queue: new chunks and LOD changes, no duplicates
    this.queue = [];
    for (const [key, w] of want) {
      const cur = this.chunks.get(key);
      if (cur && cur.lod === w.lod) continue;
      this.queue.push(w);
    }
    this.queue.sort((a, b) => a.pri - b.pri);
  }

  /** Frees the GPU buffers of a chunk (terrain / water / road geometry and the tree instance buffers). */
  private release(c: LoadedChunk): void {
    c.sat?.dispose();
    c.sat = null;
    c.pkg?.dispose();
    c.pkg = null;
    for (const g of c.geos) g.dispose();
    if (c.trees && this.treeBuilder) this.treeBuilder.dispose(c.trees);
  }

  private unload(key: string): void {
    const c = this.chunks.get(key);
    if (!c) return;
    this.root.remove(c.group);
    this.release(c);
    this.chunks.delete(key);
    this.disposedTotal++;
    this.bus.emit('chunk:unloaded', { key, cx: c.cx, cz: c.cz });
  }

  // ------------------------------------------------------------------ chunk building (main thread, budgeted)
  private build(cx: number, cz: number, lod: number): void {
    const key = chunkKey(cx, cz);
    const old = this.chunks.get(key);
    if (old) { // LOD change: replace in place
      this.root.remove(old.group);
      this.release(old);
      this.chunks.delete(key);
      this.disposedTotal++; // a LOD change replaces the old meshes: they are disposed too
    }
    const S = Config.world.chunkSize;
    const n = Config.lod.vertsPerSide[lod];
    const vn = n + 1;
    const step = S / n;
    const ox = chunkOriginX(cx), oz = chunkOriginZ(cz);
    const T = this.terrain;
    const smp = T.makeSample();

    // heights on a grid with a 1-cell border (normals at the chunk edge need the neighbours, so neighbouring chunks of any LOD agree)
    const en = n + 3;
    const eh = new Float32Array(en * en);
    const waterAt = new Float32Array(vn * vn).fill(NaN);
    for (let iz = 0; iz < en; iz++) {
      for (let ix = 0; ix < en; ix++) {
        T.sample(ox + (ix - 1) * step, oz + (iz - 1) * step, smp);
        eh[iz * en + ix] = smp.h;
        if (ix >= 1 && ix <= n + 1 && iz >= 1 && iz <= n + 1) waterAt[(iz - 1) * vn + (ix - 1)] = smp.water;
      }
    }

    const skirtV = 4 * vn;
    const total = vn * vn + skirtV;
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    const gnd = new Float32Array(total * 3); // aGround: river cover, road weight, hill height (see GroundMaterial)
    const heights = new Float32Array(vn * vn);
    const skirtDepth = Config.terrain.skirtDepth;
    let hasWater = false;

    for (let iz = 0; iz < vn; iz++) {
      for (let ix = 0; ix < vn; ix++) {
        const i = iz * vn + ix;
        const e = (iz + 1) * en + (ix + 1);
        const h = eh[e];
        heights[i] = h;
        pos[i * 3] = ix * step; pos[i * 3 + 1] = h; pos[i * 3 + 2] = iz * step;
        const nx = eh[e - 1] - eh[e + 1], nz = eh[e - en] - eh[e + en], ny = 2 * step;
        const l = Math.hypot(nx, ny, nz);
        nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
        const wx = ox + ix * step, wz = oz + iz * step;
        this.colour(wx, wz, h, waterAt[i], col, i * 3);
        gnd[i * 3] = Number.isNaN(waterAt[i]) ? Math.min(1, T.riverAt(wx, wz) * 2.5) : 1;
        gnd[i * 3 + 1] = T.roadWeight(wx, wz);
        gnd[i * 3 + 2] = T.hillAt(wx, wz);
        if (!Number.isNaN(waterAt[i])) hasWater = true;
      }
    }
    // skirts: duplicate the border vertices lower down, so a LOD / chunk seam never shows the sky
    let sk = vn * vn;
    const skirtIdx: number[] = [];
    const edge = (srcIdx: number[]): void => {
      const first = sk;
      for (const s of srcIdx) {
        pos[sk * 3] = pos[s * 3]; pos[sk * 3 + 1] = pos[s * 3 + 1] - skirtDepth; pos[sk * 3 + 2] = pos[s * 3 + 2];
        nor[sk * 3] = nor[s * 3]; nor[sk * 3 + 1] = nor[s * 3 + 1]; nor[sk * 3 + 2] = nor[s * 3 + 2];
        col[sk * 3] = col[s * 3]; col[sk * 3 + 1] = col[s * 3 + 1]; col[sk * 3 + 2] = col[s * 3 + 2];
        gnd[sk * 3] = gnd[s * 3]; gnd[sk * 3 + 1] = gnd[s * 3 + 1]; gnd[sk * 3 + 2] = gnd[s * 3 + 2];
        sk++;
      }
      for (let k = 0; k < srcIdx.length - 1; k++) {
        const a = srcIdx[k], b = srcIdx[k + 1], c = first + k, d = first + k + 1;
        skirtIdx.push(a, c, b, b, c, d);
      }
    };
    const north: number[] = [], south: number[] = [], west: number[] = [], east: number[] = [];
    for (let k = 0; k < vn; k++) { north.push(k); south.push(n * vn + k); west.push(k * vn); east.push(k * vn + n); }
    edge(north); edge(south.slice().reverse()); edge(west.slice().reverse()); edge(east);

    const idx = new Uint32Array(n * n * 6 + skirtIdx.length);
    let q = 0;
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const a = iz * vn + ix, b = a + 1, c = a + vn, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = b;
        idx[q++] = b; idx[q++] = c; idx[q++] = d;
      }
    }
    for (const v of skirtIdx) idx[q++] = v;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aGround', new THREE.BufferAttribute(gnd, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    // bounding box from the REAL heights (hills are 700+ m high: a fixed -30..60 m box made the camera cull the whole chunk when it looked sideways)
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < pos.length; i += 3) { const y = pos[i]; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    if (!(minY <= maxY)) { minY = -30; maxY = 60; }
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, minY - 1, 0), new THREE.Vector3(S, maxY + 1, S));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());

    const group = new THREE.Group();
    group.name = chunkName(cx, cz);
    group.position.set(ox, 0, oz);
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.receiveShadow = true;
    group.add(mesh);
    const geos: THREE.BufferGeometry[] = [geo];

    if (hasWater) {
      const wg = this.buildWater(heights, waterAt, vn, n, step);
      if (wg) {
        const wm = new THREE.Mesh(wg, this.water.material);
        wm.renderOrder = 2;
        group.add(wm);
        geos.push(wg);
      }
    }

    if (lod <= 2) { // flat roads (Step 2): ribbon at LOD 0-2, centre dashes at LOD 0-1
      const rg = this.terrain.roads.buildChunk(ox, oz, S, (x, z) => T.heightAt(x, z));
      if (rg) {
        const rm = new THREE.Mesh(rg.road, this.roadMat);
        rm.receiveShadow = true;
        group.add(rm);
        geos.push(rg.road);
        if (lod <= 1) {
          group.add(new THREE.Mesh(rg.dash, this.dashMat));
          geos.push(rg.dash);
        }
      }
    }

    const rl = getBdRoadLines(); // real road centre lines (Step 2d), every LOD
    if (rl) {
      const surf = rl.buildSurface(ox, oz, S, (x, z) => T.heightAt(x, z), lod, Config.roadLines.lodLift[lod] ?? 0); // road surface + automatic bridges (Step 2g)
      if (surf.road) { const m = new THREE.Mesh(surf.road, this.surfaceMat); m.receiveShadow = true; group.add(m); geos.push(surf.road); }
      if (surf.bridge) { const m = new THREE.Mesh(surf.bridge, this.bridgeMat); m.castShadow = lod === 0; m.receiveShadow = true; group.add(m); geos.push(surf.bridge); }
      const lg = rl.buildChunk(ox, oz, S, (x, z) => T.heightAt(x, z), Config.roadLines.lodLift[lod] ?? 0);
      if (lg) { group.add(new THREE.Mesh(lg, this.lineMat)); geos.push(lg); }
    }

    let trees: THREE.Group | null = null;
    let treeData: TreeChunkData | null = null;
    if (this.treePlacer && this.treeBuilder && lod <= Q.treeMaxLod) { // trees (Step T3b): detailed models at LOD 0, simple ones at LOD 1
      treeData = this.treePlacer.place(cx, cz);
      trees = this.treeBuilder.build(treeData, lod);
      if (trees) group.add(trees);
    }

    this.root.add(group);
    const rec: LoadedChunk = { cx, cz, lod, group, geos, trees, terrainGeo: geo, sat: null };
    this.chunks.set(key, rec);
    this.attachSatellite(rec);
    this.attachPackage(rec);
    this.builtTotal++;
    this.bus.emit('chunk:loaded', { key, cx, cz, lod, vertsPerSide: n, heights, trees: treeData });
  }

  /** Shimabari satellite picture on top of the chunk's terrain (Step SH-2a): a no-op for chunks without a tile. */
  private attachSatellite(c: LoadedChunk): void {
    const sat = this.satellite;
    if (!sat || !sat.ready || c.sat || !c.terrainGeo) return;
    const key = chunkKey(c.cx, c.cz);
    c.sat = sat.attach(c.terrainGeo, c.cx, c.cz, c.lod, c.group, () => this.chunks.get(key) === c);
  }

  /** Union package content (Step SH-2b) of the chunk: streamed in when the chunk file arrives; a no-op for chunks without a file. */
  private attachPackage(c: LoadedChunk): void {
    const pkg = this.unionPackage;
    if (!pkg || !pkg.ready || c.pkg) return;
    const key = chunkKey(c.cx, c.cz);
    c.pkg = pkg.attach(c.cx, c.cz, c.lod, c.group, () => this.chunks.get(key) === c);
  }

  /** Per-vertex ground colour: green fields, mud at the water's edge, sand on the beach, forest and rock on the hills, sea floor under the sea. */
  private colour(wx: number, wz: number, h: number, water: number, out: Float32Array, o: number): void {
    const t = 0.5 + 0.5 * Math.sin(wx * 0.013) * Math.cos(wz * 0.017) + 0.25 * Math.sin(wx * 0.071 + wz * 0.053);
    const k = Math.min(1, Math.max(0, t));
    let r = 0.27 + 0.09 * k, g = 0.43 + 0.1 * k, b = 0.16 + 0.04 * k; // green fields
    const T = this.terrain;
    const hill = T.hillAt(wx, wz);
    if (h < -0.3) { r = 0.30; g = 0.27; b = 0.2; } // sea floor (seen through the water)
    else if (h < 0.7 && Number.isNaN(water)) { r = 0.62; g = 0.57; b = 0.42; } // beach
    else if (!Number.isNaN(water) || T.riverAt(wx, wz) > 0.04) { r = 0.36; g = 0.31; b = 0.2; } // river bed and banks
    else if (hill > 30) { // hills: forest, rock higher up
      const rock = Math.min(1, Math.max(0, (hill - 350) / 350));
      r = 0.15 + 0.07 * k + 0.2 * rock; g = 0.31 + 0.05 * k - 0.04 * rock; b = 0.12 + 0.03 * k + 0.06 * rock;
    } else if (k > 0.82) { r = 0.42; g = 0.36; b = 0.22; } // dry soil patches
    out[o] = r; out[o + 1] = g; out[o + 2] = b;
  }

  private buildWater(heights: Float32Array, waterAt: Float32Array, vn: number, n: number, step: number): THREE.BufferGeometry | null {
    // water exists only if some vertex is under water; the plane is at the local water level, depth = level - ground
    let level = NaN;
    for (let i = 0; i < waterAt.length; i++) if (!Number.isNaN(waterAt[i])) { level = waterAt[i]; break; }
    if (Number.isNaN(level)) return null;
    const total = vn * vn;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), depth = new Float32Array(total), flow = new Float32Array(total * 2);
    for (let i = 0; i < total; i++) {
      const ix = i % vn, iz = (i / vn) | 0;
      pos[i * 3] = ix * step; pos[i * 3 + 1] = level; pos[i * 3 + 2] = iz * step;
      nor[i * 3 + 1] = 1;
      depth[i] = level - heights[i];
    }
    const idx = new Uint16Array(n * n * 6);
    let q = 0;
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const a = iz * vn + ix, b = a + 1, c = a + vn, d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 2));
    g.setAttribute('aStep', new THREE.BufferAttribute(new Float32Array(total).fill(step), 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const S = Config.world.chunkSize;
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, level - 3, 0), new THREE.Vector3(S, level + 3, S));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  }

  dispose(): void {
    for (const key of [...this.chunks.keys()]) this.unload(key);
    this.treePhysics.dispose();
    this.roadLabels?.dispose();
    this.borderWall?.dispose();
    this.satellite?.dispose();
    this.unionPackage?.dispose();
    this.grass?.dispose();
    this.treeAssets?.dispose();
    this.grassSource?.dispose();
    this.grassAssets?.dispose();
    if (this.ground) this.ground.dispose(); else this.terrainMat.dispose();
    this.roadMat.dispose();
    this.surfaceMat.dispose();
    this.bridgeMat.dispose();
    this.dashMat.dispose();
    this.lineMat.dispose();
    if (this.horizonSea) { this.root.remove(this.horizonSea.mesh); this.horizonSea.dispose(); }
    this.farGround.geometry.dispose();
    (this.farGround.material as THREE.Material).dispose();
    this.scene.remove(this.farGround);
    this.water.dispose();
  }
}
