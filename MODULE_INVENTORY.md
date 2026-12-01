# EVCity -> Bangladesh module inventory and porting order

`evcity-full/` is the COMPLETE original EVCity project, nothing removed (all source, public assets, docs, scripts, tests). `game/` is the runnable Bangladesh game (v0.2). Port modules from `evcity-full/src/` into `game/src/` in the order below, one module group at a time. After each group: `npm run typecheck`, `npm run test:stream`, `npm run build`, then mark it DONE in PROJECT_STEPS.md.

User decisions (do not drop anything): everything in EVCity is wanted in Bangladesh because the country has all of it. Animations of moving things (traffic, people, trains, planes, ships, site machinery) are not required: bring the code, keep the switch `Config.animations.enabled = false` (to be added at the first port) so they cost nothing. Buildings: the user cannot model every real building, so EVCity buildings become a prototype catalogue that is placed on the map.

| # | Group | EVCity folders (in evcity-full/src) | Bangladesh step | Notes |
|---|---|---|---|---|
| 1 | Roads, junctions, signs, parking | roads, signs, parking, city (plans only) | B4 | Road ribbons, cross-sections, junction pads, road signs, parking lots. Reuse as templates; real roads come from the shapefile. |
| 2 | Bridges, flyovers, interchanges | interchange, roads/ring, roads/junction | B6 | Cable-stayed, extradosed, bowstring, viaduct, Hatikamrul-type interchange. |
| 3 | Rivers, sea, lakes, underwater | water, terrain (rivers/lakes), boats, ships | B5, B8 | Water shader exists in game/. Add sea, marine life, seabed, boats, ships (static until animations are wanted). |
| 4 | Vegetation | vegetation, birds, animals | B7 | Trees, grass, rocks, palms, wind. Animals / birds are animated: later. |
| 5 | Prototype buildings | buildings, structures, evlab, library, mall, city | B7 | Becomes ONE prototype catalogue (house, apartment, shop, office, factory, mall, school, library ...). Placed from footprints or generated; generated ones are marked. |
| 6 | Transport sites | airport, airplane, aircraft, port, rail, trains, army | after B7 | Airport, port, station, depot structures as placeable pieces. Moving planes / trains / ships are animations: off by default. |
| 7 | Industry, power, agriculture | engineering (267 files), power, farm, agro, workers | after B7 | Engineering sites (offshore, shipyard, nuclear, mining ...), power lines, farms. Site animation off by default. |
| 8 | Gameplay extras | missions, economy, race, tour, combat, record, export | last | Missions, gold, race, tours, weapons, video recorder, raster export. |
| 9 | Traffic and people | traffic, people | last | AI drivers and walking people: animation, off by default (user: not needed since players just travel around). |

How to port a module: (1) copy folder into game/src, (2) replace Bangla text with keys in game/src/i18n/en.ts (the EVCity bn.ts is in evcity-full/src/i18n/bn.ts: translate the keys the module uses), (3) replace fixed EVCity coordinates with data-driven placement (the three seams in PROJECT_STEPS.md), (4) remove `Engine.ts` wiring by adding the module to game/src/core/Engine.ts, (5) test.

Pieces already stubbed in game/ so ported code compiles: rail/RailNetwork, rail/StationAccess, vehicles/RailLock, traffic/AIDriver (replace the stubs with the real files when porting rail / traffic).