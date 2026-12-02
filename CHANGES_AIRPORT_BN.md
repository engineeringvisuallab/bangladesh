# CHANGES_AIRPORT_BN — Step A1 (v0.53): Hazrat Shahjalal International Airport

## Ki holo
User er deya satellite image (Google Earth type screenshot, 8000 x 4787) theke Dhaka airport game e banano holo.
Image ta `data/sites/dac_airport_ref.jpg` e rakha. Game e image ta nai, shudhu image theke pora data.

## Georeference
- Image er 2 ta pin (UTM 46N):
  - SW pin px (1302, 4645) = 233344.00 E / 2637270.11 N
  - NE pin px (5721, 511) = 237920.77 E / 2641372.24 N
- Pixel size 1.0357 x 0.9923 m (image ta ektu stretched, tai x / y alada scale).
- Game x = E − 145087.8053, z = −(N − 2529535.3773) (`bd_meta.json`).

## Tool: `tools/preprocess/make_airport_from_image.py`
Chalano: `python3 tools/preprocess/make_airport_from_image.py data/sites/dac_airport_ref.jpg game/public/data`
(numpy, scipy, pillow lagbe. `AIRPORT_PREVIEW=out.png` dile ekta preview chobi likhe.)
- **Airfield polygon** haate pora (24 point). West e runway er ~150 m pore shesh (Baunia town baire). Shob building er corner polygon er bhitore.
- **Pad**: polygon er bhitore DEM median = **7.11 m** (DEM 5.7..13.3), baire 60 m e smooth blend kore natural ground e fere.
- **Runway 14/32**: threshold 2 ta image theke, **3145 m** (asol ~3200 m), bearing 142.8°, width 45 m, shoulder 7.5 m, overrun 60 m (e:1).
- **Paved grid** (3 m cell, runway axis e ghurano): image er rong theke
  - grey + kom saturation = paved; dark (lum < 135) = asphalt, light = concrete
  - map label (white lekha + kalo border) er pixel bad, pasher cell theke nei
  - closing, choto gorto (< 900 m²) bhora, choto speck (< 3000 m²) bad
  - runway strip (shoulder + overrun shoho) shob somoy asphalt
  - Fol: **100 ha asphalt + 177 ha concrete** (taxiway, apron).
- **Building** (haate pora, height anuman e:1): Terminal 3 (24 m), T1/T2 (18 m), concourse (12 m), 4 hangar (16–20 m), cargo (14 m), control tower 48 m, 8 ta fuel tank (r 9 m, h 10 m).
- Output: `game/public/data/sites/dac_airport.json` (~670 KB) + `sites/index.json`.

## Game: `game/src/world/Sites.ts` (notun)
- `SiteLayer`: pad height + weight, `blocked` (polygon er bhitore), `paved`, `siteAt`.
- Player 3 km er moddhe ashle ekbar mesh + collider banay (`Config.sites.showDist`).
- Mesh: paved surface (row e merge kora), runway (asphalt, shoulder, overrun), white marking (threshold bar, 14 / 32 number, centre dash, aiming point, touchdown zone, edge line), building / tower / tank.
- Collider: protita building / tower / tank er convex hull fixed body.

## Onno file e hook
- `terrain/BdTerrain.ts` `sample`: road bed er pore pad height er dike blend (shudhu dry land).
- `vegetation/TreePlacement.ts`: airport er bhitore gach nai.
- `vegetation/GrassPlacement.ts`: paved cell e ghas nai.
- `buildings/BuildingPlacer.ts`: airport er bhitore generated building nai.
- `core/Engine.ts`: `loadSites()`; `world/WorldManager.ts`: protita frame `getSites().update(...)`.
- `core/Config.ts`: `Config.sites` (rong, size, tower; shob e:1).

## Test
- Notun `npm run test:airport` (`scripts/airport-test.ts`): runway length / bearing, pad weight, paved + asphalt runway, blend, building polygon er bhitore, mesh vertex, tower uchchota, ball terminal 3 er chhade thake, ball tower e lege fire, duibar build hoy na. **ALL OK**.
- typecheck, build, test:elevated, test:bed, test:width, test:place: OK. test:stream: ager 5 ta FAIL i (notun na).
- **Browser e dekha hoy nai** (ami browser dekhte pari na).

## Shima / jana somossa
- Shob building + height anuman (e:1); building er shape shohoj prism (chhad flat, terminal 3 er curve roof na).
- Concave building (terminal 3) er collider convex hull, tai bhitorer konay ektu beshi jayga block.
- Airport er bhitore OSM road thakle seta ekhono road mesh e ashbe; pad height er sathe ekto upore / niche dekhte paren.
- Pad er 60 m blend airport er east e N3 / elevated expressway er pasher matite ektu prabhab felte pare (deck nijer height e thake, karon deck natural ground use kore).
- Apron er moddhe kichu building / plane er jayga concrete hisebe pora.
- Taxiway light, ILS, fence, plane — nai.

## Porer step
A2: image er airport er asepash (Kawla / Nikunja / Uttara side, lake, rail line, road) image er moto.
