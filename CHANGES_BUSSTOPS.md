# Bus stops, Step 2h (prototype)

## What was added
- `data/busstops/roads_points.*` : source (HOT/OSM roads POINT shapefile, snapshot 2026-11-04, ODbL). Only the points layer is kept; `roads_polygons` is not used.
- `tools/preprocess/make_bd_busstops.py` : keeps `highway = bus_stop` -> `game/public/data/bd_busstops.json` (game metres, same origin as roads / railways).
  Run: `python3 tools/preprocess/make_bd_busstops.py data/busstops/roads_points game/public/data/bd_meta.json game/public/data/bd_busstops.json`
- `game/src/roads/BusStops.ts` : loads the file, builds instanced meshes per 1000 m cell within 1500 m of the player, frees far cells.
- Wiring: `Config.busStops`, `loadBdBusStops()` (BdMapLoader), Engine, WorldManager (ground hook + per-frame update).
- Test: `npm run test:bus`.

## Result
2817 bus stops (2458 distinct names, 128 KB). Prototype look: pole + blue round sign + small green roof.

## Limits
- These are roadside bus STOPS. Bus terminals / stations (`amenity=bus_station`) are NOT in this shapefile; a POI or buildings layer is needed for them.
- The shapefile has no direction, so each stop is turned a fixed pseudo-random way (not toward the road); the roof can overlap the road or a building.
- Names are stored in the json (and `BusStops.nearest()` returns them) but no name sign or HUD line is shown yet.
- Not seen in a browser by the AI. `npm run typecheck`, `npm run build`, `npm run test:bus`, `npm run test:rail` pass.

## Not used yet from the same shapefile (ideas)
8130 street lamps, 111 traffic signals, 916 crossings, 54 mini roundabouts, 48 motorway junctions, 26 rest areas (points); 282 road polygons (service areas, platforms, pedestrian areas).

## Minimap (added later)
Bus stops are blue dots on the minimap at close and medium zoom (hidden at wide / whole-country zoom, too many). `BusStops.forEachIn` feeds it. Edited: `src/ui/MiniMap.ts`.
