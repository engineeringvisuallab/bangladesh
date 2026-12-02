# RC-1 SMOOTH ROAD CURVE (v0.44)
Ki holo: road er sharp bend gulo circular arc (real road curve) hoye gese. Shob tile abar toiri.
- Tool: `tools/preprocess/make_road_smooth.py` (+ `--selftest`), table `game/public/data/road_smooth.json` (per road type: maxDev, minTurn, sag, maxStep, simplify). Bat: `RUN_ALL_ROAD_SMOOTH.bat`.
- Input = `data/roads_raw/` (age er raw tile, backup), output = `game/public/data/roads/r_*.json`. Raw theke chalao, smooth tile theke na.
- Junction point (onno road mile / shesh hoy / par hoy) kokhono sore na. Max shift = maxDev (motorway 8 m ... village 3 m).
- `p` ekhon 0.1 m decimal. Line count / order bodlechhe, tai profile (`roads/prof`) ar `width_hw.json` abar toiri kora (ei zip e ache).
- Shongkha: point 4.49M -> 9.10M, tile 60 MB -> 109 MB (zip er age).
- Check: selftest 8 OK, profile selftest 30 OK, Dhaka block e 3,701 junction er 0 ta haray. Browser e dekha hoyni.
- Road number: user decision = real database data ashle (RC-2, pore). Flyover / expressway uchu = RC-3 (baki).

# RC-3a ELEVATED LIST (v0.45, data only, game code not changed)
- Tool `tools/preprocess/make_elevated.py` -> `game/public/data/roads/elevated.json` + `elevated_report.md` (naam soho list).
- Rule: shudhu OSM `bridge` flag ache emon line uthbe; flag chhara expressway ground e thakbe. Nodir upor (mask > 30%) = auto bridge, list e nai. Naam e elevated / expressway (>= 400 m) = expressway, flyover / overpass / loop = flyover, naam chhara major road >= 200 m ba ya kono road >= 500 m = viaduct. Baki choto bridge / culvert ground e.
- Game e uthano = RC-3b (baki).
