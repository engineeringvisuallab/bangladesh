# RD-1 + RD-1b - road profile solver, puro desh (v0.33 / v0.34)

## RD-1b (v0.34): real Bangladesh height (user er kotha)
User bollo: Bangladesh er road onek uchu, **highway 3-10 m**, rural jomi **0.5-2 m**. Ager 1.8 / 1.0 / 0.5 m (SH-0 rule) onek kom chilo. Ekhon `road_design.json` e prottek class e `hMin / h (typical) / hMax`:
highway 3 / 4.5 / 10, regional 2 / 3.2 / 7, upazila 1.2 / 2 / 4, village 0.5 / 1 / 2, kacha 0.3 / 0.6 / 1, ail 0.2 / 0.3 / 0.5 m. (Highway ar village = tomar songkha, majher gulo ami interpolate korechi, typical ami nijer anuman e boshiyechi.)
Jomi onujayi (`terrainRule`): sea level theke 3 m er niche (bhijha / haor / chor) highway ~8 m, village ~1.7 m e uthe; shadharon jomi e typical; pahari jomi (25..75 m) e min er dike nameh. Bridge / flyover approach er 8-10 m = RD-3.
Test: `selftest` **28 / 28 OK** (notun: tidal > ordinary > hill, range er bhetor). Shimabari median: highway 4.5 / regional 3.2 / upazila 2.0 / village 1.0 m. Chattogram pahar: highway grade max 3.00 %, deepest cut 1.5 m (age 4.1 m, highway ekhon pray shob jaygay fill).
**Dhyan:** SH-3b er Shimabari road package (`pkg/`, `RoadBed.ts`) ekhono **purono 1.8 / 1.0 / 0.5 m** use kore. RD-2 e game `roads/prof` pore shei jaygay boshbe, tokhon Shimabari o notun height pabe.

(Nicher shob numbers RD-1 er ager 1.8 / 1.4 / 1.0 / 0.5 m er hishab, shudhu logic bujhar jonno.)

## Ki holo
Prottek road er prottek vertex e **crown height z** (sea level theke metre) hishab kora hoy, DEM theke, class onujayi, **dhape dhape** (highway > regional > upazila > village > kacha > ail > jomi). Offline Python, game ekhono pore na (RD-2 e pore).

Logic (`docs/ROAD_RIVER_LOGIC_BN.md` section 1-2):
1. Road er kata piece gulo (OSM tile edge / node) age **chain** e jora (same class, sojasuji).
2. DEM theke jomi er level prottek 10 m e. Bridge piece e duto prant er moddhe linear.
3. Class window diye smooth (highway 400 m ... village 60 m), tarpor `+ class height` (1.8 / 1.4 / 1.0 / 0.5 / 0.3 / 0.2 m).
4. Grade limit (highway 3 %, regional 4 %, upazila 5 %, village 7 %, kacha 10 %, ail 12 %). Pahare road ongsho cut, ongsho fill.
5. Junction: uchu class age fix. Nichu road jei road e mile **shei road er crown e** uthe, tarpor 1:15 ramp e nijer level e name. Village road regional e mile regional er level e, highway er level e na.

## File
- NEW `tools/preprocess/make_road_profiles.py` (`run`, `selftest`)
- NEW `game/public/data/road_design.json` (class table: height, grade, window, slope; songkha bodlano jay)
- NEW `game/public/data/roads/prof/z_<ix>_<iz>.json` + `index.json` (shudhu test tile: Shimabari 4 ta + Chattogram pahari 4 ta, 108 KB)
- NEW `CHANGES_RD1_BN.md`, CHANGED `docs/ROAD_RIVER_LOGIC_BN.md`, `HANDOFF_SHIMABARI_BN.md`, `PROJECT_STEPS.md`
- Game code (`.ts`) **bodlayni**.

## Chalano
```
pip install numpy scipy
python tools/preprocess/make_road_profiles.py run game/public/data --tiles -1_-39,-1_-38,0_-39,0_-38 --margin 1
python tools/preprocess/make_road_profiles.py selftest game/public/data
```
`--margin 1` mane pashe er 1 ring tile o pore (road tile edge e na bhange). Output: `roads/prof/z_<tile>.json`, `{"u":0.1,"z":[[z0,dz1,dz2..],..]}`, prottek entry = oi tile er `r_<tile>.json` er line (same order), `z` = 0.1 m unit, delta coded.

## Test result (sandbox)
`selftest`: **26 / 26 OK**.
- Synthetic (flat 10 m): highway 11.80, regional 11.40, village 10.50; regional highway e mile 11.80 e, village regional e mile **11.40** e (highway er 11.80 na); ramp 6.0 m / 13.5 m (hishab moto).
- 5 % pahar: highway max 3.00 %, village pahar follow kore. Bump (0.5 m sine): highway ripple 0.02 m, village 0.12 m. Bridge (8 m nodi gorto): deck 11.4 m, dhoke na. Highway junction e bhenge gele-o continuous (max 0.72 %).
- Real **Shimabari** (4 tile, 338 chain, 347 junction): jomi er upor median highway 1.80 / regional 1.40 / upazila 1.00 / village 0.50 m (shamatol, tai ekdom class height). Highway grade max 0.29 %. Cut 0.
- Real **Chattogram pahar** (45_10, 46_10, 46_9, 46_11; 10 210 chain, 12 443 junction): highway grade max 3.00 %, deepest cut 4.09 m (highway), junction gap 0.00 cm. Highway jomi er upor p10..p90 = 1.45..2.18 m (cut / fill ase), village 0.46..0.59 m.
- Written file decode kore ager z er shathe milche (0.1 m).

## Sotti kotha / limit
- **Game e ekhono kichu dekha jay na.** Browser e / typecheck e kichu chalano hoyni (shudhu Python). RD-2 e game pore.
- DEM 125 m grid (source 90 m, DSM). Shahore (Chattogram city) gach / bari er height DEM e thake, tai road profile e ektu noise thakte pare (grade limit + smooth komay, kintu pura jay na). FABDEM pele bhalo.
- Nodi / khal er data nai, tai bridge ekhon shudhu OSM `b` flag dekhe. Flyover, deck clearance, approach ramp = RD-3.
- Dead end (kacha / ail) e taper nai (RD-2 game side `hs`). Tile e track / path nai (shudhu 3 OSM class) tai class 4 / 5 ekhono kono data te lage na.
- Puro desh (5762 tile) ami chalayni, shudhu 8 ta test tile. Mapa: ekta ghono tile (pashe er 8 ta soho, 9 818 line) 3.4 s. Tile-by-tile chalale puro desh koyek ghonta, boro block e chalale kom lagbe (RD-6 e kori).
- Same class chain er junction e boro chain master, chhoto ta ramp kore. Duto road same length hole order arbitrary, kintu ramp 1 cm gap e shesh hoy.

## Porer step (tomar OK)
**RD-2**: game `RoadBed.ts` ke `roads/prof` pore puro desh e kaj korano (fill + cut + overlap), Shimabari package road er jaygay.
