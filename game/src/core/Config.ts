/**
 * Central configuration for BANGLADESH. Every magic number lives here.
 * Units: metres, seconds. Coordinates: game metres (x east, z south, y up). Real-world lat/lon -> game metres is done by src/geo (see PROJECT_STEPS.md).
 */
export const Config = {
  world: {
    /** Chunk edge (m). Master prompt: 500 m default, configurable. */
    chunkSize: 500,
    /** Placeholder playable box (m) until the Bangladesh boundary shapefile is loaded: 40 km x 40 km test area. */
    size: 40_000,
    chunkMargin: 0,
    seed: 20261130,
    maxAltitude: 1500,
  },
  terrain: {
    /** Sea level (m). */
    seaLevel: 0,
    skirtDepth: 4,
    /** Tiny ground relief on the plain (m, peak). */
    reliefAmp: 0.8,
    /** HILL RELIEF (pahar-er unchu-nichu): map hill zones are smooth plateaus, so ridges, valleys and slopes are added on top. Starts above `hillReliefFrom` m of map hill, full from `hillReliefFull`; amplitude = hill height x `hillReliefFrac`, never more than `hillReliefMax` m; `hillReliefWave` = ridge spacing (m). Approximate, not surveyed. */
    hillReliefFrom: 12, hillReliefFull: 110, hillReliefFrac: 0.26, hillReliefMax: 170, hillReliefWave: 2400,
    /** Delta plain: height at Khulna, rise per km towards the north, lowest / highest value (m). Approximate, no DEM yet. */
    plainBase: 3.2, plainSlopePerKm: 0.085, plainMin: 1.2, plainMax: 60,
    /**
     * REAL ELEVATION (v0.23, Copernicus GLO-90 -> public/data/bd_dem.bin): when it is loaded the ground height IS the DEM (plain + hills; the plain / hill numbers above are then only the fallback).
     * `minH` = lowest land height (m), so tidal flats never flood by noise. Rivers: water level = valley floor (lowest DEM within ~700 m) x riverLevelFactor, but never more than `riverMaxDrop` m below that floor. The tiny relief noise on the plain is `reliefAmp`, at most 40 % of the height. `enabled: false` = old approximate terrain.
     */
    dem: { enabled: true, minH: 0.35, riverMaxDrop: 6 },
    /** Sea floor: depth at the coast (m), slope (m per m offshore), distance after which it stays flat (m). */
    seabedMin: 0.6, seabedSlope: 0.0035, seabedFarM: 12_000,
    /** Offshore sea floor variation (Step T2, from the old city game's sea floor noise): none up to `seabedVarStartM` from the coast, full at `seabedVarFullM`; depth changes by x0.35 .. x1.35 (shelves, banks, deeper patches). Approximate, not surveyed. */
    seabedVarStartM: 2_500, seabedVarFullM: 6_000,
    /** Rivers: water surface = min(plain * riverLevelFactor, distance from coast * riverLevelPerM); bank depth under the surface (m), extra depth in the middle (m), flow towards the south (m/s). */
    riverLevelFactor: 0.55, riverLevelPerM: 0.0003, riverBank: 1.0, riverFlow: 0.7,
    /** River depth under the water (m), v0.25: `riverDepth` on small rivers, `riverDepthWide` in the middle of wide ones (wideness = river coverage on a ring of `riverRingM` m). Total depth = riverBank + this. Raise riverDepthWide for deeper Padma / Meghna. */
    riverDepth: 4.0, riverDepthWide: 14.0, riverRingM: 600,
  },
  /** HORIZON SEA (Step T2): flat sea beyond the loaded chunks, built from the map's sea mask. Hole round the player (no horizon sea within `holeR`, fades in up to `fadeR`: chunks load to 1000 m); cells of `cell` m; within `nearCoastM` of the coast each cell is its own quad (depth fades to the shore), farther out up to `maxRun` cells are merged; the sea goes on `margin` m beyond the map raster. */
  horizonSea: { enabled: true, cell: 500, nearCoastM: 4_000, maxRun: 16, holeR: 900, fadeR: 1_000, margin: 150_000 },
  /**
   * INTERNATIONAL BORDER WALL (v0.22): a see-through wall `height` m high along the real international boundary (public/data/bd_border.json). Visual only (no collider).
   * Built in `tile` m tiles within `loadR` m of the player (removed beyond `unloadR`), ground samples every `step` m, `perUpdate` tiles per update.
   * Colour = soft cyan; opacity `alphaBottom` at the foot, `alphaTop` at the top, `alphaEdge` on the thin bright top line (`edge` m).
   */
  borderWall: {
    enabled: true, height: 5, sink: 1.5, tile: 1_000, loadR: 5_000, unloadR: 6_500, step: 25, perUpdate: 3,
    color: [0.45, 0.85, 1.0] as [number, number, number], alphaBottom: 0.3, alphaTop: 0.1, alphaEdge: 0.8, edge: 0.3,
  },
  /**
   * VEGETATION (Step T3, ported from the old city game): GRASS (T3a). Tufts are made in tiles of `tile` m round the player (in the main thread for now), drawn as InstancedMeshes, fading out with distance.
   * Grass grows on land that is not water, beach, road, steep or very high; meadow PATCHES (noise) with a little bare soil between (`patch.coverage` = share of land with grass).
   */
  vegetation: {
    /**
     * TREES (Step T3b): placed in the main thread per chunk from the Bangladesh map (land / river / hills / coast); NOT from EVCity coordinates.
     * Kinds are an APPROXIMATION (no forest-type data yet): hills = forest (sal, segun, koroi, shimul, bamboo), plain = village groves (coconut, date palm, banana, mango-like broadleaf, bamboo).
     */
    trees: {
      enabled: true,
      /** Placement grid (m): at most one tree per cell, jittered inside it. 500 / cellSize must be a whole number. */
      cellSize: 10,
      /** Chance of a tree per cell: open plain (outside villages), inside a village grove, on the hills (forest). Quality treeMul multiplies it. */
      plainChance: 0.06,
      villageChance: 0.28,
      hillChance: 0.5,
      /** Village groves: noise wavelength (m) and the share of the plain that is a grove. */
      villageScale: 260,
      villageShare: 0.5,
      /** Hills start where the map's hill height is above this (m). */
      hillMin: 25,
      /** No trees within this distance (m) of the EDGE of a road (the paved half width is added; the real roads and the test roads). */
      roadClear: 4,
      /** Trunks are sunk this far (m) into the ground so coarse LOD terrain never leaves them floating. */
      sink: 0.15,
      /** SOLID TREES (Rapier cylinders from TREE_TRUNK x scale): made for trees within `collideRadius` m of the player, removed beyond `collideKeep`; one body per `collideCell` m square, at most `collideBuildPerTick` squares per physics update (5 Hz). Only trunks thinner than `passRadius` m or lower than `passHeight` m (undergrowth) are walk-through. */
      collideRadius: 50, collideKeep: 70, collideCell: 50, collideBuildPerTick: 8, passRadius: 0.05, passHeight: 0.6,
      /** Tree size multiplier on the plain (the placement scale 1 = a mature tree). */
      plainSize: [0.7, 1.15] as [number, number],
      hillSize: [0.8, 1.4] as [number, number],
    },
    /** Every tree colour is multiplied by this (r, g, b): lower = darker, deeper green. */
    leafDark: [0.82, 0.93, 0.82] as [number, number, number],
    /** Minimum lit colour of tree leaves in shade (r, g, b x leaf colour x daylight): lower = darker shade, 0 = off. */
    shadeFloor: [0.34, 0.44, 0.3] as [number, number, number],
    /** Trees cast sun shadows (the shadow pass draws every tree a second time: expensive). */
    treeShadows: false,
    /** Wind sway (m of sway per metre of tree height). */
    windStrength: 0.02,
    /** WIND GUSTS (seconds): calm most of the time; a gust blows lenMin..lenMax s (smooth rise / fall), then calm for calmMin..calmMax s. First gust comes firstMin..firstMax s after the start. */
    gust: { firstMin: 20, firstMax: 240, lenMin: 45, lenMax: 80, calmMin: 360, calmMax: 780, rise: 10, fall: 14 },
    grass: {
      /** false = no grass at all (Step T3a switch). */
      enabled: true,
      /** Tile size (m) and cell size (m): one tuft at most per cell. tile / cell must be a whole number (and every LOD stride must divide it). */
      tile: 32,
      cell: 0.5,
      /** Single tufts per accepted meadow cell (Quality preset writes this). 1 = one tuft per cell, 4 = four. Far rings get dense / stride^2 (at least 1). */
      dense: 1,
      /** The extra (dense) tufts fade out with the camera distance: full size inside denseFade[0] m, nothing at denseFade[1] m. */
      denseFade: [12, 26] as [number, number],
      /** Tiles within `radius` (m) of the player exist, tiles beyond `keep` are removed (Quality grassRadius writes radius / keep / fade). */
      radius: 35,
      keep: 45,
      /** At most this many tiles are made / asked at once. */
      maxInFlight: 2,
      /** Tufts shrink to nothing between these camera distances (m). */
      fadeStart: 22,
      fadeEnd: 33,
      /** Tallest blade of a meadow tuft (m), the shortest tuft as a share of it, the tallest flower (m). */
      tuft: { maxHeight: 0.24, min: 0.2, flowerMaxHeight: 0.24 },
      /** Width of a tuft = its height scale x this. */
      widthScale: 1.25,
      /** LOD rings: `to` = up to this distance (m, nearest edge of the tile), `stride` = only every n-th cell gets a tuft (must divide tile / cell = 64: 1, 2, 4), `density` = blades per model, `size` = tuft width. Coarse-ring tufts are a subset of the near ring (nothing jumps). */
      lods: [
        { to: 10, stride: 1, density: 1, size: 1, clumpStride: 1, clumpDensity: 1, clumpSize: 1 },
        { to: 20, stride: 2, density: 0.5, size: 1.4, clumpStride: 1, clumpDensity: 0.6, clumpSize: 1 },
        { to: 35, stride: 4, density: 0.25, size: 2, clumpStride: 2, clumpDensity: 0.35, clumpSize: 1.35 },
      ] as { to: number; stride: number; density: number; size: number; clumpStride: number; clumpDensity: number; clumpSize: number }[],
      lodHysteresis: 0.12,
      /** MEADOW PATCHES: noise of wavelength `scale` m; `coverage` = share of land that has grass; `edge` = softness; below `minValue` no grass; core from `coreAt`; `edgeScale` = size of a tuft at the very rim; `clumpChance` = bunch grass per clump cell inside patches. */
      patch: { scale: 40, coverage: 0.8, edge: 0.2, minValue: 0.25, coreAt: 0.35, density: 1, clumpChance: 0.15, edgeScale: 0.5 },
      /** BIG BUNCHES (tussocks): own grid (`cell` m); at most `maxHeight` m high, width = height x `width`; the seed-plume bunch is `seedTall` x taller. */
      clump: { cell: 1.6, maxHeight: 0.25, width: 1.8, seedTall: 1.3 },
      /** Chance per cell inside a patch (lush meadow = maxChance, thin = minChance). */
      maxChance: 0.7,
      minChance: 0.28,
      /** Blades per tuft model are multiplied by this (Quality grassBlades). */
      bladeDensity: 1,
      /** false = no broad-leaf ground cover (leafy / clover patches become fine grass); false = no white flowers / pale seed grass. */
      broadLeaf: false,
      whiteFlowers: false,
      /** Wildflowers: share of tufts with flowers inside a flower patch / scattered in the open meadow. */
      flowerInPatch: 0.05,
      flowerScatter: 0.002,
      /** Steepest ground (rise / run) with grass; thins out from `slopeFadeFrom`. */
      maxSlope: 0.45,
      slopeFadeFrom: 0.28,
      /** Grass thins out above these heights (m); colour goes from green to dry between dryFrom and dryTo. */
      heightFadeStart: 200,
      heightFadeEnd: 300,
      dryFrom: 120,
      dryTo: 280,
      /** BEACH: no grass within `beachNone` m of the coast on the land side, full grass from `beachFull` m inland (the coast distance comes from the map). */
      beachNone: 20,
      beachFull: 150,
      /** Free ground round roads: no tuft where the road weight (0..1, 1 = asphalt) is above this. */
      roadMax: 0.02,
      /** Ground height grid of a tile (m): heights, water and road weight are sampled on this grid and interpolated (much cheaper than sampling every cell). */
      gridStep: 1,
      /** Colour: `wind` = shader sway multiplier (Quality grassWind writes it; 0 = still air), `rootDark` kept for the models. */
      look: { smoothBlades: true, bladeWidth: 1.1, strawShare: 0, yellowShare: 0, rootDark: 0.6, wind: 0, bladeVariation: 1 },
      /** Blades per single-grass tuft (3-5 leaves each). */
      single: { enabled: true, blades: [6, 9] as [number, number] },
      /** Leaves of the ground-cover models (m, tallest point). */
      leafy: { maxHeight: 0.16, trefoilHeight: 0.14 },
      /** No grass while the camera is higher than this above the ground (m); no new tiles while the camera moves faster than `maxSpeed` (m/s). */
      maxAboveGround: 25,
      maxSpeed: 12,
    },
  },
  /** REAL RAILWAYS (Step R1, prototype, from bd_railways.json): flat track ribbon + prototype stations, built per cell near the player. Gauge of each line is an ESTIMATE (the OSM data has none). */
  railways: {
    enabled: true, lift: 0.12, cell: 1000, loadRadius: 2500, unloadRadius: 3500, step: 25, perFrame: 2, stations: true,
    /** Ribbon width (m): metre, broad, dual gauge. */
    width: [3.0, 3.8, 4.6] as [number, number, number],
  },
  /** BUS STOPS (Step 2h, prototype, from bd_busstops.json): pole + blue sign + small roof, built per cell near the player. */
  busStops: { enabled: true, cell: 1000, loadRadius: 1500, unloadRadius: 2200, perFrame: 2 },
  /** REAL ROAD CENTRE LINES (Step 2d, from the BGD_roads shapefile): a thin ribbon on the ground, no road surface. `trails` = also draw the 350 'Trail' lines. */
  roadLines: {
    enabled: true, width: 3, lift: 0.25, step: 15, trails: false,
    /** Key 3 shows / hides the lines and their class labels; they start HIDDEN. Lift added per LOD (m): the coarse terrain of far chunks can be above the exact height. */
    startOn: false, lodLift: [0, 0.4, 1.5, 4] as number[],
    /** Labels: one every `labelSpacing` m along a line (at most `labelMax` in all), drawn within `labelDist` m, `labelLift` m above the ground. */
    labelSpacing: 1500, labelMax: 30000, labelDist: 4000, labelLift: 9,
    /**
     * ROAD SURFACE + AUTOMATIC BRIDGES (Step 2g, prototype): an asphalt ribbon laid on the ground along every real road (since RD-2 the ground itself is raised / cut along the roads to the road profile: `roadBed` below).
     * Widths are ASSUMED (the shapefile has no width): half width (m) for Primary, Secondary, Other road, Trail (EVCity classes: R4 / R2 / collector).
     * Wherever a road crosses water a bridge is built (ramps, flat deck, railings, piers, Rapier colliders).
     */
    surface: {
      enabled: true,
      halfWidth: [8, 4.5, 3.5, 2],
      shoulder: 2.5,
      step: 8,
      lift: 0.06,
      asphalt: [0.17, 0.17, 0.18] as [number, number, number],
      lineCentre: [0.93, 0.9, 0.7] as [number, number, number],
      lineEdge: [0.9, 0.9, 0.9] as [number, number, number],
      concrete: [0.62, 0.62, 0.6] as [number, number, number],
      linesFrom: 4,
      maxHalf: 16,
      shoulderColour: [0.36, 0.36, 0.35] as [number, number, number],
      laneDash: { len: 3, period: 12 },
      median: { kerbW: 0.25, kerbH: 0.12, barrierW: 0.5, barrierH: 0.85, minForKerb: 1.6, minForBarrier: 0.6 },
      bridge: { clearance: 5.5, maxGrade: 0.05, pad: 8, mergeGap: 40, minSpan: 12, thickness: 0.8, rail: 0.9, railW: 0.35, piece: 8, pierStep: 40, pierSize: 3, scanStep: 25 },
    },
    /**
     * RC-3b ELEVATED STRUCTURES (Dhaka Elevated Expressway first; flyover / viaduct later). Heights are ESTIMATES (e:1) in public/data/elevated_design.json (expressway deck 9 m, ramp 1:25, pier every 30 m),
     * baked by tools/preprocess/make_elevated_deck.py into roads/elevated_deck.json. Here: parapet, embankment rule of the end ramps, pier sizes (m).
     */
    elevated: { enabled: true, segPts: 48, rail: 1.1, railW: 0.45, fillBelow: 2.5, bedDrop: 0.3, column: [1.6, 2.0] as [number, number], headDepth: 1.2, headAlong: 2.0, colliderDown: 14,
      /** Junction openings: a parapet is left out where it stands on (or next to) another deck whose top is within junctionDy m: inside that deck's edge by junctionIn m (negative = up to that far outside the edge, so the narrow gore where a ramp leaves the main deck is open too). */
      junctionDy: 0.8, junctionIn: -0.4,
      /** RC-3c deck detail (ESTIMATES, e:1): New Jersey parapet = foot `footH` m high (full parapet width) + upper wall `wallTop` m wide; steel handrail `railUp` m over the wall top
       *  (tube `railTube` m) on one post per 8 m piece; lanes 3.65 m; two-way 4+ lane deck: concrete median barrier; expansion joint every `jointStep` m (`jointW` m wide). */
      detail: { footH: 0.35, wallTop: 0.22, railUp: 0.3, railTube: 0.08, postW: 0.1, laneW: 3.65, medianW: 0.5, medianH: 0.85, jointStep: 30, jointW: 0.3,
        steel: [0.56, 0.58, 0.6] as [number, number, number], joint: [0.12, 0.12, 0.13] as [number, number, number] } },
  },
  /**
   * ROAD BED, WHOLE COUNTRY (Step RD-2, world/RoadBed.ts): the terrain is raised (embankment) or lowered (cutting) along every real road, to the crown height of the road profile
   * (public/data/roads/prof, made by tools/preprocess/make_road_profiles.py with the rules of public/data/road_design.json: city = almost ground level, open land = class height
   * highway 3-10 m ... village road 0.5-2 m, hill = follows the hill). Cross-section: flat crown (paved half width) -> `shoulder` m falling `camber` m -> side slope
   * (embankment 1 : fillSlope, 1 : fillSlopeHigh once it is `fillHighFromM` m below the crown; cutting 1 : cutSlope). `minReach`: least reach beyond the paved edge (m).
   * `riverFadeFrom..To`: the effect fades out where the river coverage (0..1) goes between these values (the water itself is never touched).
   * Roads without a profile tile stay flat on the ground as before.
   */
  roadBed: { enabled: true, shoulder: 1.5, camber: 0.1, fillSlope: 2, fillSlopeHigh: 3, fillHighFromM: 3, cutSlope: 1.5, minReach: 4, riverFadeFrom: 0.3, riverFadeTo: 0.7 },
  /** FLAT ROADS (Step 2): the list is hand-written test data; the road surface sits `lift` m above the plain. Roads must stay out of water. */
  roads: {
    /** The 7 hand-written Khulna test roads of Step 2a / 2b. OFF since Step 2g: the real roads (roadLines.surface) replace them. */
    testRoads: false,
    lift: 0.35,
    list: [
      // Khulna main road: straight, flat, north - south, 4 km, 14 m wide (2 lanes) + 4 m gravel shoulder each side
      { id: 'khulna-main', pts: [[24, -2000], [24, 2000]], halfWidth: 7, shoulder: 4 },
      // Step 2b: small grid around it (hand-written test data; the river is at x ~ 1300, so everything stays at x <= 800)
      { id: 'khulna-west', pts: [[-800, -1500], [-800, 1500]], halfWidth: 7, shoulder: 4 },
      { id: 'khulna-east', pts: [[800, -1500], [800, 1500]], halfWidth: 7, shoulder: 4 },
      { id: 'khulna-cross-n', pts: [[-1600, -1000], [800, -1000]], halfWidth: 7, shoulder: 4 },
      { id: 'khulna-cross-mid', pts: [[-1600, 0], [800, 0]], halfWidth: 7, shoulder: 4 },
      { id: 'khulna-cross-s', pts: [[-1600, 1000], [800, 1000]], halfWidth: 7, shoulder: 4 },
      // a road with bends (tests the corner patches): from the west road down and round to the east
      { id: 'khulna-bend', pts: [[-800, 1500], [-800, 1900], [-400, 2300], [300, 2300]], halfWidth: 7, shoulder: 4 },
    ] as { id: string; pts: [number, number][]; halfWidth: number; shoulder: number }[],
  },
  /** Draw / unload distances (m) of the streaming system (master prompt section 4). The last one is the load radius; beyond it detail is unloaded. */
  people: {
    run: 5.2,
    /** LEAN PEOPLE (Step 2b): passers-by walking along the real roads. `max` at once, appear `spawnMin`..`spawnMax` m from the player, removed beyond `removeDist` m, one spawn try every `interval` s. */
    enabled: true, max: 14, spawnMin: 30, spawnMax: 140, removeDist: 200, interval: 0.8,
  },
  /** PROTOTYPE BUILDING YARD (Step B1): every EVCity building model in a grid. `x`/`z` = world metres of the first one (dry flat land just south-west of the start, checked), `perRow` per row, `gap` m between them. */
  buildings: {
    yard: true, x: -500, z: 100, perRow: 8, gap: 20, perFrame: 1,
    /** BUILDINGS ON THE REAL MAP (Steps B2 / B3): generated rows along the real roads (city / town / village) + civic buildings at district / thana / union centres.
     *  `loadRadius` / `unloadRadius` (m) around the player, `max` buildings standing at once, `addPerFrame` put up per frame. */
    auto: true, loadRadius: 550, unloadRadius: 750, max: 450, addPerFrame: 6,
  },
  /** SITES (Step A1, world/Sites.ts): hand-designed places from a satellite picture (public/data/sites). Colours 0..1, sizes m, all ESTIMATES (e:1).
   *  `showDist`: meshes + colliders are made once the player is this close to the site box. `pavedLift`: paved surface over the pad. */
  sites: {
    enabled: true, showDist: 3000, pavedLift: 0.06,
    asphalt: [0.2, 0.2, 0.21] as [number, number, number], concrete: [0.6, 0.6, 0.58] as [number, number, number],
    runway: [0.16, 0.16, 0.17] as [number, number, number], shoulder: [0.42, 0.41, 0.38] as [number, number, number], overrun: [0.3, 0.29, 0.27] as [number, number, number],
    white: [0.93, 0.93, 0.9] as [number, number, number],
    walls: { default: [0.82, 0.8, 0.76], terminal: [0.78, 0.8, 0.82], terminal3: [0.55, 0.65, 0.72], concourse: [0.8, 0.8, 0.78], hangar: [0.7, 0.72, 0.74], cargo: [0.74, 0.7, 0.62], tower: [0.88, 0.87, 0.84] } as Record<string, [number, number, number]>,
    glass: [0.25, 0.4, 0.5] as [number, number, number], steel: [0.56, 0.58, 0.6] as [number, number, number], tank: [0.9, 0.9, 0.88] as [number, number, number],
    tower: { shaft: 4, cabR: 7, cabH: 6 },
  },
  /** PROTOTYPE TRAIN (Step R5): one train on the real rails near the player. `speed` m/s, `cars` incl. 2 locomotives, `range` m = drawn / audible, horn every hornMin..hornMax s. */
  trains: { enabled: true, cars: 7, speed: 22, range: 2500, hornMin: 25, hornMax: 60 },
  traffic: {
    /** AI cars on the real roads (Step 2a, lean): `max` cars at once, appear `spawnMin`..`spawnMax` m from the player, removed beyond `removeDist` m, one spawn try every `interval` s. */
    enabled: true, max: 12, spawnMin: 80, spawnMax: 230, removeDist: 320, interval: 0.6,
    energy: { startMin: 0.35, lowAt: 0.28, floor: 0.06, lowStartMin: 0.12, lowStartMax: 0.26, lowShare: 0.4, nearStationM: 900, fuelSeconds: 9, chargeSeconds: 14 },
  },
  /**
   * SHIMABARI UNION (Step SH-2a): satellite picture on the ground (public/data/shimabari/sat, 155 tiles of 500 m, 0.5 m / pixel).
   * `satellite`: on at start (key 9 switches at run time). `fadeM`: the picture fades out over this many metres outside the union boundary.
   * `brightness`: colour multiplier of the picture (1 = as in the photo, then lit by the sun like the rest of the ground).
   * `detailNear`: within this distance (m) a fine grain is mixed into the soft photo. `keepUnused`: tiles kept in memory after no chunk uses them.
   */
  shimabari: { satellite: true, fadeM: 120, brightness: 1.0, detailNear: 60, keepUnused: 6, /** Union package (SH-2b): chunk files public/data/shimabari/pkg, streamed with the chunks. */ package: true },
  lod: {
    /**
     * Distance (m, measured to the nearest edge of the chunk) up to which each LOD is used.
     * LOD0 = most detailed ... LOD3 = coarsest. The last value is also the load radius.
     * Near the camera everything is detailed; far away only a coarse, cheap terrain (no trees, no road ribbons) is drawn.
     */
    distances: [200, 300, 500, 1000] as number[],
    /** Vertices per chunk side for each LOD. */
    vertsPerSide: [100, 50, 25, 10] as number[],
    /** 8 % hysteresis so chunks do not flicker between LODs at the border. */
    hysteresis: 0.08,
  },

  chunk: {
    /** Re-evaluate wanted chunks when the player moved this far (m). */
    reevaluateDistance: 32,
    /** Max chunk requests being generated by workers at the same time. */
    maxInFlight: 10,
    /** Max chunk meshes added to the scene per frame (avoids hitches). */
    maxMeshesPerFrame: 2,
    /** New chunks fade in (dithered) over this many seconds. */
    fadeSeconds: 0.7,
  },

  loop: {
    fixedStep: 1 / 60,
    maxSubSteps: 5,
    /** Frames longer than this are clamped (tab was in background etc.). */
    maxFrameTime: 0.25,
  },

  floatingOrigin: {
    /** When the camera is farther than this from the scene origin (x or z), the origin is re-centred. */
    threshold: 2000,
  },

  environment: {
    /** Fog density (FogExp2). 0.00046 -> ~95 % fogged at the 3.6 km load radius, hides chunk pop-in and the far, coarse terrain. */
    fogDensity: 0.0009,
    shadowExtent: 350,
    shadowMapSize: 4096,
    /** Day / night cycle (see src/environment/DayNight.ts). Night can be switched off in the game with the \ key. */
    dayNight: {
      /** Minutes from sunrise to sunset. */
      dayMinutes: 8,
      /** Minutes from sunset to sunrise (the dusk and dawn colour changes happen inside these times, never as a sudden jump). */
      nightMinutes: 3,
      /** The game starts at this fraction of the day (0 = sunrise, 1 = sunset): mid-morning. */
      startFraction: 0.21,
      /** Seconds the sky needs to fade to full day when the night mode is switched off (and back when it is switched on). */
      switchSeconds: 6,
    },
  },

  player: {
    height: 1.8,
    radius: 0.35,
    /** Metres per second. */
    walk: 4.2,
    run: 8.5,
    swim: 2.6,
    swimSprint: 4.4,
    jump: 5.2,
    /** Feet depth under water (m) to start / stop swimming (hysteresis). */
    swimEnter: 1.25,
    swimExit: 0.75,
    /** Breath under water (seconds), how fast it refills at the surface (per second), seconds at zero before blacking out. */
    oxygenSeconds: 45,
    oxygenRefill: 0.7,
    drownGrace: 5,
    /** Dive speed (m/s) and with Shift. */
    diveSpeed: 2.2,
    diveSprint: 3.4,
    maxSlopeDeg: 55,
    stepHeight: 0.5,
    /** TREE CLIMBING: walk into a trunk and press Space. Up / down speed (m/s), sideways speed round the trunk (m/s), how close (m, from the trunk surface to the body centre) a trunk must be to grab it. */
    climb: { up: 1.7, down: 2.4, around: 1.3, reach: 0.8 },
    /** Invisible wall: the player cannot leave the playable area. */
    bound: 5000,
  },

  orbit: {
    startYaw: Math.PI, // looking south (towards the sea)
    startElevation: 0.35,
    distance: 6,
    minDistance: 2.5,
    maxDistance: 25,
    minElevation: -0.25,
    maxElevation: 1.45,
    /** Camera looks at a point this far above the capsule centre (shoulder/head height). */
    targetHeight: 0.55,
    /** On foot the camera sits this far to the RIGHT of the player (m): the crosshair in the screen centre does not sit on his back. */
    shoulder: 0.9,
  },

  /** FIRST PERSON (P on foot): the camera sits at the player's real eyes. */
  firstPerson: {
    /** Eye height above the feet (m) standing, how much it drops while crouching (C), and how far it sits in front of the capsule axis. */
    eyeHeight: 1.62,
    crouchDrop: 0.5,
    eyeForward: 0.06,
    /** Near plane (m): the body is hidden, so the eye may look at things right in front of the nose (the capsule keeps walls >= 0.29 m away). */
    near: 0.22,
    /** The eye is never closer than this to the terrain surface (m). */
    groundClearance: 0.3,
    /** Aiming (right mouse): how much of the field of view is cut at full aim (0.4 = 40 %). */
    aimZoom: 0.4,
  },

  camera: {
    fov: 70,
    near: 1,
    far: 6_000,
    startPosition: { x: 0, y: 140, z: 0 },
    startPitch: -0.3,
    mouseSensitivity: 0.0022,
    baseSpeed: 80,
    minSpeed: 2,
    maxSpeed: 3000,
    boostMultiplier: 8,
    /** Free-fly camera never goes closer than this to the ground (m). */
    groundClearance: 2,
  },
};