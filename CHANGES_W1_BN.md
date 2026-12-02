# W1 - highway width engine (v0.37) - master prompt handoff 04 + 05, shudhu highway

## User er kotha
"height motamoti thik ase. ekhon width ta bosao, real road banao. 1st step e highway."

## Ki dekhlam (data)
- OSM tile e divided highway **duita alada line** (prottek carriageway ek line). motorway 89 %, trunk 35 %, primary 13 % km e pashe parallel line ache (gap median ~10 m). Ager 16 m ribbon (class Primary) duto line e overlap korto.
- `l` (lanes) tag: motorway ~80 %, trunk ~48 %, primary ~23 % km e ache. Baki e **kono lane songkha nai** (rule: NH ke 4 / 6 lane dhore nibo na).
- Measured width, road inventory, RHD / LGED design type tile e **nai**. Tai priority engine e shudhu (4) lane tag ar (5) class default use hoy.

## Ki holo
- NEW `game/public/data/road_width.json` = width database (lane 3.65 m, paved shoulder 1.5 m, median min 0.8 m, divided detect rule, class default 2 lane, RHD table reference). Songkha bodlao, tool abar chalao.
- NEW `tools/preprocess/make_road_widths.py` (`run`, `selftest` 9 check) -> `game/public/data/roads/width_hw.json` (13 458 highway line, 221 KB, record = [lineIdx, lanes, carriageway, shoulder, flags], unit 0.1 m).
  - Divided = line er 50 % ba beshi length 4..40 m dure onno motorway / trunk / primary line er parallel. Tokhon `lanes` tag = ek carriageway er lane.
  - carriageway = lanes x 3.65. shoulder 1.5 m, kintu divided road e duto carriageway overlap hole shoulder (ar proyojone carriageway) gap e fit kore choto kora hoy (flag `gapClamped`).
  - Source + confidence prottek line e: `osm lanes` (0.7, tag > 4 hole 0.5) ba `class default` (0.4).
- NEW `game/src/roads/RoadWidth.ts` (decode, `widthMap`, `describeWidth`, pure).
- CHANGED `game/src/roads/RoadLines.ts`: prottek line / segment e `hw` (record thakle `carriageway / 2 + shoulder`, nahole purono class half width). Eta `surfaceWeight`, `nearEdge` (gach / ghas), road bed (embankment), bridge deck, ribbon shob jaygay use hoy. Highway ribbon: carriageway asphalt + duto pashe alada rong er paved shoulder, white edge line, white dashed lane divider (3 m dash / 12 m), two-way road e majhe yellow centre line (4+ lane e double), divided road e majher line nai. Bridge deck e o same edge line / centre line niyom. NEW `widthInfoAt(x, z)` (lane, width, source, confidence, debug / validation er jonno).
- CHANGED `Config.ts` (`roadLines.surface.maxHalf / shoulderColour / laneDash`), `terrain/BdMapLoader.ts` (width_hw.json load, na thakle purono width), `package.json` (`npm run test:width`).
- NEW `game/scripts/width-test.ts` (30 check).

## Songkha (ekhon game e)
| Road | Ager | Ekhon |
|---|---|---|
| Single highway, lane tag nai | 16 m | 7.3 m + 2 x 1.5 = 10.3 m |
| Divided, 2 lane, gap ~10 m | 16 m (overlap) | prottek carriageway 7.3 m + 2 x ~1.0 m shoulder |
| Lane tag 3 / 4 | 16 m | 11 m / 14.6 m carriageway |

## Test
- `python3 tools/preprocess/make_road_widths.py selftest`: 9 / 9 OK. Puro desh run: 13 458 line, 4 973 divided (motorway 274 km, trunk 1 966 km, primary 790 km divided).
- `npx tsx scripts/width-test.ts`: 30 / 30 OK (synthetic divided pair + single + village road, real width_hw.json sanity). `scripts/bed-test.ts` ager moto OK.
- **Sotti kotha:** AI sandbox e `npm install` hoyni (network nai), tai `npm run typecheck / build / test:stream` **chalano hoyni**. Shudhu changed file gulo ekta `three` stub diye type check (0 error) ar test gulo stub `three` diye chalano hoyeche. Browser e kichu dekha hoyni.

## Limit
- Shudhu motorway / trunk / primary. Secondary ... village road ekhono purono class half width (W2).
- Lane tag nai emon highway (trunk ~2 600 km, primary ~4 570 km) **2 lane** dekhabe, confidence 0.4. Jemon Dhaka-Chattogram 4 lane hole kintu OSM e tag nai, 2 lane e thakbe. Nam diye hand override table baki (tumi bolle banai).
- Median = shudhu duto line er majher ground (gap ~2-3 m, aro kom jaygay). Kerb / barrier / gach / service road nai = handoff 07.
- Divided detection geometry theke (parallel + 4..40 m). Bhul hote pare (khub kachakachi duto alada highway, ba majher gap 4 m er kom).
- 3 074 divided line e inner shoulder 1.5 m er kom (gap choto). Kichu line e carriageway o choto.
- Junction / slip road / ramp art nai (handoff 09). OSM `_link` type tile e nai.
- Bridge / river: duto carriageway alada deck, majhe ফাঁকা (ager moto auto bridge, real bridge = RD-3).

## Dekho (browser e)
1. Dhaka-Chattogram / Dhaka-Mawa expressway er kache: duto carriageway alada, majhe gap, overlap nai, dui pashe shoulder, lane dash.
2. Single highway: majhe yellow line, dui pashe white edge line, shoulder.
3. Gach / ghas ager moto road theke dure thake (nearEdge).
4. Bridge e deck + line thik ache kina. F12 Console error.
Porer step: tomar OK, tarpor W2 (baki class) ba 07 (divided road er median, barrier, service road).

## W1b (v0.37b) - shoulder jagged fix (user screenshot: Mawa + Dhaka-Tangail, "fix koro")
Karon: prottek OSM line er gap alada, tai shoulder / carriageway line theke line e lafay (step step dhar).
Fix (`make_road_widths.py`, `smooth_chains`): (1) duto divided line er majhe 100 m er choto undetected line thakle seta o divided; (2) jora lage thaka divided line gulo (jekhane thik duto line shesh hoy) ek chain, chain er **median gap** diye shob line e same shoulder / carriageway. Divided line 4 973 -> 5 112. selftest 12 / 12, `test:width` 30 / 30 (real records sane).
Baki: jekhane OSM e duto carriageway 8 m er kache (kichu line, ~24 % divided line e shoulder 0, ~26 % e carriageway 7.3 m er choto) shekhane choto-i thakbe (data er gap). Chain er shesh / junction e ekhono jump hote pare (handoff 09).
