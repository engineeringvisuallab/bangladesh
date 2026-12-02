# SH-3b - roads package data + embankment (v0.32)

## Ki korlam
1. **Data**: `tools/preprocess/make_shimabari_roads.py` - OSM road tile (`game/public/data/roads/r_*.json`) theke union er road package er category **r** e boshalo. 97 line -> **237 piece, 61.9 km** (highway k0: 33 piece, union k1: 4, village k2: 200, footpath k3: 0 - OSM tile e trail nai), 6 OSM-bridge piece (`br: 1`). Union polygon + 160 m baire porjonto. Prottek piece **ek chunk e** (pore er chunk er prothom point soho, jeno join thake), tai game ke shudhu 3x3 chunk file dekhte hoy.
   - `k` class OSM highway type theke (motorway/trunk -> 0, primary/secondary/tertiary -> 1, unclassified/residential/service -> 2, track/path -> 3), `w` = game road class er width (2 x halfWidth), `h` crown height = **1.8 / 1.0 / 0.5 / 0.2 m** (rule 2a), `n` naam, `e: 1` (shob ANUMAN).
   - `hs` (notun, optional): prottek point e 0..1, union er baire 120 m er moddhe embankment ta 0 te namiye ane (`Config.shimabari.fadeM` er moto).
   - 118 chunk file (age 117; 1 ta notun chunk shimanar baire road er jonno) + `pkg_index.json`. Baki category (w, b, t, f) chhuye na.
2. **Game**: `game/src/world/RoadBed.ts` (NEW) - terrain **road er niche / pashe uthay**: flat crown (road width / 2) -> shoulder 1.5 m (0.1 m nichu) -> dhal **1:2** -> natural ground. **Shudhu fill** (max(natural, embankment)). Pani te na, bridge (`br`) er niche na, nodi er par e fade (`riverFade`).
   - `terrain/BdTerrain.ts`: `sample()` = `sampleBase()` (ager sob) + embankment. Tai chunk mesh, Rapier ground, gari, gach, road ribbon shob **ek-i height** dekhe. Road ribbon ager moto ground er upor boshe (code same), ekhon ground ta uchu.
   - `world/WorldManager.ts`: chunk build er age package file gulo (3x3 chunk) ashar opekkha (`roadBed.ensure`), road tile er moto. Package na thakle / manifest na ashle (failed) opekkha kore na.
   - `world/UnionPackage.ts`: `PkgRoad.hs`, `failed` flag.
   - `core/Config.ts`: `shimabari.bed = { enabled, hMul, defaultH, shoulder, camber, slope, riverFade }`. **Tune korte**: `hMul` (shob road er height ek shathe), `slope` (2 = 1:2), `shoulder`.
3. Test: `npm run test:bed` (NEW, 28 check: crown, shoulder, 1:2 dhal, class step 1.8 > 1.0 > 0.5 > 0.2, bridge, taper `hs`, pani, `ensure()`, real package: 73 highway point ~1.8 m, 475 village point ~0.5 m). `test:pkg` update (package ar empty na).

## Test result (sandbox)
- `npm run typecheck` OK, `npm run build` OK, `npm run test:bed` 28/28, `npm run test:pkg` all ok.
- `npm run test:stream`: **ager moto 5 ta FAIL** (centre dash, ribbon faces up, bend corner patch, Bandarban hill, road file count) - SH-3b er sathe somporko nai.
- **Browser e chalano hoyni.** Tumi dekhbe.

## Ki dekhbe (browser)
- Key 0 -> Shimabari e jao. N5 highway ~1.8 m uchu, dui dhare dhal; village road ~0.5 m uchu; jomi nichu.
- Highway er khub kache bari / gach ekhono ager moto (SH-5 e plinth rule asbe).
- Nodi / khal er kache road: embankment nodir par e fade hoy, bridge ager auto bridge.

## Known / baki
- **SH-1b (mosaic shear) ekhono baki** - satellite ground e sawtooth ache; PDF lage.
- Road ribbon er edge ~5 m terrain grid (LOD0) er cheye shoru, tai dhal ta halka kata-kata dekhate pare; `Config.roadLines.lodLift` diye thik hoy. Browser e dekhe bolo.
- Highway N5 flyover (Chandaikona), union road width real kore, drain / khal road er pashe: **SH-3c** (tumi bolle).
- Road class / width / height shob anuman (`e: 1`). Screenshot + HUD X Y Z pathale thik kore dibo.
