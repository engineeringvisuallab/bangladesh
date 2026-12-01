# BANGLADESH - project steps and handoff (READ THIS FIRST)

Version v0.2 (full package: runnable game + complete EVCity source + data folders).

If you are an AI continuing this project from only this zip: read this file, then `README.md`, then `docs/MASTER_PROMPT_SUMMARY.md`, then do the first step below that is not marked DONE. Update this file at the end of every step (mark DONE, note what changed, list new limitations). Keep every resource inside this zip.

## What this is
A Three.js + Rapier open-world driving / exploration game called **Bangladesh** (title screen "Welcome to Bangladesh", all text English). It was carved out of the EVCity game (a Bangla engineering city game): only the general game core was kept. The long-term goal is one connected, geographically accurate Bangladesh built from real shapefile + elevation data, streamed in 500 m chunks.

## Folder map
- `evcity-full/` : the COMPLETE original EVCity project, nothing removed (source, assets, docs, tests). The user wants everything from it in Bangladesh. Port group by group, see `MODULE_INVENTORY.md`.
- `game/` : the runnable game (Vite + TypeScript). `npm install`, `npm run dev`, `npm run build`, `npm run typecheck`, `npm run test:stream`.
- `data/shapefile/`, `data/elevation/` : EMPTY. The user will supply the Bangladesh boundary / roads / rivers shapefiles and the elevation data (DEM / GeoTIFF) here.
- `MODULE_INVENTORY.md` : the porting order of every EVCity module group into the game (READ before porting).
- `reference/evcity/` : read-only EVCity source + notes for water, rivers, underwater, roads, bridges, flyovers, grass, trees (not compiled). See `reference/evcity/REFERENCE_INDEX.md`.
- `docs/` : master prompt summary, architecture, limitations.

## What is in the game now (state at step B0)
Kept from EVCity (all converted to English): Rapier physics, fixed-step game loop, input (keyboard, mouse, touch), cameras (orbit, first person, driver, free-fly), player on foot (walk, run, jump, swim, wade, tree climbing hook), vehicles (sedan, jeep, hypercar, EV hyper, EV bike, rickshaw, CNG auto, bus, pickup, truck, tractor, ambulance ... full powertrain, damage, fire, sound), sky + day/night cycle, rain weather, water shader, HUD, vehicle HUD, N-menu to call a vehicle, settings menu (Tab), debug overlay (F3), quality presets, shadow manager, context-loss guard.
NOT YET PORTED into game/ (still complete in evcity-full/, port them per MODULE_INVENTORY.md; nothing is dropped for good): engineering sites, EVLab, mall, library, city plans, rail / trains, aircraft, ships, boats, army, farms, economy / gold, missions, race, tours, people / traffic AI, combat / weapons, export panel, video recorder, minimap. (All source is in `evcity-full/`.)
New in B0: `game/src/world/WorldManager.ts` = 500 m chunk streaming (see below), `game/src/terrain/BdTerrain.ts` = PLACEHOLDER terrain (low delta plain, a test river at x~900, two test lakes, a straight test highway at x=250, all clearly marked), `TerrainPhysics.ts` (Rapier heightfield per nearby chunk).

### Streaming system (already works, tested headless)
- Chunk size `Config.world.chunkSize` = 500 m. Ids `Chunk_-002_005` (`world/WorldGrid.ts`).
- Load radius `LOD_DISTANCE` = 1000 m; LOD bands 200 / 300 / 500 / 1000 m (`Config.lod.distances`, per quality preset in `core/Quality.ts`); unload with 12 % hysteresis.
- Directional preload: smoothed player velocity, lookahead = speed x 6 s (max 600 m), chunks ahead are queued first.
- Build budget per frame `Config.chunk.maxMeshesPerFrame`; no duplicate builds; geometry disposed on unload / LOD change; skirts hide seams; far ground plane keeps the horizon continuous; floating origin (`world/FloatingOrigin.ts`).
- Debug overlay F3: coordinates, chunk id, active / loading / queued / unloading, geometries, MB, FPS, heap, colliders.
- Test: `npm run test:stream` (headless, no browser): 150 km/h drive, zig-zag at borders, bounded chunk count, no holes under the camera, seam continuity, physics ground matches terrain.

## Where real data plugs in (the three seams)
1. `BdTerrain.natural()` / an `ElevationSource` -> DEM heights.
2. `BdTerrain.waters` (`WaterBody` list) -> river centre-lines / water polygons.
3. `WorldManager.buildTestRoad()` + `BdTerrain.roadWeight/surfaceAt` -> the road network.
Player, vehicles, cameras and physics only call `terrain.heightAt / sample / surfaceAt`, so nothing else changes.

## USER DECISIONS (latest, override older text)
- Keep EVERYTHING from EVCity for Bangladesh (the country has all of it); do not drop modules. Moving animations (traffic, people, trains, planes, ships, site machinery) are not required: port the code but keep them OFF by default (`Config.animations.enabled`, to be added at the first port).
- Buildings: the user cannot model every real building. EVCity buildings become ONE prototype catalogue placed on the map from footprints or generated; mark generated vs surveyed.
- Sites (airport, port, mall, power plant, engineering sites ...) are placeable pieces; real locations come from the user's data. Until then a sample of each may sit near the start for testing.

## STEPS (do in order)
- **PLAN STEP 1 (Terrain) DONE (v0.3)** - Game origin (0, 0) = centre of the Khulna ROW layer (UTM 46N, 145088 E / 2529535 N). `tools/preprocess/make_bd_terrain.py` makes `game/public/data/bd_a.png`, `bd_b.png`, `bd_meta.json` (250 m raster: land, rivers, playable distance, coast distance, approximate hills, foreign land) from `BD_Map` + `KWASA_LANDBASE`. Runtime: `game/src/terrain/BdMap.ts` (bilinear lookups), `BdMapLoader.ts` (browser), `BdTerrain.ts` (plain + hills + rivers + sea). `WorldGrid.insidePlayable / playableOvershoot` now use the map (wall along the border, 12 km of sea). Test road, test river and test lakes REMOVED. Roads: none yet (Step 2). Limits: hills are approximate zones (Chattogram / Cox's Bazar / CHT, Sylhet), no DEM; only Major_River water (small rivers missing); far horizon is a flat plane (no horizon sea yet); not seen in a browser by the AI. `data/khulna_row_game_m.json` = Khulna ROW polygons in game metres (for Step 4), `data/bd_preview.png` = overview of the rasters.
- **B0 DONE** - New project zip, core game carried over, English, branded Bangladesh, chunk streaming + placeholder terrain, headless test, reference library.
- **B0.5 PORT EVERYTHING (in progress, nothing ported yet)** - Follow `MODULE_INVENTORY.md` groups 1-9 in order, in parallel with B1-B10 where a group needs data (roads need the road shapefile, etc.). Mark each group DONE here.
- **B1 WAITING FOR DATA** - Data audit. User puts shapefile(s) (.shp .shx .dbf .prj) in `data/shapefile/` and elevation in `data/elevation/`. Report per file: format, CRS, extent, feature counts, attributes (road class, width, bridge / layer fields, river width), data quality, gaps. Ask for anything missing (e.g. georeferencing of terrain images) instead of guessing. Do not use image brightness as elevation unless it is a calibrated heightmap.
- **B2 Geo foundation** - `game/src/geo/`: choose one metric projection for the whole country (Bangladesh spans UTM 45N and 46N, so do not use a single UTM zone blindly; e.g. a custom transverse Mercator at ~90 E), lat/lon <-> game metres, reproject every dataset, set the world origin. Replace the 40 km test box (`Config.world.size`, `WorldGrid.insidePlayable`, `MapLimit`) with the real boundary polygon (point-in-polygon + wall / sea edge).
- **B3 Preprocessing + terrain** - `tools/preprocess/` (Node, offline): validate -> reproject -> clip -> spatial index -> chunk files + `manifest.json` (chunk id, bounds, file paths for terrain / road / river / building data, LOD levels, metadata). Incremental: regenerate only chunks touched by a changed dataset. Terrain from DEM; plausible low-relief approximation where no DEM; terrain texture blending. Runtime loads chunk files (Web Worker, IndexedDB cache) instead of calling the placeholder function.
- **B4 Roads** - from road shapefile: classes -> widths / surfaces (use attributes, document missing ones), smooth ribbons, junctions, continuity across chunk borders, collision, separate road graph for future AI / GPS. Reuse ideas from `reference/evcity/src/roads/` (RoadSection, RoadMesh, standards).
- **B5 Rivers and water bodies** - polygons or centre-lines (+width), banks, no gaps across chunks, water shader already exists (`game/src/water/`). Reference: `reference/evcity/src/water/`, `terrain/` (rivers, lakes).
- **B6 Bridges, culverts, flyovers** - where roads cross water or other roads: bridge / culvert detection from data layers, deck heights, `VehicleManager.deckHeight()` hook, collision. Reference: `roads/` (bridges), `interchange/`, docs `CHANGES_ROAD_BRIDGES_BN.md`, `CHANGES_RING_*`.
- **B7 Environment** - instanced trees, grass, crops, roadside vegetation, street lights, props; building footprints / procedural buildings (mark generated vs surveyed). Reference: `reference/evcity/src/vegetation/`. Density from graphics settings.
- **B8 Water gameplay** - swimming already works on any water; add underwater look, fish, seabed, splash (reference `water/`), boats later.
- **B9 Performance** - Web Workers for chunk prep, texture / material reuse, instancing, frustum culling, memory test over a long drive, graphics settings (view distance, chunk radius, vegetation density, max active chunks) wired into `Quality.ts`, measured FPS report.
- **B10 Validation + report** - run the master prompt's 17 tests, coordinate check against source data, performance report, limitations list.
- **Later (from EVCity, only when asked)** - traffic AI + people, railway (`reference/evcity/src/rail`, not copied: ask the user for the original zip), fuel / charging stations, boats, missions.

## Rules to keep
- Preserve the working game; extend, do not rebuild. Test (`npm run typecheck`, `npm run test:stream`, `npm run build`) after each step.
- All player-facing text lives in `game/src/i18n/en.ts` (English only).
- Never invent geography: where data is missing, say so and use a clearly configurable approximation.
- Keep resources inside this zip; keep this file current.

## Known limitations at B0
- Not yet looked at in a real browser by the AI that built it (no browser available there): build, typecheck and the headless streaming / physics test pass, but the first visual check, driving feel and splash timing must be done by running `npm run dev`. Report anything odd.
- Terrain / river / road are placeholders (see seams above). No trees, grass, buildings yet.
- Settings graphics-quality changes apply after reload.
