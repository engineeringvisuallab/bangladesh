# Railways, Step R1 (flat prototype)

## What was added
- `data/railways/` : source data (`railways.geojson` from HOT/OSM, snapshot 2026-11-04, ODbL; `SOURCE_README.txt`) + `gauge_rules.json` (editable gauge rules).
- `tools/preprocess/make_bd_railways.py` : GeoJSON -> `game/public/data/bd_railways.json` (game metres, same projection and origin as the roads).
  Run: `python3 tools/preprocess/make_bd_railways.py data/railways/railways.geojson game/public/data/bd_meta.json game/public/data/bd_railways.json data/railways/gauge_rules.json 1.5`
- `game/src/rail/RailLines.ts` (+ `index.ts`) : loads the file, builds 1000 m cells near the player (flat ribbon with ballast, sleepers, rails; prototype stations), disposes far cells.
- Wiring: `Config.railways`, `loadBdRailways()` (BdMapLoader), Engine (loads + creates `RailLines`), WorldManager (terrain height hook + per-frame update).
- Test: `npm run test:rail` (headless: builds cells at a station, checks stations/nearest track/dispose).

## Result (whole Bangladesh)
2736 rail lines, 519 stations, 334 KB. Gauge estimate: 1670 metre, 842 broad, 224 dual (see below).

## IMPORTANT: gauge is an ESTIMATE
The OSM export has NO gauge / tracks / electrified / bridge / tunnel tags (all empty). `make_bd_railways.py` guesses the gauge:
1. keywords in the line name (`gauge_rules.json`: Padma Bridge rail link, Kamalapur-Tongi, Dhaka-Tangail, Joydebpur = dual; Chittagong, Sylhet, Cox's Bazar ... = metre),
2. otherwise by position: west of 89.78 E (the Jamuna) = broad, east = metre.
Every estimated line has `"e": 1` in the json, so a better source can replace it later. To correct a line, edit `gauge_rules.json` and re-run the tool.
Unnamed lines (about 60% of them) only get the position rule, so dual-gauge sections that are unnamed can be wrong.

## What R1 does NOT do (by design, "flat first")
- Track lies on the ground (terrain unchanged); over a river it sits at the water level. No embankment, cutting, bridge, tunnel, level crossing, no collision, no trains.
- Stations are a prototype box set (platform + building + roof) turned along the nearest track; names are not shown yet.
- Rails 3 m / 3.8 m / 4.6 m wide ribbon for metre / broad / dual.

## Known test status
`npm run typecheck`, `npm run build`, `npm run test:rail` pass. `npm run test:stream` has 4 FAIL lines (road crossing dash, road ribbon facing, bend corner patch, road file count) that are IDENTICAL in the original Bangladesh_full.zip: they are not caused by railways. Not looked at in a browser by the AI.

## Minimap (added later)
`src/ui/MiniMap.ts` now draws the railways (casing + gauge colour: metre grey, broad orange, dual purple; dashed look at close / medium zoom) and stations (white squares) at every zoom. `RailLines.forEachLineIn / forEachStationIn` feed it.
