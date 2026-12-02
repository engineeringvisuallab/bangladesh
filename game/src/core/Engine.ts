import * as THREE from 'three';
import { bootMark } from './BootTimer';
import { Q, DynamicResolution, SlowDeviceWatch, currentChoice } from './Quality';
import { ShadowManager, SHADOW_NAMES } from './ShadowQuality';
import { CameraController } from '../camera/CameraController';
import { OrbitCamera } from '../camera/OrbitCamera';
import { DriverCamera } from '../camera/DriverCamera';
import { FirstPersonCamera } from '../camera/FirstPersonCamera';
import { Player } from '../characters';
import { WeatherSystem } from '../weather';
import { Explosions } from '../combat/Explosions';
import { CombatEffects } from '../combat/CombatEffects';
import { RoadGraph, TrafficManager } from '../traffic';
import { VehicleHUD } from '../ui/VehicleHUD';
import { VehicleMenu } from '../ui/VehicleMenu';
import { type Vehicle, VehicleManager, NightLamps, CabinState, SPECS } from '../vehicles';
import { BoatManager, findWaterSpot } from '../boats';
import { BoatHUD } from '../ui/BoatHUD';
import { VehicleModel } from '../vehicles/VehicleModel';
import { PersonModel, ENGINEER_LOOK, PeopleManager } from '../people';
import { TrainManager } from '../trains';
import { BuildingYard, BuildingPlacer, loadCityZone, loadLandUse, loadPatches } from '../buildings';
import { InputManager } from '../input/InputManager';
import { VoiceManager } from '../audio/VoiceManager';
import { Environment } from '../environment';
import { WaterFX } from '../water';
import { OxygenHUD } from '../ui/OxygenHUD';
import type { TimeMode } from '../environment/DayNight';
import { Toast } from '../ui/Toast';
import { SettingsMenu } from '../ui/SettingsMenu';
import { HudSettings } from '../ui/HudSettings';
import { loadSites, setSites } from '../world/Sites';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { DebugPanel } from '../ui/DebugPanel';
import { ContextGuard } from './ContextGuard';
import { bindVisibility } from './Lifecycle';
import { HUD } from '../ui/HUD';
import { Subtitles } from '../ui/Subtitles';
import { WorldManager } from '../world/WorldManager';
import { loadBdBorder, loadBdRoadTiles, loadBdRoadLines, loadBdRailways, loadBdBusStops, loadBdFinerRegions, loadBdMap, loadBdPlaces, loadBdRegions, setBdFinerRegions, setBdMap, setBdPlaces, setBdRegions, getBdPlaces } from '../terrain';
import { GotoPanel } from '../ui/GotoPanel';
import { insidePlayable } from '../world/WorldGrid';
import { CoordHud } from '../ui/CoordHud';
import { MiniMap } from '../ui/MiniMap';
import { setGeoOrigin } from '../geo/GameGeo';
import { Config } from './Config';
import { RoadLines, getBdRoadLines, setBdRoadLines } from '../roads/RoadLines';
import { RailLines, setBdRailLines, getBdRailLines } from '../rail/RailLines';
import { BusStops, setBdBusStops } from '../roads/BusStops';
import { setBdBorder } from '../world/BorderWall';
import { EventBus, type Bus, type EngineEvents } from './EventBus';
import { GameLoop } from './GameLoop';
import { Time } from './Time';
import { LOAD_DISTANCE } from '../world/LOD';
import { txt } from '../i18n';

export interface EnginePrep {
  bus: Bus;
  ready: Promise<[PhysicsWorld]>;
}

/** Where the player starts in the test area: beside the test highway, looking south along it. */
/** Start: the centre of the Khulna ROW layer (game origin). */
const START = { x: 0, z: 0 };
/** Every road vehicle of the game, in the order they stand beside the start point (two columns). */
const FLEET_IDS = ['rickshaw', 'auto', 'sedan', 'jeep', 'bus', 'pickup', 'truck', 'tanker', 'ambulance', 'hypercar', 'evhypar', 'evbike', 'tractor', 'combine', 'tank', 'suprim'] as const;

const SUMMON_COOLDOWN_MS = 20_000;

/**
 * The Bangladesh game engine (slim version of the EVCity one): renderer, sky + day / night, weather, 500 m chunk streaming world,
 * player on foot, vehicles, cameras, HUD, settings and the debug overlay. Everything country-specific (borders, roads, rivers, DEM)
 * plugs into `WorldManager` / `BdTerrain` (see PROJECT_STEPS.md).
 */
export class Engine {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly time = new Time();
  readonly input: InputManager;
  readonly world: WorldManager;
  private environment: Environment;
  /** Underwater look, splashes, bubbles, breath bar (Step T4a). */
  private waterFx!: WaterFX;
  private oxygenHud!: OxygenHUD;
  private waterFocus = new THREE.Vector3();
  private shadows: ShadowManager;
  private weather: WeatherSystem;
  private cameraController: CameraController;
  private orbit: OrbitCamera;
  private firstPerson: FirstPersonCamera;
  private player: Player;
  private vehicles: VehicleManager;
  /** Speedboats on the sea and rivers (F to get in). The ships, helicopters, planes and trains of the old city game are NOT in this game yet. */
  private boats: BoatManager;
  /** Blasts, crash sparks and vehicle fire / smoke (Step: fire). */
  private effects!: CombatEffects;
  private explosions!: Explosions;
  /** Lean AI traffic on the real roads (Step 2a); null when `Config.traffic.enabled` is off or there are no roads. */
  private traffic: TrafficManager | null = null;
  /** Lean walking people on the real roads (Step 2b); null when off or there are no roads. */
  private people: PeopleManager | null = null;
  /** Prototype train on the real rails with the Bangladesh horn (Step R5); null when off or there is no rail data. */
  private trains: TrainManager | null = null;
  /** Prototype yard with every EVCity building model (Step B1); null when off. */
  private yard: BuildingYard | null = null;
  /** Generated buildings along the real roads (Steps B2 / B3); null when off or there are no roads. */
  private placer: BuildingPlacer | null = null;
  private vehicleMenu: VehicleMenu;
  private voice: VoiceManager;
  private hud: HUD;
  private toast: Toast;
  private settingsMenu: SettingsMenu;
  private hudSettings = new HudSettings();
  private debug: DebugPanel;
  private coordHud: CoordHud;
  private miniMap: MiniMap;
  private gotoPanel: GotoPanel;
  private lookDir = new THREE.Vector3();
  private mapTmp = new THREE.Vector3();
  private coordTmp = new THREE.Vector3();
  private loop: GameLoop;
  private ctxGuard: ContextGuard;
  private unbindVisibility: () => void;
  private started = false;
  private fpActive = false;
  private shadowTick = 0;
  private renderQuality = 0;
  private readonly dynRes = new DynamicResolution(Q.fpsCap || 60, Q.minScale, () => this.applyRenderScale());
  private slowWatch: SlowDeviceWatch | null = null;
  private warmModels: { dispose(): void }[] = [];
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private lastSummon = new Map<string, number>();

  /** Starts the downloads that do not need the page (Rapier WASM). main.ts calls this as soon as the engine chunk has arrived. */
  static prepare(): EnginePrep {
    const bus = new EventBus<EngineEvents>();
    const ready = Promise.all([PhysicsWorld.create(bus)]);
    ready.catch(() => undefined);
    return { bus, ready };
  }

  static async create(container: HTMLElement, prep: EnginePrep = Engine.prepare()): Promise<Engine> {
    const [physics] = await prep.ready;
    bootMark('physics ready');
    const bdMap = await loadBdMap(); // Bangladesh map rasters (land, rivers, hills): the terrain is built from them
    setBdMap(bdMap);
    setGeoOrigin(bdMap.meta.originUtm46N);
    const regions = await loadBdRegions(); // division / district names for the coordinate readout (optional)
    setBdRegions(regions.divisions, regions.districts);
    // real road centre lines (optional): TILES first (loaded near the player only), else the one whole bd_roads.json
    const roadTiles = Config.roadLines.enabled ? await loadBdRoadTiles() : null;
    const roadFile = roadTiles ? null : await loadBdRoadLines();
    setBdRoadLines(Config.roadLines.enabled && (roadTiles || roadFile) ? new RoadLines(roadFile, Config.roadLines, roadTiles) : null);
    const railFile = Config.railways.enabled ? await loadBdRailways() : null; // railways + stations (optional, Step R1)
    setBdRailLines(railFile ? new RailLines(railFile, Config.railways) : null);
    const busFile = Config.busStops.enabled ? await loadBdBusStops() : null; // bus stops (optional, Step 2h)
    setBdBusStops(busFile ? new BusStops(busFile, Config.busStops) : null);
    setBdBorder(Config.borderWall.enabled ? await loadBdBorder() : null); // international border lines for the transparent border wall (optional)
    // thana + union names (4 MB): NOT awaited, the game starts first and the readout adds the two lines when they arrive
    void loadBdFinerRegions().then((f) => setBdFinerRegions(f.thanas, f.unions)).catch(() => undefined);
    void loadBdPlaces().then((p) => setBdPlaces(p)).catch(() => undefined); // the 0-key place menus (division > district > thana > union)
    setSites(Config.sites.enabled ? await loadSites() : null); // A1: airport (pad height, paved, buildings)
    bootMark('map loaded');
    return new Engine(container, prep.bus, physics);
  }

  private constructor(private container: HTMLElement, readonly bus: Bus, readonly physics: PhysicsWorld) {
    this.renderer = new THREE.WebGLRenderer({ antialias: Q.antialias, powerPreference: Q.powerPreference });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.maxDpr));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(this.renderer.domElement);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.environment = new Environment(this.scene);
    this.shadows = new ShadowManager({
      apply: (level, spec) => this.environment.applyShadow(level, spec),
      notify: (text) => this.toast?.show(text, 4200),
    });
    if (currentChoice() === 'auto') {
      this.slowWatch = new SlowDeviceWatch(Q.fpsCap || 60, (lower) => {
        this.toast?.show(`This PC is slow - next start uses "${lower}" graphics`, 5000);
      });
    }

    const c = Config.camera;
    this.camera = new THREE.PerspectiveCamera(c.fov, container.clientWidth / container.clientHeight, c.near, c.far);
    this.camera.position.set(0, 20, 0);
    this.scene.add(this.camera);

    this.input = new InputManager(this.renderer.domElement, bus);
    this.cameraController = new CameraController(this.camera, this.input);
    this.world = new WorldManager(this.scene, bus, physics, this.environment.skyUniforms);
    this.hud = new HUD(container);
    this.toast = new Toast(container);
    bootMark('world');

    // --- player (third person) ---
    const T = this.world.terrain;
    const spawn = new THREE.Vector3(START.x, T.heightAt(START.x, START.z) + Config.player.height / 2 + 0.1, START.z);
    this.player = new Player(
      {
        physics, terrain: T, terrainPhysics: this.world.terrainPhysics, origin: this.world.origin, scene: this.scene, bus, input: this.input,
        getCameraYaw: () => this.orbit.yaw,
        hint: (text) => this.toast.show(text, 5200),
        getCameraElevation: () => this.orbit.elevation,
        isOxygenUnlimited: () => this.hudSettings.values.infiniteOxygen,
        onSplash: (wx, wz, strength) => this.waterFx?.splash(wx, wz, strength),
        onBlackout: () => this.toast?.show(txt.water.blackout, 3600),
      },
      spawn,
    );
    this.orbit = new OrbitCamera(this.camera, this.input, this.player, physics, T, this.world.origin);
    this.cameraController.setOrbit(this.orbit);
    this.cameraController.useOrbit();
    this.cameraController.setDriverCamera(new DriverCamera(this.camera, this.input, () => this.vehicles.driver));
    this.firstPerson = new FirstPersonCamera(this.camera, this.input, this.player, physics, T, this.world.origin, this.orbit, this.camera.fov);
    this.cameraController.setFirstPersonCamera(this.firstPerson);
    this.orbit.yaw = Math.PI; // looking south along the highway (north = -z)
    bootMark('player');

    // --- vehicles ---
    this.vehicles = new VehicleManager({
      vehicle: { physics, terrain: T, origin: this.world.origin, scene: this.scene, bus },
      terrainPhysics: this.world.terrainPhysics,
      input: this.input,
      player: this.player,
      orbit: this.orbit,
      hud: this.hud,
      vehicleHud: new VehicleHUD(container),
      toast: (text) => this.toast.show(text, 3200),
      project: this.project,
    });
    this.parkStartFleet();
    this.boats = new BoatManager({
      boat: { physics, terrain: T, origin: this.world.origin, scene: this.scene, bus },
      terrainPhysics: this.world.terrainPhysics,
      input: this.input,
      player: this.player,
      orbit: this.orbit,
      hud: this.hud,
      boatHud: new BoatHUD(container),
      busy: () => !!this.vehicles.driver,
      project: this.project,
    });
    this.spawnBoats();
    this.vehicleMenu = new VehicleMenu(
      container,
      [
        { id: 'rickshaw', icon: '🚲' }, { id: 'auto', icon: '🛺' }, { id: 'sedan', icon: '🚗' }, { id: 'jeep', icon: '🚙' }, { id: 'bus', icon: '🚌' },
        { id: 'pickup', icon: '🛻' }, { id: 'truck', icon: '🚚' }, { id: 'hypercar', icon: '🏎️' }, { id: 'evhypar', icon: '🚘' }, { id: 'evbike', icon: '🏍️' },
        { id: 'tanker', icon: '🛢️' }, { id: 'ambulance', icon: '🚑' }, { id: 'tractor', icon: '🚜' }, { id: 'combine', icon: '🌾' }, { id: 'tank', icon: '🪖' }, { id: 'suprim', icon: '🚀' },
        { id: 'speedboat', icon: '🚤' },
      ].map((v) => ({ ...v, label: v.id === 'speedboat' ? txt.boat.name : SPECS[v.id as keyof typeof SPECS].label })),
      (id) => this.summonVehicle(id),
      this.renderer.domElement,
      () => !!this.vehicles.driver?.spec.amphibious, // N = flight mode while driving the Suprim
    );
    bootMark('vehicles');

    // --- fire / blasts: a burst or burning vehicle gets flames, smoke, a bang and hurts what is near (people: later step) ---
    this.effects = new CombatEffects(this.scene);
    const victims = { list: (): PeopleManager['onFoot'] => this.people?.onFoot ?? [] };
    this.explosions = new Explosions({
      scene: this.scene, origin: this.world.origin, terrain: T, people: { get onFoot() { return victims.list(); }, damage: (p, a, b, c) => this.people?.damage(p, a, b, c) }, vehicles: this.vehicles,
      effects: this.effects, listener: (out) => out.copy(this.world.playerWorld),
    });
    this.vehicles.setFx(this.explosions);
    bus.on('origin:shift', ({ dx, dz }) => this.effects.shift(dx, dz));

    // --- AI traffic: roads stream in tile by tile (RoadLines), every car road goes into the graph; cars appear near the player ---
    const roadLines = getBdRoadLines();
    if (Config.traffic.enabled && roadLines) {
      const graph = new RoadGraph();
      roadLines.setTrafficSink((l) => graph.add(l));
      this.traffic = new TrafficManager({
        vehicles: this.vehicles, graph, terrain: T,
        hasGround: (x, z) => this.world.terrainPhysics.hasColliderAt(x, z),
        onFoot: () => (this.player.active && this.player.ready && !this.player.inVehicle ? this.player.getWorldPosition(new THREE.Vector3()) : null),
      });
      if (Config.buildings.auto) {
        const B = Config.buildings;
        const placer = new BuildingPlacer({ root: this.world.root, graph, terrain: T, avoid: B.yard ? { x0: B.x - 40, z0: B.z - 40, x1: B.x + 420, z1: B.z + 420 } : undefined });
        this.placer = placer;
        void Promise.all([loadLandUse().catch(() => null), loadPatches().catch(() => null)]).then(([l, pt]) => { placer.setLandUse(l); placer.setPatches(pt); return loadCityZone(); }).then((z) => placer.setCityZone(z)).catch(() => placer.setCityZone(null));
      }
      if (Config.people.enabled) {
        this.people = new PeopleManager({
          scene: this.scene, origin: this.world.origin, terrain: T, graph, vehicles: this.vehicles,
          hasGround: (x, z) => this.world.terrainPhysics.hasColliderAt(x, z),
        });
      }
      // people pulled out of a car by the player / thrown out by a crash join the walkers (and run off for a few seconds)
      this.vehicles.onEject = (p, panic) => { if (this.people) this.people.adopt(p, panic); else { p.model.root.removeFromParent(); p.model.dispose(); } };
    }

    // --- prototype yard: every EVCity building model standing in a grid ---
    if (Config.buildings.yard) {
      const sy = T.makeSample();
      const B = Config.buildings;
      this.yard = new BuildingYard({
        root: this.world.root, x0: B.x, z0: B.z, perRow: B.perRow, gap: B.gap,
        groundAt: (x, z) => { T.sample(x, z, sy); return !Number.isNaN(sy.water) && sy.h < sy.water ? sy.water : sy.h; },
      });
    }

    // --- prototype train on the real rails (only when the rail data is loaded) ---
    const railLines = getBdRailLines();
    if (Config.trains.enabled && railLines) {
      const s = T.makeSample();
      this.trains = new TrainManager({
        file: railLines.file, root: this.world.root,
        groundAt: (x, z) => { T.sample(x, z, s); return !Number.isNaN(s.water) && s.h < s.water ? s.water : s.h; },
      });
    }

    this.voice = new VoiceManager(new Subtitles(container));
    this.weather = new WeatherSystem({
      scene: this.scene,
      environment: this.environment,
      water: this.world.water,
      dayLen: (Config.environment.dayNight.dayMinutes + Config.environment.dayNight.nightMinutes) * 60,
      groundAt: (x, z) => this.world.terrain.heightAt(x, z),
    });
    this.waterFx = new WaterFX({
      root: this.world.root,
      camera: this.camera,
      terrain: this.world.terrain,
      ground: this.world.groundMaterial,
      environment: this.environment,
      water: this.world.water,
      container,
      pxHeight: () => this.renderer.domElement.height,
    });
    this.waterFx.setQuality(this.hudSettings.values.waterQuality);
    this.oxygenHud = new OxygenHUD(container);
    this.debug = new DebugPanel(container);
    this.coordHud = new CoordHud(container);
    this.miniMap = new MiniMap(container);
    this.miniMap.setZoom(this.hudSettings.values.mapZoom);
    this.settingsMenu = new SettingsMenu(
      container,
      {
        getTimeMode: () => this.environment.timeMode,
        setTimeMode: (m) => this.setTimeMode(m),
        getMuted: () => this.voice.isMuted,
        setMuted: (m) => this.setMuted(m),
        getDebug: () => this.debug.isVisible,
        setDebug: (on) => this.debug.setVisible(on),
        getShadow: () => ({ choice: this.shadows.choice, level: this.shadows.level }),
        setShadow: (c) => {
          this.shadows.setChoice(c);
          this.toast.show(`Shadows: ${c === 'auto' ? `auto (now ${SHADOW_NAMES[this.shadows.level]})` : SHADOW_NAMES[this.shadows.level]}`, 2600);
        },
      },
      this.hudSettings,
      this.renderer.domElement,
    );
    // --- 0 key: pick Division > District > Thana > Union (or type X and Z); the player (on foot only) is taken to the centre ---
    this.gotoPanel = new GotoPanel(container, {
      places: () => getBdPlaces(),
      onGo: (x, z, label) => this.gotoPosition(x, z, label),
      lockTarget: this.renderer.domElement,
      blocked: () => !this.player.active || this.player.inVehicle || !!this.vehicles.driver || !!this.boats.skipper || this.cameraController.isFreeFly || this.settingsMenu.isOpen || this.vehicleMenu.isOpen,
      here: () => { const p = this.player.getWorldPosition(new THREE.Vector3()); return { x: p.x, z: p.z }; },
      blockedText: '📍 This only works on foot - get out of the vehicle first.',
      toast: (t) => this.toast.show(t, 3400),
    });
    this.weather.configure({ mode: this.hudSettings.values.rainMode, level: this.hudSettings.values.rainLevel, quality: this.hudSettings.values.rainQuality });

    window.addEventListener('resize', this.onResize);
    this.loop = new GameLoop(this.time, this.fixedUpdate, this.render);
    this.loop.maxFps = Q.fpsCap;
    this.ctxGuard = new ContextGuard(this.renderer.domElement, container, () => this.loop.stop(), () => {
      if (this.started && !document.hidden) this.loop.start();
    });
    this.unbindVisibility = bindVisibility(
      () => this.loop.stop(),
      () => { if (this.started && !this.ctxGuard.isLost) this.loop.start(); },
    );
    this.applyRenderScale();
    bootMark('engine ready');
  }

  /** One parked, driverless copy of EVERY road vehicle beside the start point (two columns, nose to the south): walk up and press F. */
  private parkStartFleet(): void {
    const cols = [{ x: START.x + 36, z: START.z - 50 }, { x: START.x + 52, z: START.z - 50 }];
    FLEET_IDS.forEach((id, i) => {
      const spec = SPECS[id];
      const c = cols[i < 8 ? 0 : 1];
      c.z += spec.half.z + 1.5;
      this.vehicles.summon(spec, c.x, c.z, Math.PI);
      c.z += spec.half.z + 1.5;
    });
  }

  /** The speedboat waits on the nearest deep water to the start point (a river or the sea). */
  private spawnBoats(): void {
    const spot = findWaterSpot(this.world.terrain, START.x, START.z);
    if (spot) this.boats.spawn(spot.x, spot.z, spot.level, spot.yaw);
  }

  /** The speedboat of the N menu: swimming = put behind the wheel at once; on the shore = put on the nearest open water (within 120 m), F gets in. */
  private callSpeedboat(): string | null {
    const pw = this.player.getWorldPosition(new THREE.Vector3());
    const yaw = this.orbit.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (this.player.swimming) {
      const boat = this.boats.callNear(pw.x, pw.z, fx, fz);
      if (!boat) return txt.boat.noWater;
      this.boats.board(boat);
      this.toast.show(txt.boat.calledBoarded, 5000);
      return null;
    }
    const r = this.boats.callFromShore(pw.x, pw.z);
    if (!r) return txt.boat.noWater;
    this.toast.show(txt.boat.calledShore(Math.round(r.dist)), 5000);
    return null;
  }

  /** Compile the vehicle / person shaders behind the splash screen. */
  async warmUp(): Promise<void> {
    const group = new THREE.Group();
    for (const spec of FLEET_IDS.map((id) => SPECS[id])) {
      const m = new VehicleModel(spec);
      this.warmModels.push(m);
      group.add(m.root);
    }
    group.add(new PersonModel(ENGINEER_LOOK).root);
    this.scene.add(group);
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
      bootMark('shader warm-up');
    } catch (e) {
      console.warn('[Bangladesh] shader warm-up skipped:', e);
    } finally {
      this.scene.remove(group);
    }
  }

  /** Resolves when the ground around the player is in (or after `timeoutMs`): the splash waits so the first picture is not empty. */
  firstChunksReady(minChunks = 9, timeoutMs = 15000): Promise<void> {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const poll = (): void => {
        if (this.world.readyChunks >= minChunks || performance.now() - t0 > timeoutMs) resolve();
        else window.setTimeout(poll, 150);
      };
      poll();
    });
  }

  start(): void {
    this.bus.emit('engine:ready', undefined);
    this.started = true;
    if (!document.hidden) this.loop.start();
    const tierName = { low: 'Low', medium: 'Medium', high: 'High' }[Q.tier];
    this.toast.show(`${txt.welcome}!  Graphics: ${tierName}${currentChoice() === 'auto' ? ' (auto)' : ''} - press Tab for settings, F3 for the debug overlay`, 5200);
  }

  /** 60 Hz: physics only. */
  private fixedUpdate = (dt: number): void => {
    this.player.fixedUpdate(dt);
    this.traffic?.fixedUpdate(dt);
    this.vehicles.fixedUpdate(dt);
    this.boats.fixedUpdate(dt);
    this.physics.step();
    this.player.afterStep();
    this.vehicles.afterStep();
    this.boats.afterStep();
  };

  /** Once per rendered frame. Order matters: input -> camera -> world streaming -> draw. */
  private render = (dt: number, alpha: number): void => {
    if (this.renderQuality === 0) {
      this.shadows.sample(dt, Q.fpsCap || 60);
      if (this.shadows.atFloor) this.dynRes.sample(dt);
      this.slowWatch?.sample(dt, this.shadows.level === 'off' && this.dynRes.scale <= Q.minScale + 0.001);
    }
    if (this.input.touchEnabled) {
      const mode = this.cameraController.isFreeFly ? 'fly' : this.boats.skipper ? 'boat' : this.vehicles.driver ? 'car' : 'foot';
      this.input.setTouchMode(mode, { amphibious: !!this.vehicles.driver?.spec.amphibious, tank: false });
    }
    if (this.input.wasPressed('F3')) this.debug.toggle();
    if (this.input.wasPressed('F2')) this.coordHud.toggle();
    if (this.input.wasPressed('F4')) this.miniMap.toggle();
    if (this.input.wasPressed('KeyU')) { // minimap zoom: close / medium / wide / whole country
      const z = this.miniMap.cycleZoom();
      this.hudSettings.set('mapZoom', z);
      if (!this.miniMap.isVisible) this.miniMap.setVisible(true);
      this.toast.show(txt.minimap.zoom[z], 1800);
    }
    if (this.input.wasPressed('KeyM')) this.setMuted(!this.voice.isMuted);
    if (this.input.wasPressed('Tab')) this.settingsMenu.toggle();
    if (this.input.wasPressed('Backquote')) this.cycleRenderQuality();
    if (this.input.wasPressed('Digit3') && !this.vehicleMenu.isOpen && !this.gotoPanel.isOpen) { // road centre lines + class labels
      const on = this.world.toggleRoadLines();
      this.toast.show(on === null ? 'No road data loaded.' : on ? 'Road centre lines ON (Primary red, Secondary yellow, other white). Labels show the road class: the shapefile has no road names or numbers.' : 'Road centre lines OFF', on ? 5200 : 2200);
    }
    if (this.input.wasPressed('Digit9') && !this.vehicleMenu.isOpen && !this.gotoPanel.isOpen) { // Shimabari satellite picture on / off
      const on = this.world.toggleSatellite();
      this.toast.show(on === null ? 'Satellite picture is not available (or not loaded yet).' : on ? 'Shimabari satellite ground ON (only inside the Shimabari union, key 9)' : 'Shimabari satellite ground OFF', 2600);
    }
    if (this.input.wasPressed('Digit0')) this.gotoPanel.toggle(); // touch menu button (a real 0 key is taken by the panel itself)
    if (this.input.wasPressed('Backslash')) {
      const order: TimeMode[] = ['cycle', 'night', 'day'];
      this.setTimeMode(order[(order.indexOf(this.environment.timeMode) + 1) % order.length]);
    }
    this.input.enterAsF = true;
    if (!this.boats.handleKeys()) this.vehicles.handleKeys();
    if (this.input.wasPressed('KeyP')) {
      if (this.fpActive) this.setFirstPerson(false);
      else if (this.vehicles.driver || this.cameraController.isDriverView) this.setDriverView(!this.cameraController.isDriverView);
      else if (this.canFirstPerson()) this.setFirstPerson(true);
    }
    if (this.cameraController.isDriverView && (!this.vehicles.driver || this.cameraController.isFreeFly)) this.setDriverView(false);
    if (this.fpActive && !(this.cameraController.isFirstPerson && this.canFirstPerson())) {
      const swam = this.player.active && !this.player.inVehicle && this.player.swimming;
      this.setFirstPerson(false);
      if (swam) this.toast.show(txt.camera.firstPersonSwim, 2600);
    }
    if (this.input.wasPressed('KeyV') && !this.vehicles.driver && !this.boats.skipper) this.toggleFreeFly();
    if (this.cameraController.isFreeFly && this.input.wasPressed('KeyT')) {
      this.world.origin.toWorld(this.camera.position, this.tmpA);
      this.player.teleportTo(this.tmpA);
      this.toggleFreeFly();
    }

    this.player.update(dt, alpha);
    this.vehicles.update(alpha, this.world.playerWorld, dt);
    this.traffic?.update(dt, this.world.playerWorld);
    this.people?.update(dt, this.world.playerWorld);
    this.trains?.update(dt, this.world.playerWorld);
    this.yard?.update(Config.buildings.perFrame);
    this.placer?.update(dt, this.world.playerWorld);
    this.explosions.update(dt);
    this.effects.update(dt);
    this.boats.update(dt, alpha, this.world.playerWorld);
    this.orbit.allowUnderwater = this.player.active && !this.player.inVehicle && this.player.swimming;
    this.cameraController.update(dt);
    if (this.fpActive && this.cameraController.isFirstPerson) this.player.setLookFacing(this.firstPerson.heading);

    this.weather.update(dt, this.time.elapsed, this.camera, this.world.origin.origin.x, this.world.origin.origin.z, this.renderer.domElement.height, 0);
    CabinState.rain = this.weather.intensity;
    this.player.model.setUmbrella(this.weather.umbrellaWanted && this.hudSettings.values.rainUmbrella && this.player.active && !this.player.inVehicle);
    this.world.update(dt, this.time.elapsed, this.camera, this.cameraController.isFreeFly);
    this.hud.setLoading(this.player.active && !this.player.inVehicle && !this.player.ready);
    { // water: under-water look, bubbles, breath bar (BEFORE the environment applies fog / light)
      const P = Config.player;
      this.player.getWorldPosition(this.waterFocus);
      if (this.waterFx.qualityLevel !== this.hudSettings.values.waterQuality) this.waterFx.setQuality(this.hudSettings.values.waterQuality);
      this.waterFx.update(dt, this.time.elapsed);
      if (this.player.headUnder) this.waterFx.diverBubbles(dt, this.waterFocus.x, this.waterFocus.y + 0.7, this.waterFocus.z, this.player.horizSpeed > 2 ? 1.6 : 1);
      const unlimited = this.hudSettings.values.infiniteOxygen;
      this.oxygenHud.update(this.player.oxygen, this.player.headUnder || this.player.oxygen < 0.995, unlimited, P.oxygenSeconds);
      const drown = unlimited ? 0 : this.player.oxygen <= 0 ? Math.min(1, this.player.drownTime / P.drownGrace) : this.player.headUnder && this.player.oxygen < 0.18 ? ((0.18 - this.player.oxygen) / 0.18) * 0.35 : 0;
      this.waterFx.setDrowning(drown);
    }
    this.environment.update(this.camera, dt);
    NightLamps.on = this.environment.lampOn;

    this.coordHud.update(dt, () => { // the player's feet / the driven car (the free camera while flying)
      const p = this.coordTmp;
      if (this.cameraController.isFreeFly) p.copy(this.world.playerWorld);
      else if (this.boats.skipper) this.boats.skipper.getWorldPosition(p);
      else if (this.vehicles.driver) this.vehicles.driver.physWorld(p);
      else this.world.origin.toWorld(this.player.model.root.position, p);
      return p;
    });
    { // minimap: centred on the same point as the coordinate readout, arrow = camera direction
      const p = this.mapTmp; // own vector: the coordinate readout is only filled when it is visible
      if (this.cameraController.isFreeFly) p.copy(this.world.playerWorld);
      else if (this.boats.skipper) this.boats.skipper.getWorldPosition(p);
      else if (this.vehicles.driver) this.vehicles.driver.physWorld(p);
      else this.world.origin.toWorld(this.player.model.root.position, p);
      this.camera.getWorldDirection(this.lookDir);
      this.miniMap.update(dt, p.x, p.z, MiniMap.heading(this.lookDir.x, this.lookDir.z));
    }
    this.debug.update(dt, () => {
      const info = this.renderer.info;
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const ws = this.world.stats;
      return {
        fps: this.time.fps,
        frameMs: this.time.frameMs,
        world: ws,
        origin: this.world.origin.origin,
        physicsBodies: this.physics.bodyCount,
        physicsColliders: this.physics.colliderCount,
        colliderChunks: this.world.terrainPhysics.activeCount,
        groundHeight: this.world.terrain.heightAt(this.world.playerWorld.x, this.world.playerWorld.z),
        playerState: this.player.state,
        speedKmh: ws.speedKmh,
        visibleObjects: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        heapMB: mem ? mem.usedJSHeapSize / 1048576 : null,
        lodDistances: Config.lod.distances,
        chunkSize: Config.world.chunkSize,
        streamingState: ws.queued > 0 ? `loading (${ws.queued} queued)` : 'idle',
      };
    });

    const shadowEvery = this.shadows.interval;
    if (shadowEvery > 1) {
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = this.shadowTick++ % shadowEvery === 0;
    } else if (!this.renderer.shadowMap.autoUpdate) {
      this.renderer.shadowMap.autoUpdate = true;
      this.shadowTick = 0;
    }
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  };

  // ------------------------------------------------------------------ helpers
  private project = (world: THREE.Vector3): { x: number; y: number } | null => {
    this.world.origin.toLocal(world, this.tmpB);
    this.tmpB.project(this.camera);
    if (this.tmpB.z < -1 || this.tmpB.z > 1) return null;
    return { x: (this.tmpB.x * 0.5 + 0.5) * this.container.clientWidth, y: (-this.tmpB.y * 0.5 + 0.5) * this.container.clientHeight };
  };

  private canFirstPerson(): boolean {
    const p = this.player;
    return p.active && p.ready && !p.inVehicle && !p.swimming && !this.cameraController.isFreeFly && !this.vehicles.driver;
  }

  private setFirstPerson(on: boolean): void {
    if (on) {
      if (this.fpActive || !this.canFirstPerson() || !this.cameraController.enterFirstPerson()) return;
      this.fpActive = true;
      this.player.model.setFirstPerson(true);
      this.player.setLookFacing(this.firstPerson.heading);
      this.toast.show(txt.camera.firstPersonOn, 2400);
    } else {
      if (!this.fpActive) return;
      this.fpActive = false;
      this.cameraController.exitFirstPerson();
      this.player.model.setFirstPerson(false);
      this.player.setLookFacing(null);
    }
  }

  private setDriverView(on: boolean): void {
    const v = this.vehicles.driver;
    if (on) {
      if (!v) return;
      if (this.cameraController.enterDriverView()) v.setPlayerVisible(false);
    } else {
      this.cameraController.exitDriverView();
      v?.setPlayerVisible(true);
    }
  }

  private toggleFreeFly(): void {
    if (this.fpActive) this.setFirstPerson(false);
    this.cameraController.toggle();
    this.player.active = !this.cameraController.isFreeFly;
  }

  private setTimeMode(mode: TimeMode): void {
    this.environment.setTimeMode(mode);
    this.toast.show(mode === 'cycle' ? 'Day and night cycle' : mode === 'night' ? 'Always night' : 'Always day');
    this.settingsMenu?.refresh();
  }

  private setMuted(muted: boolean): void {
    if (this.voice.isMuted !== muted) this.voice.toggleMute();
    this.vehicles.setMuted(muted);
    this.explosions?.setMuted(muted);
    this.trains?.setMuted(muted);
    this.boats?.setMuted(muted);
    this.weather?.setMuted(muted);
    this.hudSettings.set('muted', muted);
    this.settingsMenu?.refresh();
  }

  /** N menu: bring a vehicle next to the player. Returns null when it worked, or a message. */
  private summonVehicle(id: string): string | null {
    const m = txt.vehicleMenu;
    if (!this.player.ready) return m.notReady;
    if (this.player.inVehicle) return m.busyDriving;
    if (id === 'speedboat') return this.callSpeedboat();
    if (this.player.swimming) return m.busySwimming;
    const spec = SPECS[id as keyof typeof SPECS];
    if (!spec) return null;
    const now = performance.now();
    const wait = SUMMON_COOLDOWN_MS - (now - (this.lastSummon.get(id) ?? -Infinity));
    if (wait > 0) return `${m.cooldown} (${Math.ceil(wait / 1000)} ${m.seconds})`;
    const T = this.world.terrain;
    const pw = this.player.getWorldPosition(new THREE.Vector3());
    const yaw = this.orbit.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = -fz, rz = fx;
    const hx = spec.half.x, hz = spec.half.z;
    const side = hx + 2.6, ahead = hz * 0.4;
    const cand: [number, number][] = [[side, ahead], [-side, ahead], [side, ahead + hz + 2], [-side, ahead + hz + 2], [0, hz + 4]];
    const hp = T.heightAt(pw.x, pw.z);
    let best = cand[0], bd = Infinity;
    for (const [k, f] of cand) {
      const x = pw.x + rx * k + fx * f, z = pw.z + rz * k + fz * f;
      const d = Math.abs(T.heightAt(x, z) - hp) + Math.abs(T.heightAt(x + fx * hz, z + fz * hz) - hp) + Math.abs(T.heightAt(x - fx * hz, z - fz * hz) - hp);
      if (d < bd) { bd = d; best = [k, f]; }
    }
    const x = pw.x + rx * best[0] + fx * best[1], z = pw.z + rz * best[0] + fz * best[1];
    this.vehicles.summon(spec, x, z, Math.atan2(fx, fz));
    this.lastSummon.set(id, now);
    return null;
  }

  /** Pixel ratio of the picture: normal (the preset's cap, pixel budget and automatic resolution), high (at least 1.5, max 2) and 4K (at least 3840 pixels across, max 3x). High / 4K are heavy on weak GPUs. */
  private applyRenderScale(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    let ratio: number;
    if (this.renderQuality === 0) {
      const budget = Math.sqrt(Q.maxPixels / (w * h));
      ratio = Math.max(0.5, Math.min(dpr, Q.maxDpr, budget) * this.dynRes.scale);
    } else {
      // high / 4K: chosen by the player on purpose, left as it was
      ratio = this.renderQuality === 1 ? Math.min(Math.max(dpr, 1.5), 2) : Math.min(Math.max(dpr, 3840 / w), 3);
    }
    // Safari / iOS refuse canvases of more than ~16.7 M pixels (blank or lost context): stay below that in every mode
    ratio = Math.min(ratio, Math.sqrt(14_000_000 / (w * h)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
  }

  /** ` (Backquote, above Tab): render quality normal -> high -> 4K -> normal. */
  private cycleRenderQuality(): void {
    this.renderQuality = (this.renderQuality + 1) % 3;
    this.applyRenderScale();
    const names = ['Normal quality', 'High quality', '4K ultra quality (heavy - press ` again if the PC gets slow)'];
    this.toast.show('🖥️ ' + names[this.renderQuality] + ` · ${this.renderer.domElement.width}×${this.renderer.domElement.height}`, 3600);
  }

  private onResize = (): void => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  /** Used by tests: the driven vehicle, if any. */
  get driver(): Vehicle | null { return this.vehicles.driver; }
  get loadRadius(): number { return LOAD_DISTANCE; }

  /** The 0-key box: take the player (on foot) to world (x, z). Returns null when it worked, else a message for the box. */
  private gotoPosition(x: number, z: number, label: string): string | null {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 'X and Z must be numbers.';
    if (!this.player.ready) return 'Wait a moment - the place you stand on is still loading.';
    if (!insidePlayable(x, z)) return 'That point is outside the playable map (Bangladesh land + the sea next to it).';
    // a little above the ground: the player drops down once the ground there has loaded (Player.teleportTo)
    const y = this.world.terrain.heightAt(x, z) + 3;
    this.player.teleportTo(new THREE.Vector3(x, y, z));
    this.toast.show(`📍 ${label}`, 3200);
    return null;
  }

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('resize', this.onResize);
    this.unbindVisibility();
    this.ctxGuard.dispose();
    this.gotoPanel.dispose();
    this.settingsMenu.dispose();
    this.vehicleMenu.dispose();
    this.boats.dispose();
    this.people?.dispose();
    this.trains?.dispose();
    this.yard?.dispose();
    this.placer?.dispose();
    this.explosions.dispose();
    this.effects.dispose();
    this.vehicles.dispose();
    this.player.dispose();
    this.oxygenHud.dispose();
    this.waterFx.dispose();
    this.world.dispose();
    for (const m of this.warmModels) m.dispose();
    this.renderer.dispose();
  }
}
