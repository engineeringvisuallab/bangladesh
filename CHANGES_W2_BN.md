# W2 - baki shob road er width (v0.42): secondary, tertiary, unclassified, residential, living_street, service, road

## User er kotha
"road kore building korle valo hobe": age road width shesh, tarpor building (B2 / B3).

## Ki holo
- `game/public/data/road_width.json` v2: notun `minor` table = prottek OSM highway type er `lanes` (default), `laneW`, `minCw` (shobcheye choto carriageway), `shoulder`, `marked` (line ankbe kina). **Songkha gulo anuman (ESTIMATE), survey na.** Bodlao, tool abar chalao.
- `tools/preprocess/make_road_widths.py`: `run` ekhon `minor` table ta `roads/width_hw.json` e (v2) likhe. `selftest` 16 / 16 (3 ta notun check). Notun big data file nai: 565 k line e record dile file onek boro hoto, tai game line er `h` (highway type) + `l` (lane tag, 9 852 line e ache) theke width banay.
- `game/src/roads/RoadWidth.ts`: `minorWidth()` notun, `LineWidth.marked`, `WidthSource.minor`.
- `game/src/roads/RoadLines.ts`: highway record na thakle type table theke width. Ribbon, road bed, bridge deck, gach / ghas, AI car (`halfWidth`) shob jaygay ei notun width. Choto road (`marked` false) e shudhu asphalt + paved shoulder, edge / centre line nai.
- `game/scripts/width-test.ts`: 7 ta notun check (total ALL OK).

## Songkha (ekhon game e)
| Type | lane x lane width | Carriageway | Shoulder | Half width | Line |
|---|---|---|---|---|---|
| secondary | 2 x 3.35 | 6.7 m | 1.0 | 4.35 m | haan |
| tertiary | 2 x 3.0 | 6.0 m | 0.75 | 3.75 m | haan |
| unclassified | 2 x 2.5 | 5.0 m | 0.5 | 3.0 m | na |
| residential | 2 x 2.4 | 4.8 m | 0.3 | 2.7 m | na |
| road | 2 x 2.75 | 5.5 m | 0.5 | 3.25 m | na |
| living_street / service | 1 x 3.0 | 3.0 m | 0 | 1.5 m | na |
Lane tag (`l`) thakle: lanes x laneW (1..6 lane), shobcheye choto `minCw`. Ager class half width: secondary 4.5, other road 3.5.

## Test
`make_road_widths.py selftest` 16 / 16, `width-test.ts` ALL OK, `bed-test` OK, `busstop-test` OK, `npm run typecheck` 0 error, `npm run build` OK. `test:stream` ager moto 5 FAIL (purono, W2 er karone na).

## Sotti kotha / limit
- Browser e dekhano hoyni (AI browser khulte pare na). Tumi dekhbe: Khulna / Dhaka e secondary + residential, gram er road, F12 Console.
- Songkha shob anuman (type table). Real inventory / survey pele `road_width.json` e bodlao.
- Junction e duto alada width er road mile gele ribbon e choto step dekha jete pare (junction art = handoff 09).
- `track`, `path`, `footway` table e ache kintu ei data tile e ei type nai.

## Dekho (browser e)
1. Secondary road (6.7 m, hold lane line) vs residential (4.8 m, line nai).
2. Choto road e ghas / gach ager moto road theke dure thake kina.
3. Bridge e choto road er deck thik ache kina.
Porer step: tumi "OK" bolle building (B2 + B3) abar likhbo (ei zip e ager chat er placement file nai), road width er shathe mile, setback `halfWidth` theke.
