# ROAD + RIVER DESIGN LOGIC (RD) - puro desh, terrain onujayi (v0.33)

## RD-2 UPDATE (v0.35, 2026-12-02) - READ THIS FIRST (it replaces the old numbers in sections 0-3 below)
User decision: **ONE road design system for the whole country. Shimabari is NOT special** (no separate Shimabari road package / heights). Three height rules:
| Zone | Road height above the ground | Where it comes from |
|---|---|---|
| **City** | almost ground level, all classes about the same: highway 0.4, regional 0.35, upazila 0.3, village 0.25, kacha 0.2, footpath 0.15 m | `roads/city_zone.png` (0..1 per 500 m cell, `tools/preprocess/make_road_zones.py`) = OSM road density (smoothstep 6..11 km road per km2) OR a named city disc (25 cities in `road_design.json zones.city.discs`) |
| **Open land outside the city** | class table: highway 3-10 m (typical 4.5), regional 2-7 (3.2), upazila 1.2-4 (2.0), village 0.5-2 (1.0), kacha 0.3-1, footpath 0.2-0.5; low wet land (< 3 m above sea) rises towards the max | `road_design.json classes` |
| **Hill** | follows the hill: small height (0.8 / 0.6 / 0.5 / 0.4 / 0.3 / 0.2 m), half the smoothing window, steeper grade limit (9 / 10 / 12 / 14 / 18 / 25 %): partly cut, partly filled | hill weight = smoothstep(12..40 m) of `bd_b.png` R (hill height above the valley floor, from the DEM) |
Zones **blend** smoothly: `h = (1-city) * ((1-hill) * open + hill * hillH) + city * cityH`; smoothing window and grade limit blend the same way. No data downloaded (sandbox has no OSM access): the DEM (Copernicus GLO-90) is the hill data; better data (FABDEM, city boundary file) replaces it later.
Solver: `tools/preprocess/make_road_profiles.py` (junction rule unchanged). Whole country: `RUN_ALL_ROAD_PROFILES.bat` (zones + `all --force` + selftest, about 10 minutes). Output `game/public/data/roads/prof/z_<tile>.json` + `index.json`.
**Game** (`world/RoadBed.ts`, `Config.roadBed`, `roads/RoadLines.ts`, `terrain/BdTerrain.ts`, `terrain/BdMapLoader.ts`): the profile tile arrives with its road tile; every line goes to the road bed; terrain = `min(max(natural, fillSurface), cutSurface)`. Cross-section: flat crown (paved half width) -> shoulder 1.5 m (falls 0.1 m) -> embankment 1:2 (1:3 once 3 m below the crown) / cutting 1:1.5. Overlap: lowest class applied first, so the higher class wins at its own crown. Water never touched; effect fades where river coverage is 0.3..0.7.
Known limits: road ribbon / bridges still the old automatic ones (RD-3); city roads follow the DSM (building heights in DEM = a little noise); steep Bandarban hills still have a few cuttings deeper than 8 m (~0.1 % of points); tiles are never unloaded (RD-6); city discs approximate; browser test NOT done by the AI.

Ei file = logic. **RD-1 (section 1-2, road profile) code kora ache**: `tools/preprocess/make_road_profiles.py`, table `game/public/data/road_design.json` (ekhane songkha bodlao, script abar chalao). Baki step (RD-2..6) ekhono logic. Shob songkha **ANUMAN**, `Config.roadDesign.*` / `Config.riverDesign.*` e thakbe (code e hard-code na). Shimabari er SH-0 rule (`SHIMABARI_REF_BN.md` 2a..2e) ei logic er ek ta special case.

## 0. Ager obostha (ki ache, ki nai)
- Road: SH-3b te shudhu Shimabari te, 4 class, **ek ta fixed height** (1.8 / 1.0 / 0.5 / 0.2), terrain er upor flat uthano, **class-to-class dhal nai**, hill e cut nai.
- Nodi: `BdTerrain` e 250 m raster theke carve (choto 4 m, boro 14 m). Choto nodi / khal data nai (`Major_River.shp` e shudhu 44 ta boro polygon). Pani level nodir dike dhal hoy na.
- Notun logic: **offline (Python) profile banabe, game shudhu pore**. Tai puro desh e same, game e kom CPU.

## 1. Road class (6 ta, OSM theke)
**Bangladesh er road onek uchu** (user er kotha, RD-1b): highway shadharon jomi theke **3-10 m**, rural village road **0.5-2 m**. Majher class gulo ami interpolate korechi.
| c | OSM type | Bangla | crown jomi er upor: min / typical / max | max grade | smooth window | side slope |
|---|---|---|---|---|---|---|
| 0 | motorway, trunk, primary | Highway / N-road | 3.0 / 4.5 / 10 m | 3 % | 400 m | 1:2 |
| 1 | secondary | Regional / Zila | 2.0 / 3.2 / 7 m | 4 % | 250 m | 1:2 |
| 2 | tertiary | Upazila / union paved | 1.2 / 2.0 / 4 m | 5 % | 150 m | 1:2 |
| 3 | unclassified, residential, living_street, service, road | Gramer pakka | 0.5 / 1.0 / 2 m | 7 % | 60 m | 1:2 |
| 4 | track | Kacha | 0.3 / 0.6 / 1.0 m | 10 % | 30 m | 1:1.5 |
| 5 | path | Ail / footpath | 0.2 / 0.3 / 0.5 m | 12 % | 20 m | 1:1.5 |
Rule: **uchu theke nichu = c0 > c1 > c2 > c3 > c4 > c5 > jomi / pukur**.

**Kon jaygay koto uchu (`terrainRule` in `road_design.json`):**
- Nichu bhijha jomi (tidal / haor / chor, `lowM` = 3 m er niche, sea level theke): typical theke **max er dike** uthe (highway ~8 m, village ~1.7 m).
- Shadharon jomi: typical (highway 4.5, village 1.0).
- Pahari jomi (`hillFromM` 25 m theke `hillFullM` 75 m): **min er dike** name (highway ~3.4 m), karon road jomi er sathe kata / bhora.
- **Bridge / flyover approach**: max (highway 8-10 m) - RD-3.
Songkha anuman, `road_design.json` e bodlao, script abar chalao.

## 2. Road profile algorithm (prottek road line, offline)
1. **Sample**: centre line prottek 10 m e natural ground `g(s)` (DEM, nodi carve soho). Nodi / khal er moddhe `g` = par er level (road nodir bhetor dhukbe na, bridge hobe, section 5).
2. **Smooth**: `gs = moving average(g, window[class])`. Karon: road jomi er chhoto chhoto uchu-nichu copy kore na; hill e boro window = boro curve.
3. **Crown target**: `z0(s) = gs(s) + h[class]`.
4. **Grade limit**: forward pass + backward pass, `|dz/ds| <= grade[class]`. Fole hill e road ek jaygay jomir **niche (cut)**, onno jaygay upor (fill) hote pare, ektai natural.
5. **Junction (step by step, shobcheye guruttopurno)**:
   - Graph: node = road er shesh / jekhane duto road mile.
   - Class **0 theke 5** er order e kaj: uchu class age fixed hoy (tar profile ar bodlay na).
   - Node height `Zn` = oi node e jora shob road er moddhe **shobcheye uchu fixed road** er crown.
   - Nichu class road er profile: `z(s) = z_own(s) + (Zn - z_own(0)) * max(0, 1 - s/L)`, `L = (Zn - z_own(0)) / g_ramp`, `g_ramp` = 1:15 (6.7 %).
   - Udaharon: village road (0.5) highway (1.8) e mile -> 1.3 m / 0.067 = ~19 m ramp. Village road regional (1.4) e mile -> regional er level e uthe, **highway er level e na**. Tai highway > regional > upazila > village **dhape dhape** namche.
6. **Dead end** (c4 / c5 shesh): crown dhire dhire `jomi + 0.1` e namey (taper, `hs` er moto).

**RD-1 te ja alada vabe kora hoyeche (implementation note):**
- OSM tile e road gulo node / tile edge e kata. Tai age **chain** banai: same class, sojasuji jaoa piece jora lage (junction e 40 degree er kom bank). Na hole smoothing tile edge e bhenge jay.
- Same class er duto road mile gele **boro (lomba) chain master**, chhoto ta tar level e ramp kore. Highway > regional > ... order e solve hoy, tai nichu class shob shomoy tar joint road er crown e ramp kore.
- Chhoto chain (duto ramp mile jay) e duto prant-i thik crown e boshe (2x2 solve), kono prantei 1 cm er beshi gap nai.
- Bridge piece (OSM `b`): ground duto prant er moddhe linear (road nodir bhetor dhoke na); deck clearance RD-3 e.
- Tertiary = c2 (upazila, +1.0), secondary = c1. Tile e track / path nai (OSM tile e shudhu c0..c2), tai c4 / c5 ekhono data te lage na.

## 3. Cross-section (majh theke baire)
`road top (half width) -> shoulder 1..2.5 m (0.1 m nichu) -> dhal 1:2 -> drain 0.4 m deep, 1 m choora -> jomi`.
- Fill (road jomi er upor): dhal 1:2; 3 m er beshi uchu hole 1:3 (stable).
- Cut (road jomi er niche, hill): dhal 1:1.5, side drain, **max cut 8 m**; er beshi hole clamp + warning (tunnel / cutting alada).
- **Highway width** class onujayi (c0 2 lane + median ~16 m, c1 ~9, c2 ~6, c3 ~4, c4 ~3, c5 ~1.5), real width pele `e` tule dao.

## 4. Terrain edit (game e)
- `new(x,z)` = road er distance `d` onujayi blend: `d <= halfW` crown, tarpor shoulder, tarpor dhal, `natural` e mile jay.
- Fill = `max(natural, embankment)`, cut = `min(natural, cutting)`.
- **Overlap**: duto road er dhal mile gele **uchu class er shape jite**, nichu class er dhal uchu class er pa e shesh hoy (nichu road er dhal highway ke kate na).
- Pani / bridge er niche / nodir par: embankment fade (ager `riverFade` same).

## 5. Road vs nodi / khal (bridge, culvert)
| Nodi width | Ki | Deck / clearance (flood level er upor) |
|---|---|---|
| < 3 m | culvert (pipe), road continue | crown ager moto |
| 3 - 15 m | choto bridge | +2.0 m |
| 15 - 100 m | bridge | +3.5 m |
| 100 - 500 m | boro bridge | +5 m |
| > 500 m | major bridge (**hand list**: Jamuna, Padma, Meghna...) | +8..15 m, navigation clearance |
- `deck = max(crown, floodLevel + clearance)`.
- **Approach ramp**: `L = (deck - crown) / 0.04` (1:25), embankment fill ramp er niche. Ramp er shesh sima 400 m (boro bridge e hand tune).
- Bridge er niche terrain embankment nai; nodir par e abutment.
- Flyover (road upore road): c0/c1 jekhane c0/c1/rail cross kore, **hand list** (Chandaikona etc.), ramp 1:25.

## 6. Railway
- Ballast top `gs + 2.0`, dhal 1:1.5, max grade 1 %, smooth window 500 m.
- Road cross: c0 / c1 = road er upor flyover **ba** rail overpass (hand list), c2..c5 = level crossing (road rail er level e namey, 20 m).

## 7. Nodi (river) depth model
**Input**: `Major_River` polygon (44 ta) + choto nodi / khal line (**OSM waterway lagbe, sandbox e network nai, tumi download kore dite hobe**, ba Shimabari moto hand line).
1. **Width `w`** prottek 50 m e: boro polygon e distance-transform / medial axis, line e width = tag ba `w` default (khal 4 m, choto nodi 15 m).
2. **Depth**: `D = clamp(1.0 + 0.55 * sqrt(w), 1.5, 25)`. (w=5: 2.2 m, 20: 3.5, 100: 6.5, 300: 10.5, 1000: 18.4, 3000+: 25.)
3. **Bank height** (dry season water theke par er mathar upor): khal 1..2 m, choto nodi 2..3, medium 3..5, boro 4..6.
4. **Cross-section**: parabola `d(t) = D * (1 - t^2)`, `t` = -1..1 (bank theke bank). Bend e thalweg **bahire (outer bank) er dike** shift (`0.25 * bend factor`), outer e depth x1.3, inner e baalur char (shallow).
5. **Long profile**: pool / riffle: `D * (1 +- 0.25)`, period ~ 6 x w (deterministic noise).
6. **Water surface (monotone)**: flow direction DEM er uchu theke nichu (fallback: dokkhin / dokkhin-purbo, Bay of Bengal). `surf(s)` = **downstream e kokhono uthe na** (cumulative min), slope >= 0.00002 (Jamuna ~ 0.00007). Bed = `surf - D`. Bank top = `surf + bankH`, floodplain e mile 1:2.5.
7. **Confluence**: tributary er surface = main nodir surface node e, tributary bed main er bed e `3 x w` doorotte namey (waterfall nai).
8. **Season** (`Config.riverDesign.season`): dry (default) = `surf`; monsoon = `surf + 2..4 m` (par er 0.5 m niche porjonto), flood-plain e pani; (pore).
9. **Pukur** 2-3 m, rim +0.4 m; **haor / beel** 1-3 m shallow.
10. **Tidal** (Khulna / Barishal): tide +-1.5 m, pore.

## 8. Order (pipeline)
`DEM -> river bed carve (7) -> road profile (2) -> junction (2.5) -> bridge detect (5) -> terrain edit (4) -> house plinth (SH-5)`.
River age, tarpor road, jeno road nodi kete na ar bridge shothik jaygay boshe.

## 9. Data size (anuman)
Profile = prottek vertex e `z` (0.1 m, int16) + node table: road ~ +2 MB, nodi ~ +1 MB puro desh. GitHub Pages e thik. Tier 3 (important city) e road width / lane aro detail alada.

## 10. Step plan (ek step = zip + tomar OK)
| Step | Kaj |
|---|---|
| RD-1 | `Config.roadDesign`, class mapping (OSM -> c0..c5), `tools/preprocess/make_road_profiles.py` (sample, smooth, grade, junction), test. **Shimabari + 1 ta hill area (Sylhet / Chattogram) e check** |
| RD-2 | Game e profile pora, `RoadBed.ts` puro desh e (fill + cut + overlap) |
| RD-3 | Bridge / culvert / approach ramp, flyover hand list |
| RD-4 | `make_river_profiles.py`: width, depth, surface monotone, confluence |
| RD-5 | Game e nodi carve (asymmetric), bank, pani level, season switch |
| RD-6 | Rail + puro desh test (fps, size, seam) |

## 11. Open questions (shudhu RD-4 er age)
- Choto nodi / khal data: **OSM waterway export** (Geofabrik Bangladesh) tumi download kore dite parbe? na pele sudhu 44 boro nodi + hand line.
