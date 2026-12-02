# RD-2 - puro desh ek road system, game e profile pora (v0.35)

## User er kotha
Shimabari alada kisu na, **sob road same system**. 3 rokom height: **city** (prai ground level), **city chara** (3-10 m class onujayi), **hill** (hill er upor nirbhor, data hole).

## Ki holo
- `road_design.json` v3: `zones.city` (h 0.4..0.15 m, 25 named city disc), `zones.hill` (h 0.8..0.2 m, grade 9..25 %), `terrainRule` shudhu `lowM`. Purono `bed` rakha hoyni (game e `Config.roadBed`).
- NEW `tools/preprocess/make_road_zones.py` -> `roads/city_zone.png` (city weight, 500 m cell: OSM road density + named disc).
- `make_road_profiles.py`: 3 zone blend (height, smoothing window, grade), `all` command (puro desh, resumable), `selftest` 30 check.
- NEW `roads/prof/z_<tile>.json` **puro desh** (5762 tile) + `index.json`.
- Game: `world/RoadBed.ts` notun (fill + cut + overlap, puro desh), `Config.roadBed`, `roads/RoadLines.ts` (profile tile road tile er shathe load, bed e line dey), `terrain/BdMapLoader.ts`, `terrain/BdTerrain.ts` (`h = min(max(natural, fill), cut)`, nodir pashe fade), `world/WorldManager.ts`. **Shimabari package road bed bad** (`Config.shimabari.bed` nai). `scripts/bed-test.ts` notun.
- `RUN_ALL_ROAD_PROFILES.bat`, `docs/ROAD_RIVER_LOGIC_BN.md` (RD-2 UPDATE section).

## Test
`selftest` 30/30 OK (city 0.4 m, open highway 4.5 m, hill highway 0.94 m median; junction gap 0 cm). `npm run typecheck` OK.

## Sotti kotha / limit
- **Browser e kichu dekhano hoyni** (AI browser khulte pare na). Tumi game chalie dekhbe: city (Dhaka), gram, pahar (Bandarban / Chattogram).
- Road ribbon (asphalt) ekhono ager moto, bridge ager auto bridge (RD-3). Pahare cut-e ribbon ground er shathe milbe (ribbon `heightAt` theke height nay).
- Hill / city data = DEM + road density anuman; online data (FABDEM, city boundary) pele dao.
- Bandarban er onek steep jaygay 8 m er beshi cut ~0.1 % point.
- Tile unload nai (memory), RD-6.
