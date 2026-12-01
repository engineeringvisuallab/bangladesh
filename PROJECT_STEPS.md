# BANGLADESH - project steps and handoff (READ THIS FIRST)

Version v0.7 (Step 1 terrain + Step 2a/2b flat roads + coordinate/division HUD + T1 ground look + T2 horizon sea done; full package: runnable game + complete EVCity source + data folders).

If you are an AI continuing this project from only this zip: read this file, then `README.md`, then `docs/MASTER_PROMPT_SUMMARY.md`, then do the first step below that is not marked DONE. Update this file at the end of every step (mark DONE, note what changed, list new limitations). Keep every resource inside this zip.


# ===== USER PLAN HANDOFF (latest, v0.3) - READ THIS BLOCK FIRST =====
Anyone (human or AI) can continue from here. After every step: update this block (status table + "Done log"), then deliver the zip.

## 1. The user's request (his words, Banglish)
Game e apatoto sob jaiga faka, only ghaspala ar kisu pahari alaka (Bangladesh er jekhane ache) ar nodi. Apatoto flat road, gari, ar EVCity game er sob component Bangladesh game e ane. **Final game e EVCity er kono file / naam / folder thakbe na** (standalone Bangladesh game). Apatoto Khulna te sob facility AI nijer design moto boshabe. Shesh e full game run kore check.

## 2. How to work with this user (rules)
- Reply in **Banglish**, short. Say what you do before you do it. **One step at a time; STOP and wait for his "OK"** before the next step.
- **Every step delivers a zip.** Name = version: `Bangladesh_<Step>_v0_N.zip` (e.g. `Bangladesh_Step1_v0_3.zip`). Step zips contain **only changed / new files** (same folder paths as the repo, so he can copy them over). The final delivery (Step 5) is the full game zip.
- The AI cannot open a browser here: say so, run `npm run typecheck`, `npm run build`, `npm run test:stream`, and ask him for a screenshot / F12 Console text if something looks wrong. He tests in the browser and answers "OK".
- Do not invent geography: where data is missing say so and use a clearly marked approximation (hills are approximate today).
- Keep all player-facing text English (`game/src/i18n/en.ts`), docs for him in Banglish.

## 3. Run, test, deploy
- Local: `cd game && npm install && npm run dev` (Node >= 20) -> http://localhost:5173
- Checks: `npm run typecheck`, `npm run build`, `npm run test:stream` (headless streaming + terrain + sea + hills + playable-wall test; reads `game/public/data/*.png`).
- Deploy: **GitHub Actions** (`.github/workflows/deploy.yml`, same as EVCity: push to `main` -> build -> Pages; Settings -> Pages -> Source = "GitHub Actions"). The workflow finds the game in the repo root or in `game/`. Vite `base: './'` so any repo name works. Do NOT hand him a dist folder to upload to the root.
- Optional local launcher (no npm): a built `dist` + a tiny Node server (`Bangladesh_Play_v0_3.zip`, `START_GAME.bat`). Opening index.html by double-click does not work (map files are fetched).

## 4. Map data and coordinates (Step 1 result)
- Inputs (user supplied; since v0.4 the raw shapefiles are IN this repo: `data/shapefile/BD_Map/` and `data/shapefile/KWASA_LANDBASE/`, so the user never has to upload them again; `.lock` file removed): `BD_Map` (Division_Boundary, International_Boundary, Major_River; UTM 46N) and `KWASA_LANDBASE` (`ROW`, 33 right-of-way polygons, Khulna, UTM 45N, ~10 km x 15 km). No elevation data yet.
- Game coordinates: x east, z south (m). **Origin (0, 0) = centre of the Khulna ROW layer** = UTM 46N 145087.8 E / 2529535.4 N (about 22.836 N, 89.542 E). The game starts there.
- Rasters (250 m cell, north-up) are made by `python3 tools/preprocess/make_bd_terrain.py data/shapefile/BD_Map data/shapefile/KWASA_LANDBASE game/public/data` (needs pyshp, pyproj, shapely, scipy, numpy, pillow). It writes `bd_a.png` (R land, G river, B playable distance), `bd_b.png` (R hill height /5 m, G coast distance /100 m, B foreign land), `bd_meta.json`, `khulna_row.json` (move it to `data/khulna_row_game_m.json`, it is 2.8 MB: not for `public/`), `bd_preview.png` (move to `data/`).
- Runtime: `game/src/terrain/BdMap.ts` (bilinear lookups), `BdMapLoader.ts` (browser fetch), `BdTerrain.ts` (plain + hills + rivers + sea; constants in `Config.terrain`), `world/WorldGrid.ts` (`insidePlayable`, `playableOvershoot` use the map: wall at the border, 12 km of sea allowed), `Engine.create` loads the map before the world.
- Terrain rules now: plain height 3.2 m at Khulna rising 0.085 m/km north (min 1.2, max 60); sea level 0, seabed slopes 0.0035; rivers carved (bank 1 m + 5 m) with water level min(0.55 x plain, 0.0003 x distance from coast); foreign land = plain ground, outside the wall; hills = approximate zones (Chattogram / Cox's Bazar / CHT up to ~850 m, Sylhet border 160 m, Sylhet tilas 45 m, Chittagong city hills 70 m), generated with noise, NOT surveyed.

## 5. Status table
| Step | What | Status |
|---|---|---|
| 0 | Look at the 3 zips, report | DONE |
| 1 | Terrain: empty land, grass, approximate hills, Major_River, sea, border wall, test road/river/lakes removed | DONE (user confirmed it runs in the browser) |
| 2 | Flat road + cars | 2a DONE (one straight flat road), 2b DONE (small grid + corner patches, waiting for user's browser OK), 2c TODO (cars check) |
| 2c-HUD | Coordinate readout (X Y Z + lat/lon + division) | DONE (waiting for user's browser OK; district needs a district shapefile) |
| T1 | EVCity ground look (textures + shader) on the Bangladesh terrain | DONE (waiting for user's browser OK) |
| T2 | Sea: horizon sea (flat sea to the horizon, from the map's sea mask) + offshore sea floor shape | DONE (waiting for user's browser OK) |
| 3 | Move all EVCity components into Bangladesh, rename, no EVCity left | TODO. User asked (2026-12-01) to bring ALL EVCity terrain first: plan T1-T5 in section 7b |
| 4 | Khulna facilities (AI design, from the ROW layer) | TODO |
| 5 | Full run, fix errors, final full zip | TODO |

## 6. Step 2 - flat road + cars (micro-steps, zip after each)
- 2a: ONE straight flat road through Khulna (start with ~2 km, x/z in `Config.roads`), terrain flattened under it (shoulders blend like the old test road). The old code is in the ORIGINAL `Bangladesh_full_v0_2.zip`: `game/src/world/WorldManager.ts` `buildTestRoad()` and `BdTerrain.roadWeight()/roadDash()`; both were deleted in Step 1. Put the new code in `game/src/roads/` (road list -> weight function -> ribbon mesh per chunk, LOD <= 2), keep `BdTerrain.surfaceAt()` (0 ground, 1 asphalt, 2 gravel; `vehicles/Vehicle.ts` reads it) and `roadWeight()` as the two hooks.
- 2b: a small flat road grid (a few crossings, lane dashes), still hand-written data, no junction art.
- 2c: cars: `Engine.parkStartFleet()` already parks sedan, jeep, auto, rickshaw, bus at START.x + 36 (F to enter, N to call). Check they drive and stay on the flat road, brake, steer, no falling through terrain; check driving into a river / the sea does not crash (`vehicles/CarWater.ts`).
- Acceptance: `test:stream` passes with a new road-flatness check, user drives a car in the browser.

## 7. Step 3 - EVCity components -> Bangladesh (rename everything)
- Source = `evcity-full/src/` (967 src files). Port order and method: `MODULE_INVENTORY.md` (groups 1-9). Folder sizes: engineering 267, roads 114, buildings 60, evlab 53, interchange 30, ui 26, traffic 23, vegetation 20, mall 20, vehicles 19, trains 19, terrain 18, i18n 17, rail 15, water 14, farm 14, combat 14, airplane 13, ships 12, signs 11, power 11, people 11, missions 11, export 10, airport 9, agro 9 ... (rain / weather, car water, base vehicles are ALREADY in `game/`).
- One group per micro-step, zip each. Each ported module: copy -> English texts into `i18n/en.ts` -> **replace fixed EVCity coordinates with Bangladesh placement (Khulna first)** -> add to `core/Engine.ts` -> typecheck + test + build.
- Add `Config.animations.enabled` (default false) at the first port for traffic / people / trains / planes / ships / site machinery (code in, animation off, as the user decided earlier).
- Because the map is 450 x 650 km, a site is placed near Khulna (x, z within ~15 km of (0, 0)) unless the user gives real coordinates. Keep every site placement in one `Config` list so it can be moved.
- **EVCity names still inside `game/` (rename in the first step that touches them):** `core/BootTimer.ts` (log text, localStorage key `evcityBoot`), `core/Engine.ts` comment, `vehicles/EVCityLogo.ts` (file name -> `BrandLogo.ts`, update the import in `VehicleModel.ts`), `vehicles/Cockpit.ts` (text 'EVCity'), `VehicleSpec.ts` and `VehicleModel.ts` (comments + labels: "EVCity Volt GT / Volt R / EVHypar / SUPRIM", logo marks, 'EVCity Suprim' label), `VehicleManager.ts` comment. Pick one Bangladesh brand word and use it everywhere; ask the user once if unsure.
- Done check for Step 3: `grep -ril evcity game/ ` is empty (also manifest, index.html, docs, localStorage keys, file names), and the final zip has no `evcity-full/` and no `reference/evcity/` folders. Keep those two folders in the working repo only while porting.

## 7b. Step 3 first part: EVCity terrain -> Bangladesh (user request 2026-12-01: "EVCity er jotogula terrain ase sob gula Bangladesh game e ano")
Source `evcity-full/src/terrain/` (18 files), `vegetation/` (20), `water/` (14). One micro-step each, zip after each, STOP for his OK:
- T1 ground look: `GroundTextures.ts`, `TerrainMaterial.ts`, `TerrainMeshData.ts`, `TerrainChunkBuilder.ts` (EVCity ground shader / textures on the Bangladesh terrain; keep `BdTerrain` heights, roads weight, rivers).
- T2 DONE (v0.7, see Done log; `SeaAll.ts` seabed noise ported as `terrain/SeaBed.ts`; `BigWater.ts` NOT ported: it is EVCity-only fixed lake polygons + river widening, ideas only for T4) - was: sea + far horizon: `water/HorizonSea.ts`, `terrain/SeaAll.ts` (only the generic sea, NOT the EVCity-specific islands `Island.ts`, `SeaIslands.ts`, `SeaAllIslands.ts`), `BigWater.ts`.
- T3 vegetation: grass (`GrassManager`, `GrassPlacement`, `GrassAssets`, `GrassTextures`, `WindGust`), trees (`Tree*`, `PalmAssets`, `LakeTree`), rocks (`Rock*`). Placement must come from the Bangladesh map (land / river / hill), not EVCity coordinates; density from Quality presets.
- T4 water look: `WaterMaterial`, `WaterWaves`, `WaterChunkBuilder`, underwater (`Underwater`, `GodRays`, `WaterParticles`, `SplashRings`), marine life / seabed (`MarineLife`, `ReefFish`, `SeabedDecor`, `BigMarine`), `RiverNetwork` ideas for small rivers (needs river data).
- T5 EVCity-only terrain (`ResidentialAreas`, `ResidentialFlat`, `Island*`, `Homesteads`, `PlotTrees`): not ported as is (fixed EVCity coordinates); only re-used when Step 4 needs them.
Each step: rename EVCity words, English texts in `i18n/en.ts`, typecheck + test:stream + build.

## 8. Step 4 - Khulna facilities
- Layout seed: `data/khulna_row_game_m.json` (33 ROW polygons in game metres around (0, 0): lot / right-of-way outlines). Use them for roads, plots and the water-supply / sewerage style facilities (KWASA = Khulna Water Supply and Sewerage Authority).
- Claude designs the facilities itself (roads, buildings, port / facility pieces from the Step 3 catalogue), marks them as generated, keeps all positions in one Config list. Show the user a plan image / list first, then build in micro-steps, zip each.

## 9. Step 5 - full run + final zip
- `npm ci`, `npm run typecheck`, `npm run build`, `npm run test:stream`, start the dev server headless if possible, then ask the user for the browser result. Fix errors. Final full zip `Bangladesh_v0_N.zip` (no EVCity files). Update README, this file, and the GitHub Actions note.

## 10. Known limitations (after Step 1)
- Hills approximate (no DEM); only Major_River water (small rivers missing); far horizon: sea is done (T2 HorizonSea), far LAND is still one flat green plane; chunk water uses one level per chunk (river mouths may be off by ~0.3 m); map rasters use ~45 MB RAM in the browser (heavy on phones); no buildings, trees, grass blades or roads yet (Step 2+ / MODULE_INVENTORY groups 1, 4, 5).

## 11. Done log
- v0.7 Step T2 sea (`Bangladesh_StepT2_v0_7.zip`, on top of T1): (1) `water/HorizonSea.ts`: flat sea (y = 0) for the whole Bay of Bengal beyond the loaded chunks, built once (~0.2 s, ~70k quads, 280k vertices) from the map's sea mask by the new `BdMap.seaCoast()` (nearest pixel; sea = not Bangladesh land, not foreign land, coast side). 500 m cells; a cell is drawn if any of 5 sample points is sea (over-covering land by < 1 cell is harmless: ground >= 1.2 m hides it, far away there is only the fake plane); within 4 km of the coast one quad per cell with depth fading to 0 at the shore, farther out up to 16 cells merged (deep); the mesh goes 150 km past the raster edge (sea continues where the edge pixel is sea). It shares the water shader (a copy of the material with a patch, uniforms shared) and has a HOLE round the player: discard < 900 m, alpha fades in to 1000 m (chunks load to 1000 m and draw the real water there). Config: `Config.horizonSea` (`enabled` false = old look). (2) `WorldManager`: far ground plane now has `depthWrite: false` + `renderOrder -500` so the horizon sea shows over it even when the fake plane is higher than y = 0 (camera on land > 3 m). (3) `terrain/SeaBed.ts` (the old city game's sea floor noise: regional depth, shelves, banks, ridges, trenches, sandbars) used only as a depth multiplier 0.35..1.35 of the sloping floor, none up to 2.5 km from the coast, full at 6 km (`Config.terrain.seabedVarStartM / seabedVarFullM`); the Bangladesh shelf stays shallow (no trench), NOT surveyed, decoration. Tests added (horizon quads, faces up, covers Bay / not Dhaka / not India / not Khulna, goes beyond the raster, hole follows the player, shader patch, seabed exactly old near the coast, factor range, deterministic). Typecheck, build, test:stream pass. NOT seen in a browser: check (a) from a coast / boat / low sea view the sea reaches the horizon (fog colour), no green plane over the sea; (b) the ring at ~900-1000 m from you: no visible seam or double layer; (c) F12 Console: shader errors? (d) no flicker where the horizon sea meets the coast. Known: horizon sea is flat (no waves in the mesh, shading only), no shore foam far away, the hole is a circle (a fast car may outrun chunk loading: then a gap shows the fake far plane for a moment); rivers are not part of it (land in the mask); the 12 km playable wall at sea is unchanged.
- v0.3 Step 0: three zips inspected (report in `Bangladesh_Step0_v0_3.zip`).
- v0.6 Step T1 ground look (`Bangladesh_StepT1_v0_6.zip`, on top of 2c): `terrain/GroundTextures.ts` (4 tileable ground textures painted on a canvas at start: grass blades, soil + pebbles, layered rock, rippled sand; ~0.3 s; copied from the old city game, no EVCity words left) and `terrain/GroundMaterial.ts` (MeshLambertMaterial + shader patch: grass with yellow-green patches, brown soil patches, forest green on hills (hill height > 25 m above the plain), bare rock on steep hill ground and the high ridges, narrow sand beach (h < ~1.2 m), rippled / dark sea floor, silt on river beds and banks, gravel on the road shoulder, texture detail that fades with distance, rain-wet patch via `patchWet`). No snow (Bangladesh has none). `WorldManager.buildChunk` writes the per-vertex attribute `aGround` (x river cover, y road weight, z hill height above plain); the floating origin is passed each frame (`setOrigin`) so noise / textures stay put in the world. Headless test has no `document`: it falls back to plain vertex colours (the old `colour()` is still the fallback and still fills the `color` attribute). GLSL was compiled with glslangValidator (both shaders OK) but NOT seen in a browser: the first browser run must be checked (F12 Console: shader errors?). Known: no fade-in of new chunks (EVCity had a dithered one); no caustics / underwater look (T4); roads' gravel shoulder is 1 vertex wide at LOD 0 (5 m step), so it looks soft. Limits for tuning: soil patch amount `smoothstep(0.64, 0.84, soilN)` and the grass colours in `GroundMaterial.ts`.
- v0.5 Step 2c-HUD (`Bangladesh_Step2c_v0_5.zip`, on top of the 2b zip): top-right readout `ui/CoordHud.ts` (F2 shows / hides, default on): `X 123.4  Y 3.2  Z -45.6` (game metres, x east, z south, y = height above sea level of the player's feet / the driven car / the free camera), latitude / longitude (`geo/GameGeo.ts`, inverse UTM 46N, origin from `bd_meta.json originUtm46N`, error < 1 m), and the place name: `<Division> Division` (or `<District> District, <Division> Division`), `Bay of Bengal` over the sea, `Outside Bangladesh` on foreign land. Names come from `public/data/bd_regions.json` (8 divisions, simplified polygons, ~267 KB, made by `tools/preprocess/make_bd_regions.py data/shapefile/BD_Map game/public/data/bd_meta.json game/public/data/bd_regions.json`); `terrain/BdRegions.ts` does the point-in-polygon, `BdMapLoader.loadBdRegions()` loads it (a missing file is not an error). **DISTRICTS: the supplied shapefiles have divisions only (8). To show the district, the user gives a district shapefile (64 districts, UTM 46N or any CRS with .prj); run the same script with `<folder> <meta> game/public/data/bd_districts.json <layer> <name field> district` (the script takes layer / field / level as arguments 4-6; reproject first if it is not UTM 46N) and the HUD picks `bd_districts.json` up with no code change.** Borders are simplified to ~60 m: good for a label, not for gameplay. Tests added (lat/lon vs pyproj for origin, Dhaka, Sylhet, Cox's Bazar; division names at 5 cities; sea; India). Not seen in a browser.
- v0.4 Step 2b (`Bangladesh_Step2b_v0_4.zip`): `Config.roads.list` now has 7 roads (khulna-main x=24; khulna-west x=-800; khulna-east x=800; 3 cross roads z=-1000 / 0 / 1000 from x=-1600 to 800; khulna-bend = 3 bends near z 1500..2300). All dry, all at x <= 800 (river from x ~ 1300). `RoadNetwork.ts`: (1) **BUG FIX from 2a: the ribbon, dash and (new) corner patch triangles were wound clockwise seen from above = faced DOWN, so the road was culled / invisible from above; now counter-clockwise (faces up), verified by test**; (2) round patch (16-gon, road half width) on every bend, so no gap on the outside of a corner; (3) centre dashes are left out where another road crosses (`onOtherRoad`). `scripts/stream-test.ts`: new checks (all roads flat + dry incl. gravel edges, 4 asphalt arms at the crossing, no dash in the crossing, ribbon faces up, bend patch exists); the old surface test point moved to z=300 (z=0 is a crossing now). Typecheck, build, test:stream pass. NOT seen in a browser: user to check the grid (roads visible? crossings clean? bends smooth?). Known: crossings are plain overlaps (no junction art, no stop lines), road ends are square, no kerbs.
- v0.3 Step 2a: `game/src/roads/RoadNetwork.ts` (road polylines -> ground levelling weight + ribbon / dash mesh per chunk), `Config.roads.list` (one road `khulna-main`: x = 24, z -2000..2000, 14 m + 4 m shoulders, surface = plain + 0.35 m), `BdTerrain.roads / roadWeight / surfaceAt`, WorldManager draws the ribbon (LOD 0-2) and dashes (LOD 0-1). Test: road flat + dry, surfaces, mesh in chunk (`Bangladesh_Step2a_v0_3.zip`). River is ~1.3 km east of the start (x ~ +1300), so keep new roads out of x > 1000 near Khulna. Known: corners are not joined (gaps at polyline bends) - fix in 2b if bends are needed.
- v0.3 Step 1: terrain from the shapefiles (`Bangladesh_Step1_v0_3.zip`), GitHub Actions deploy (`Bangladesh_Action_v0_3.zip`), run-ready packages, this handoff.

# ===== end of USER PLAN HANDOFF =====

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
