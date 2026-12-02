# Railway steps (read this first when continuing the railway work; upload only this zip)

Order of steps. DONE = in this zip.

- **R1 DONE** - Flat prototype: whole-Bangladesh rails from GeoJSON, gauge (metre / broad / dual) estimated, prototype stations. See `CHANGES_RAILWAYS.md`.
- **R1b NEXT (small)** - Check in a browser (`cd game && npm run dev`): rails visible, right place on roads/rivers, gauge look. Fix what the user reports (ribbon width, colours, station size/orientation, z-fighting with road ribbons).
- **R2** - Gauge correction: better source or the user's own list of lines (dual / broad / metre), edit `data/railways/gauge_rules.json`, regenerate `bd_railways.json`. Optional: propagate the gauge along connected tracks.
- **R3** - Real terrain condition: embankment / cutting following the terrain (needs DEM), bridges where rails cross rivers (OSM `layer`>0 = elevated, in the json as `v`), tunnels (`v`<0), level crossings where rails cross roads (`bd_roads.json`), collision (Rapier) for the track bed.
- **R4** - Real stations: replace the prototype with the real station models (EVCity `reference/evcity/src/rail` is not in this zip; ask the user if needed), station name signs (names are already in the json: `stations[].n` -> `names`), platforms by track count.
- **R5 PROTOTYPE DONE** - one train + Bangladesh horn (`game/src/trains`, see `CHANGES_TRAINS_PEOPLE.md`). Later: stations stops, crossings gates and signals, collision.

Rules: keep this file and `CHANGES_RAILWAYS.md` current; run `npm run typecheck`, `npm run build`, `npm run test:rail` after every step; keep all resource files inside the zip.

## Related, not railway
- **Bus stops 2h DONE (prototype)**: see `CHANGES_BUSSTOPS.md`. Next ideas: turn each stop toward the nearest road, show the stop name, real shelter model, bus terminals from a POI layer, street lamps / traffic signals from `roads_points`.
