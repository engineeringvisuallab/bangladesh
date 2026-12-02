# HANDOFF - SHIMABARI UNION (Bangladesh game) - READ THIS FIRST, it is self-contained
Version v0.37 (W1 highway width engine, see CHANGES_W1_BN.md). Age: v0.36 (2026-12-02). **ROAD + RAIL MASTER PROMPT (user er dewa, 17 handoff) + 4 reference chobi ei handoff e jora: dekho section "ROAD + RAIL MASTER PROMPT" (niche) + `docs/ROAD_RAIL_MASTER_PROMPT.md` + `docs/ref_road_rail/`.** Age: v0.35. **RD-2 DONE: ek road system puro desh (city / open 3-10 m / hill), Shimabari alada na, game e `roads/prof` pore `RoadBed.ts` (fill + cut). Dekho `CHANGES_RD2_BN.md`, `docs/ROAD_RIVER_LOGIC_BN.md` (RD-2 UPDATE). Shimabari road package bed (SH-3b) bad.** Age: v0.34. **Notun track: RD (road + river design, puro desh) - `docs/ROAD_RIVER_LOGIC_BN.md` pore nao; RD-1 + RD-1b DONE (highway 3-10 m, village 0.5-2 m = user er songkha).** Je kono notun chat / AI ei file pore kaj chalate parbe. **Age SH-1b (mosaic fix, `Shimabari_UP.pdf` lage), tarpor SH-3b.** SH-2a / 2b / 3a kora, user er browser dekha baki. Kono kotha user ke abar jiggesh korte hobe na (niche "Open questions" chara).

## 0. Ek line e
User er bari **Shimabari Union** (Bogura, Rajshahi division) ke Bangladesh game e **realistic** kora. Prothome ei union, tarpor baki desh. Game = browser (Vite + three.js + Rapier), repo `bangladesh-open-world` (`game/`, `tools/`, `data/`, `docs/`). Shob ager Bangladesh kaj: `PROJECT_STEPS.md` (v0.27, section 5 status table, section 5b rules).

## 1. User er sathe kaj korar niyom (shob step e)
- **Banglish**, short. Age bolo ki korcho, tarpor koro. Game er text English (`game/src/i18n/en.ts`), docs Banglish.
- **Ek step = ek micro-step.** Shesh e zip dao, tarpor **STOP, user er "OK" er opekkha**. Nijer theke next step shuru korbe na.
- **Prottek step e zip**: shudhu **changed / new file**, repo er same folder path e (user copy kore boshabe). Naam **version diye**: `Bangladesh_<Step>_v0_N.zip` (ager zip: v0.27, tai next v0_28). Full game zip tokhon i dao jokhon user chay / Step 5. `present_files` diye dao, shesh e boro postamble nai.
- Handoff update kora: prottek step er shesh e `PROJECT_STEPS.md` (status table + Done log + version line) ar ei file er section 6 (status) update koro.
- AI browser khulte pare na. `cd game && npm install && npm run typecheck && npm run build && npm run test:stream` chalate chesta koro; na parle bolo ("browser e chalano hoyni"). User browser e dekhe "OK" bole ba screenshot / F12 Console text pathay. **Sotti kotha bolo**: ja test hoyni seta test hoyeche bole dabi korbe na.
- User er bhasha: "uchu / nichu", "jhapsa", "OK", "BUG THIK ASE". Se Street View photo / screenshot pathay: seta reference.

## 2. Realism rules (SHOB SH step e auto lagbe) - shar
Poro text + photo caption: `docs/SHIMABARI_REF_BN.md` (12 photo `docs/ref/shimabari/ref_01..12.jpg`, shob Shimabari union er). Songkha gulo ANUMAN, `Config` e rakho, estimate e `"e": 1`.
- **Road uchu**, step by step (RD-1b, user er kotha: Bangladesh er road onek uchu): highway **3-10 m** (typical 4.5) > regional 2-7 > upazila 1.2-4 > village road **0.5-2 m** > kacha > footpath > jomi / pukur. Purono +1.8 / +1.0 / +0.5 / +0.2 (SH-0) bhul / kom chilo; `game/public/data/road_design.json` ei shotti. Cross-section: road top -> shoulder -> dhal (1:2) -> drain / jomi.
- **Railway uchu** (bandh ~+2.0 m, dhal 1:1.5).
- **Nodi gobhir** (choto ~4 m, boro ~14 m, Shimabari nodi ~5-6 m), par uchu. Pukur 2-3 m gobhir.
- **Ghor-bari**: gramer bari plinth = **road er level e**. **Highway er pashe bari / dokan highway er cheye aktu nichu** (0.5-1.5 m niche).
- Satellite = shudhu ground er base rong. Road, ghor, gach, pukur = game er nijer 3D object. Street View photo texture hishebe use kora jabe na (shudhu reference).

## 3. Data ja ekhon repo te ache (SH-1 result, v0.27)
| Ki | Kothay | Note |
|---|---|---|
| Satellite chunk tile | `game/public/data/shimabari/sat/s_<cx>_<cz>.jpg` (155 ta, 15 MB) | 500 m chunk, 1000x1000 px, JPEG q80, **0.5 m/px**. cx -8..7, cz -390..-377. Pixel (0,0) = north-west. Chunk (cx,cz): game x in [cx*500, +500), z in [cz*500, +500) (`world/WorldGrid.ts`) |
| Tile index | `game/public/data/shimabari/sat_index.json` | `tiles: [[cx, cz, coverage], ...]` (coverage 0..1: atlas er baire ongsho mean colour), affine game->UTM45, mosaic origin |
| Union boundary | `game/public/data/shimabari/sat_lines.json` -> `union_polygon` | ek ta ring, game metres, 1098 pt, 20.78 km2, ~1.5 m accuracy |
| Preview | `docs/shimabari_sat_preview.jpg` | 2 m/px, tile grid + boundary |
| Tool | `tools/preprocess/make_shimabari_sat.py` | stage: `mosaic`, `tiles`, `lines`, `preview` (command file er matha e) |
| Details | `CHANGES_SH1_BN.md` | |
- Union centre ~ game (150, -192400); extent x -3883..3863, z -194704..-188530 (boundary), atlas x -4116..4031, z -194880..-188325.
- **Coordinate**: game x east, z south (m), origin = Khulna centre = UTM46N (145087.805 E, 2529535.377 N) (`bd_meta.json` `originUtm46N`). Shimabari PDF = **UTM 45N** (PDF GCS WKT). Game grid UTM45 theke **~2.5 degree ghora**, scale 0.99923; affine fit error 0.34 m. Conversion: pyproj `32645 -> 32646`, tarpor `x = E - 145087.805`, `z = -(N - 2529535.377)`. `game/src/geo/GameGeo.ts` e lat/lon <-> game helper ache (age dekhe nao).
- Raw mosaic (587 MB, UTM45, north up, 0.5 m/px) repo te **nai**. Dorkar hole PDF theke abar banano (3 min): `python3 tools/preprocess/make_shimabari_sat.py mosaic Shimabari_UP.pdf work/` (resumable, `work/progress.txt`). PDF user er kache (`Shimabari_UP.pdf`, 266 MB, 116 page); lage na jotokkhon tile gulo thik.
- Satellite er **sotti resolution**: PDF pixel 0.1 m, asol detail ~0.5 m. Kache theke jhapsa. Chhaya (gach / ghor) chhobi te baked.
- Atlas er lal line = page index grid (ignore). Cyan = union boundary.
- Absolute georeference (Esri) ar road (OSM) er shathe milano **ekhono check kora hoyni** (SH-3).

## 3b. KNOWN BUG (SH-3a)
Satellite tile e ~8 m strip e shear / sawtooth ache (ghor, highway dhar tukro tukro). Karon anuman: `make_shimabari_sat.py page_image()` bbox x + transform ignore kore. Fix = PDF theke abar (SH-1b). Tile format same thakbe. Details: `CHANGES_SH3A_BN.md`.

## 4. Game code er jaygagulo (ami ja dekhechi; baki nije pore nao)
- **Package (SH-2b)**: `game/src/world/UnionPackage.ts`. SH-3 / 4 / 5 `worldManager.unionPackage.register({cat, maxLod, build})` diye builder dibe; format `docs/SHIMABARI_PACKAGE_BN.md`; data script `tools/preprocess/make_shimabari_pkg.py` (`Package.put`, game metre input).
- **Satellite (SH-2a)**: `game/src/world/SatelliteLayer.ts` (fade mask, tile cache, overlay material). `WorldManager.attachSatellite()` chunk build er shesh e chalay; overlay = extra mesh, same terrain geometry. Switch key 9 / `Config.shimabari`. Notun per-chunk jinish (package, SH-2b) ei vabe chunk group e boshao.
- Chunk build: `game/src/world/WorldManager.ts` (~line 440-500: terrain mesh, road surface `rl.buildSurface`, event `chunk:loaded`). Ground material: `terrain/GroundMaterial.ts` + `GroundTextures.ts` (4 texture shader). Height: `terrain/BdTerrain.ts` `heightAt(x,z)` (DEM `BdDem.ts`, rivers carved), `Config.terrain.*`.
- Roads: `roads/RoadLines.ts` (real road centre lines, flat surface, auto bridges), `roads/RoadNetwork.ts`, data `game/public/data/roads/r_<cx>_<cz>.json` (tile, `tools/preprocess/make_bd_road_tiles.py`), `bd_roads.json`. Rail: `rail/RailLines.ts`, `bd_railways.json`. Trees: `vegetation/TreePlacement.ts`. Water: `water/*`, `terrain/Lakes.ts`. HUD: `ui/CoordHud.ts` (user X Y Z dekhe), `ui/GotoPanel.ts` (key 0: union e jump, "Shimabari" union dropdown e ache).
- Config: `game/src/core/Config.ts` (shob songkha ekhane). Test: `game/scripts/stream-test.ts`. Sandbox e `typecheck` / `build` age sob shomoy cholto na (type package bhanga); ja cholte pare seta chalao.

## 5. Step plan (prottek ta = ek ba kichu micro-step, shesh e zip + OK)
**SH-2a - satellite game e (user nijer bari dekhbe).** Union er chunk e ground er upor satellite tile texture (`sat_index.json` + lazy load per chunk, dispose, cache). Union polygon er baire / coverage < 1 e ager ground look e fade. Kache gele ground detail texture mishabe (jhapsa kombe). Switch: `Config.shimabari.satellite` (on/off, key ba menu). Acceptance: GotoPanel diye Shimabari e jao, ground e satellite dekha jay, chunk e seam nai, memory barena (tile dispose). **Prothom kaj**: WorldManager / GroundMaterial pore dekho, kon jaygay per-chunk texture dhukano shobcheye shoja.
**SH-2b - union package schema.** Ek category list (roads, water, buildings, trees, fields) + chunk file format + `docs/SHIMABARI_PACKAGE_BN.md` + converter skeleton `tools/preprocess/make_shimabari_pkg.py`. Chunk file `game/public/data/shimabari/pkg/p_<cx>_<cz>.json` (shob category ek file e, short key). Manifest `pkg_index.json`. Notun data = script abar chalano, shob category ek shathe update. Acceptance: empty package load hoy, streamer e boshe.
**SH-3 - roads.** Game er existing road (`roads/r_*.json`, OSM) union er moddhe package e; **age** satellite er shathe offset check (road line satellite er upor draw kore chobi dekho; offset thakle bolo + ek ta shift / warp dao). Tarpor embankment (section 2): terrain road er niche level kore dhal, class onujayi uchute. Highway N5 (Chandaikona flyover er kache) alada: flyover pillar (ref_01..03). Union / village road class: satellite o photo theke. Collision, bridge (Kaliakoir bridge ref_09/10) ager auto bridge reuse.
**SH-4 - nodi, khal, pukur.** Satellite theke pani (sobuj / kalo) detect + `Major_River` + user correction; nodi bed gobhir, par uchu; pukur 2-3 m; Kaliakoir nodi + choto bridge. Existing: `BdTerrain` river carve (`riverDepth`), water chunk builder.
**SH-5 - ghor-bari, gach, jomi.** Ghor footprint: satellite theke auto-detect (approximate) **ba user er building data**. Plinth rule (section 2). Gach: road er dhare lombha gach (Shimabari alada rule, T3b er "road theke 4 m dure" rule ekhane bodlano lagbe), bari te aam / kola / narkel. Dhan jomi = shobcheye nichu. Ghor er type photo (ref_06, 11, 12) theke. Existing EVCity building / tree model reuse koro (`MODULE_INVENTORY.md`).
**SH-6 - puro union stream + test.** Sob mile run, fps, memory, seam, final full zip.
- User correction process: user screenshot + HUD er X Y Z pathay ("ei ghor ekhane na", "road ta ekhane bhul"); AI fix kore `"e": 1` thik kore.

## 6. Status (update koro prottek step e)
| Step | Status |
|---|---|
| SH-0 rules + 12 photo handoff (v0.26) | DONE |
| SH-1 satellite mosaic, 155 tile, union polygon (v0.27) | DONE (user OK) |
| SH-2a satellite game e (v0.29, `world/SatelliteLayer.ts`, key 9, `Config.shimabari`, `CHANGES_SH2A_BN.md`) | DONE (typecheck + build OK, browser e dekha hoyni, user "OK" / screenshot ashbe) |
| SH-2b package schema (v0.30, `world/UnionPackage.ts`, `docs/SHIMABARI_PACKAGE_BN.md`, `CHANGES_SH2B_BN.md`, `npm run test:pkg`) | DONE (typecheck + build + test OK, browser e dekha hoyni, kichu ankhe na) |
| SH-1b mosaic fix: strip shear / sawtooth (`CHANGES_SH3A_BN.md` Result 2). User `Shimabari_UP.pdf` upload korbe | TODO <- next |
| SH-3a road vs satellite offset check (no code): ~3-5 m, shift lagbe na | DONE (user OK baki) |
| SH-3b roads package data (237 piece, `make_shimabari_roads.py`) + embankment (`world/RoadBed.ts`, `Config.shimabari.bed`, `CHANGES_SH3B_BN.md`, `npm run test:bed`) | DONE (typecheck + build + test OK, browser e dekha hoyni, user "OK" / screenshot ashbe) |
| SH-3c flyover N5, road width, drain | TODO (optional) |
| RD-1 / RD-1b road profile solver, puro desh, real Bangladesh height (v0.33 / v0.34, `tools/preprocess/make_road_profiles.py`, `game/public/data/road_design.json`, `CHANGES_RD1_BN.md`, `... selftest game/public/data`) | DONE (python, 28/28 check, Shimabari + Chattogram hill; game ekhono pore na) |
| RD-2 game e profile pora, `RoadBed.ts` puro desh e (fill + cut + overlap), 3 zone (city / open / hill), `make_road_zones.py`, puro desh `roads/prof` | DONE (python 30/30, typecheck, bed-test; browser e dekha hoyni, user "OK" ashbe) |
| RD-3 bridge / culvert / approach ramp, flyover list | TODO <- next (RD track, RD-2 er user OK er por) |
| RD-4 / RD-5 nodi depth model (width, depth, pani surface, bank, confluence) | TODO (OSM waterway data lagbe) |
| RD-6 rail + puro desh test | TODO |
| SH-4 nodi / khal / pukur | TODO |
| SH-5 ghor, gach, jomi | TODO |
| SH-6 full stream + test | TODO |

## 7. Open questions (shudhu proyojon hole, ek ta kore)
- SH-5 shuru korar age: user er kache **building footprint data (shapefile / geojson)** ache kina (na thakle satellite theke auto-detect).
- Cyan line union boundary (confirm hoyeche prai); red line = page grid.
- Satellite er kache-ta jhapsa: user ki kono bhalo resolution er chhobi / source pabe? (na pele ground detail texture diye cholbe.)

## 7. Environment sotorkota (je AI sandbox e kaj kore)
- Background process (`nohup ... &`) tool call er por **mere jay**. Boro kaj ~100 s er tukro e foreground e chalao, resumable rakho (mosaic stage ta shei bhabe lekha).
- RAM ~4 GB, 1 CPU, disk ~10 GB free. `pip install --break-system-packages pymupdf pyproj shapely` (cv2, numpy, pillow ache). Network shudhu pypi / npm / github; overpass / OSM / Google nai.
- PDF theke chhobi: `fitz` (PyMuPDF) `page.get_image_info(xrefs=True)` diye strip bbox, 59 strip / page (6800x78 px, 300 ppi), 1 px overlap.
- Zip: `zip -r <name>.zip <changed paths>` `/mnt/user-data/outputs/` e, `present_files`.

## 8. Notun chat e user ki korbe
1. Notun chat e likhbe: **"Shimabari kaj: HANDOFF_SHIMABARI_BN.md pore SH-2a koro"** (ba jei step).
2. Upload: **repo er latest full zip** (bangladesh.zip + SH0 / SH1 / ... changed zip gulo er file copy kore boshano) **ba** shudhu `bangladesh.zip` + shob SH zip (AI sob upor upor copy kore nibe, same path). `Shimabari_UP.pdf` lagbe shudhu jodi mosaic abar banate hoy.


## ROAD + RAIL MASTER PROMPT (v0.36, user er dewa) - RD track er porer kaj ei prompt onujayi
Puro prompt = `docs/ROAD_RAIL_MASTER_PROMPT.md` (width table RHD / LGED, width priority engine, rules, 17 handoff). Reference chobi = `docs/ref_road_rail/ref_01..04` (README te ki ache likha). **Rule: ek handoff, user er OK chara porer ta na; existing feature delete na; random road / railway / fake official width na; gauge anuman na; GIS source overwrite na.**
**Ekhon obostha (ei prompt er handoff er shathe milano, shudhu jeta sotti kora hoyeche):**
| Prompt handoff | Ekhon |
|---|---|
| 01 architecture, 02 GIS attribute, 03 CRS | Ongsho kora: road = OSM tile (`roads/r_*.json`, key c / m / h / l / p, names, `index.json` highway type), railway = `bd_railways.json` (+ `data/railways/railways.geojson`), game x east z south origin Khulna (`GameGeo.ts`). **Road shapefile / SHP attribute poro dekha hoyni** (zip e shudhu OSM tile ache, shapefile na). Save system alada dekha hoyni. |
| 04 classification DB, 05 width engine | **W1 DONE (v0.37, shudhu highway = motorway / trunk / primary)**: `public/data/road_width.json` (database), `tools/preprocess/make_road_widths.py` -> `roads/width_hw.json` (13 458 line), `roads/RoadWidth.ts`, `RoadLines.ts` (per-line half width, shoulder, lane marking). Dekho `CHANGES_W1_BN.md`. Baki class (secondary ... village) ekhono purono class half width = W2. Purono plan (ager TODO text):  Ekhon width = `Config.roadLines.surface.halfWidth` [8, 4.5, 3.5, 2] (4 class, anuman). OSM `l` (lanes) tile e ache: motorway 92 %, trunk 53 %, primary 23 %, secondary 12 %, tertiary 4 % km e (value mostly 2; 4 = 268 line, 12 = 4 line). Plan: width = priority engine (measured > design type > lane tag > class default > fallback) + naam diye hand override table (jemon "Dhaka - Bogura Highway" = 4 lane, 300 feet = 12 lane) + provenance (`width_source`, `confidence`) prottek segment e. |
| 06-08 geometry (2 / 4 / 6 lane, rural) | Ekhon shudhu flat asphalt ribbon (`RoadLines.buildSurface`) + RD-2 road bed (embankment / cut). Divided carriageway, median, marking, drain, service road nai. |
| 09 intersection, 10 bridge / culvert | Auto bridge ache (pani dekhe), real bridge / culvert / flyover nai = RD-3. Intersection alada kora nai. |
| 11-12 railway, station, crossing | `rail/RailLines.ts` + `bd_railways.json` (gauge + station) ache (R1), 3-rail dual gauge, sleeper / ballast / station building / crossing **ekhono dekha / kora hoyni**. |
| 13 terrain + DEM | **DONE (RD-2)**: 3 zone (city / open 3-10 m / hill), `RoadBed.ts` fill + cut, `roads/prof` puro desh. Railway embankment nai. |
| 14 chunk + LOD | Road tile on-demand load + terrain chunk LOD ache. Tile unload nai (RD-6). |
| 15 editor, 16 validation, 17 save | TODO |
**Reference theke dekha jay (chobi):** (1) divided highway = majhe guardrail + kerb + gach lagano median, pashe alada service road (rickshaw / CNG / dokan), dhulo shoulder (ref_02, ref_03, ref_04). (2) flyover ramp = majhe hold-black kerb + metal barrier, white edge line (ref_03). (3) width / cross-section songkha ref_01 / ref_04 te (user er table er shathe mile; illustration, official verify kora na).
**Khola prosno / sotti kotha:** LGED 2021 table "verify kore nao" bole ache, ami online dekhte pari na, tai user er table jemon ache temon rakha (verify baki). Shob songkha ESTIMATE jotokkhon survey / inventory data na ashe.
