# RC-3b step 1 - Dhaka Elevated Expressway game e uthlo (v0.46)

## User er kotha
RC-3b: elevated structure game e uthano. Prothome SHUDHU Dhaka Elevated Expressway (type 0). Engineer hisebe design.

## Engineer design (shob songkha ANUMAN, e:1, `game/public/data/elevated_design.json`)
| Ki | Man | Keno |
|---|---|---|
| Deck uchute | smoothed jomi theke 9 m (expressway) | user: 8-10 m |
| Deck motay | 1.6 m | box girder anuman |
| Ramp | 1:25 (4 %), duto prante | user |
| Jomi theke niche faka | >= 5.5 m (deck er niche) | nichu road er jonno |
| Ramp er shuru | jei road e mile (road profile er crown) | ground road er sathe mile |
| Vertical curve | +-40 m moving mean | kink na hoy |
| Pillar | prottek 30 m, duto carriageway (~12 m dure) er MAJHKHANE 1 ta column 1.6 x 2.0 m + crosshead (lomba beam) duto deck er niche; alada hole nijer deck er majhe | user: pillar median e |
| Parapet | concrete 1.1 m uchu, 0.45 m chora | |
| Embankment | shudhu jekhane deck jomi theke < 2.5 m uchu (duto ramp); deck er niche jomi / road clear | user |
| Collider | deck (slab + parapet) + pillar (column + crosshead), Rapier | user |

## Ki holo
- `tools/preprocess/make_elevated_deck.py` (offline): elevated.json er piece jure carriageway chain, DEM theke jomi, deck profile, pier list -> `roads/elevated_deck.json` (48 KB) + `elevated_deck_report.md`. `selftest` 6/6. Bat: `RUN_ELEVATED_DECK.bat`.
- `RoadLines.ts`: `buildElevated` (deck piece, pier, ramp embankment), deck line e ribbon + road bed bondho, water scan bondho, mesh e pillar + crosshead + parapet. `Config.roadLines.elevated`.
- `BridgePhysics.ts`: deck e notun thickness / parapet, pillar collider (column + crosshead).
- `BdMapLoader.ts`, `BdTerrain.ts` (`sampleNatural`), `WorldManager.ts`, `package.json` (`test:elevated`), `scripts/elevated-test.ts`.

## Songkha (Dhaka Elevated Expressway)
- Duto carriageway chain: 11.9 km + 10.0 km (OSM e duto line er length alada). Deck 7.6 .. 21.9 m (jomi 6.7 .. 13.1 m), jomi theke max 9.3 m. Steepest 4.0 %. Pier 380 (majhe 283, nijer deck e 97). Deck chora 9.3 m (2 lane x 3.65 + 1.0 shoulder dui pashe).
- Baki 4 ta choto chain (3.3 km, ramp / loop) ground e thakbe = step 3.

## Test (sotti kotha)
`npm run test:elevated` ALL OK, `typecheck` OK, `build` OK, `test:bed` / `test:width` ALL OK. `test:stream` e ager moto 5 ta FAIL (ager zip e-o chilo, purono check). **Browser e dekha hoyni.**

## Limit
- Ek deck er shuru (89460, -101238) DEM er 4.6 m niche (DEM ar road profile mile na): oikhane ramp cutting e shuru hoy.
- AI gari deck e cholbe na. Pillar / parapet shudhu box.
- Ramp / slip road er sathe jora = step 3. Baki expressway (Mawa-Bhanga ...), flyover, viaduct = porer step.

## Dekho (browser e)
1. Key 0 diye Dhaka (Banani / Kuril / Airport road e) jao: uchu deck, majhe pillar, dui pashe parapet, niche road / jomi thik ache?
2. Deck e uthe gari chalao (ramp 1:25), deck theke pore jaoyar kono jaygay faka?
3. Ramp er shuru / shesh e road er sathe mil, F12 Console error, FPS.
Screenshot / Console text pathao.

---

# RC-3b step 3 - ramp / slip road jora (v0.47)

## Ki dekhlam
- 4 ta choto chain (3,284 m) shob ek jaygay, deck er dokkhin prante (x 88.7k..89.6k, z -100.3k..-101.2k). Jomi samtal (DEM 12.2 .. 13.6 m), main deck A okhane 9 m uchu (y ~21 m).
- Chain 0 (1223 m) ar chain 1 (1200 m) A er sathe lage (0.8 m / 2.3 m) = ramp. Chain 2 (581 m) B er shuru te (jekhane deck jomir level e) ar chain 3 (280 m) kono deck e lage na = ground road, ground e thakbe.

## Ki holo
| Ki | Man |
|---|---|
| Ramp chain | chain er ek prant main deck er 15 m er moddhe ar deck jomi theke >= 2.5 m uchu hole |
| Nose | ramp ta oi jaygay kete deye shuru, jekhane duto deck er majher durotto >= hw main + hw ramp - 0.5 m (7.0 m, chain 0 e 73 m, chain 1 e 72 m kata gelo) |
| Height | nose e main deck er height (jump 0), tarpor 1:25 (3.94 % design) e nameche, jomi te flat, shesh prante ground road er crown |
| Chora | 1 lane = 3.65 m + shoulder 1.0 dui pashe, hw 2.83 m |
| Pillar / parapet / collider | main deck er moto; pillar shudhu ramp er centre line e (median pair na) |
| Embankment | shudhu jekhane deck jomi theke < 2.5 m (ramp er nichu ang) |

## Songkha
- Ramp 1: 1150 m, 21.22 m theke 14.06 m (jomi 13.6). Ramp 2: 1128 m, 20.98 m theke 12.66 m (jomi 12.3). Pier 394 (median 287, single 107).
- Ground e roilo: 581 m + 280 m.

## Profile dip (4.6 m cutting) fix
- DEM okhane 250 m porjonto samtal 12.3 m. Karon road profile (RD-1): OSM bridge piece er profile duto prante er moddhe sojasuji line, ar oi prante crown 7.6 m. Jei ground road oi prante mile se-o 7.6 e name (game e 4.6 m gorto).
- Fix: `make_elevated_deck.py fixprof` - chain er prante 150 m er moddhe, jekhane crown DEM er 2 m niche ar jomi samtal, oi vertex = DEM + 0.3 m. 27 vertex, shudhu `game/public/data/roads/prof/z_17_-21.json`. Tobe 1928 / 2220 line e ekhon steepest 5.9 / 6.3 %.
- Aro dur e onno bridge-flag piece e 7.5 / 7.6 m crown ache (Dhaka er onno jaygay, onno structure), oigulo chhui ni.

## Test (sotti kotha)
- Python: `selftest` 10/10, `check` ALL OK (ramp grade 3.94 %, junction jump 0.00 / 0.01 m, duto deck overlap nai, ground prante 0.45 / 0.37 m jomi er upor, kokhono DEM er niche na; main deck B shuru ekhon DEM er 0.4 m upor). Main deck grade 4.00 / 4.01 % (1 cm rounding).
- TS (`test:elevated` e ramp check add kora, `RoadLines.ts` e shudhu `r?: number`): syntax check OK, kintu **AI er sandbox e node_modules nai (three, rapier, vite), tai typecheck / build / test:elevated / test:stream chalano jayni**. Tumi chalao.

## Limit
- Junction e main deck er parapet kora (continuous), tai gari deck theke ramp e uthte / namte pare na. Parapet khola (opening) = ekta chhoto alada step.
- Ramp shuru er 72 / 73 m (nose) main deck er sathe ek jaygay; ramp er "gore" shape / taper nai, ramp er shuru e ekta khola mukh.
- AI traffic ramp e cholbe na. Pillar / parapet box. Songkha shob e:1.

## Dekho (browser e)
1. Key 0, x 89400 z -100850 (chain 0 er shuru) ar x 89320 z -100340 (chain 1 er shesh): main deck er pashe ramp, nose e height mile?
2. Ramp ground e namar por road er sathe mil, gorto nai (agey (89460, -101238) e 4.6 m gorto chilo).
3. F12 Console error, FPS.

---

# RC-3b step 4 - baki type 0 expressway game e (v0.48)

## Ki holo
- Mawa-Bhanga, Dhaka-Mawa, Bahaddarhat Elevatedway, Dewanhat Elevatedway + ager Dhaka Elevated Expressway, shob ek file e (`roads/elevated_deck.json`, 118 KB). Command: `make_elevated_deck.py run game\public\data --type 0 --name ''` (bat updated).
- Tool niyom (notun): (1) chain `minChain` 1500 m er choto hole-o main deck jodi **ek-i naam er parallel partner** (4..40 m dure) thake ar >= 1200 m; (2) `minChainName`: Dewanhat 1000 m (ek line, duto carriageway na); (3) pillar jora **naam diye** (age structure number diye, tai Mawa-Bhanga / Bahaddarhat e median pillar hoto na, ekhon median pillar majhkhane); (4) crown DEM er 10.5 m er beshi uchu hole DEM + 0.4.

## Songkha (e:1)
| Structure | Main deck | Ramp | Note |
|---|---|---|---|
| Mawa-Bhanga | 7.73 + 7.76 km | - | nodi 26 %, deck niche faka nodir upor min 7.4 m |
| Dhaka-Mawa | 1.82 + 1.82 km | - | nodi 8 %, min 7.0 m |
| Bahaddarhat | 3.62 + 3.70 + 1.39 + 1.40 km | 290 m + 273 m | pahari (jomi 8.4 .. 24.2 m), deck jomi theke max 9.8 m |
| Dewanhat | 1.06 km | - | ek ta two-way deck, majhe 1 pillar |
| Dhaka Elevated | 11.91 + 9.97 km | 1150 + 1128 m | v0.47 er moto |
Joma: main deck 52.2 km, ramp 2.8 km, pillar 911 (median 681).

## Bahaddarhat 90 % grade
- Karon: ek chain er shuru (x 235188, z 55456) e DEM 8.4 m kintu profile crown 24.8 m (16.4 m uchu). Fix er por 4.00 %. Ekta chain (1.39 km) er shesh e ground road er crown DEM er 2.1 m niche (jomi samtal na, tai chhui ni, NOTE report e).

## Mawa-Bhanga nodi / hill
- Hill nai (jomi 1.0 .. 6.9 m). Nodir upor deck: deck - slab - jomi >= 7.4 m (min limit 5.5 m). `check` e test.

## Ground e roilo (tomar decision)
- 16 chain, 8.8 km: Mawa-Bhanga 699 / 705 / 454 / 456 / 641 / 643 / 1128 / 1003 m, Dhaka-Mawa 424 x2 / 604 x2 / 101 m, Dhaka 581 / 280 m, Dewanhat 43 m. Ki cross kore data nai.

## Test (sotti kotha)
- Python `selftest` 10/10, `check` ALL OK (grade, ramp junction, nodi clearance). TS `test:elevated` er mid-deck test Dhaka deck e (ager moto), syntax OK, kintu **typecheck / build / test:elevated / test:stream AI chalate pare ni (sandbox e node_modules nai)**.

## Limit
- Parapet junction e khola na (ramp e gari jay na). Ramp / pillar / parapet box. AI gari deck e na. Bahaddarhat / Dewanhat er ground road er shathe ramp er mil ar nodi / hill e pillar er foundation browser e dekha hoyni.

## Dekho (browser e)
1. Mawa-Bhanga: key 0 diye x 75103 z -65079 (nodir upor), deck uchu, majhe pillar, niche nodi faka?
2. Bahaddarhat: x 234658 z 55694 (pahari), deck pahar er upor 9 m thake? Ramp x 235967 z 55382.
3. Dewanhat x 233883 z 59070: ek deck, majhe pillar.
4. F12 Console error, FPS (deck onek beshi).

---

# RC-3b step 5 - flyover (type 1) game e (v0.49)

## User er kotha
"ok pending kaj ta ses koro. shimabari er kaj r hboe na." -> handoff er next step = RC-3b step 5 flyover. Shimabari (SH-1b / SH-4 / SH-5) bad.

## Ki holo
- Flyover ar expressway **ek file e**: `make_elevated_deck.py run game\public\data --type 0,1 --name ''` (bat updated). Prottek deck e notun field: `t` (type), `th` (slab motay), `j` ([shuru, shesh] mid-air junction kina). File e `designs` (type onujayi design). Game: `RoadLines.buildElevated` ekhon deck er nijer `th` nay (flyover 1.2 m, expressway 1.6 m).
- **Mid-air junction:** boro / type 0 structure age bana hoy. Jei chain er prant onno deck er UPOR (tar half width er moddhe, jomi theke >= 2.5 m uchu) shesh hoy, se oi deck er height e shuru / shesh hoy (ager moto mati te neme ashe na). 19 ta flyover deck e eta holo (Moghbazar-Mouchak, Mayor Hanif, Khilgaon loop, Mirpur-Banani, Kalshi, Tajuddin Avenue ...).
- **Deck er upor deck (crossing):** duto deck jodi ek-ta arekta ke kate (kon > ~32 deg) ar height e 1 m er beshi tofat kintu clear + slab er kom, upor er deck ta uchu kora hoy (1:25 er kom grade e "cone"). Fixed prant (junction) kokhono nara hoy na. Holo: Dhaka Elevated Expressway Mohakhali Flyover (age 2.0 m tofat), Tejgaon Link (2.0 m), Kuril (5.5 m) er upor uthlo (ekhon >= 7.2 m); Mayor Hanif nijer loop er upor; Khilgaon loop.
- Choto chain jeta 1:25 e namte pare na: onno prant onno deck e thakle **connector** (duto deck er majhe sojasuji), na hole ground road thake (Mayor Hanif er 139 m piece).
- Pier jora naam diye, ekhon choto/boro hater, `-` / space alada hole-o ek (Moghbazar-Mouchak = Moghbazar Mouchak).
- Curve / loop e chord arc er cheye choto, tai grade chord e-o clamp (1:25 er niche).

## Songkha (e:1)
| Ki | Man |
|---|---|
| Flyover | 21 naam, 55 deck, 50.6 km, deck jomi theke 7 m, slab 1.2 m, pier 25 m por por, ramp 1:25 |
| Joma pier | 1928 (median 1417) |
| Ramp | 5 (3.1 km); notun: Dhaka Elevated er 280 m piece ekhon Tejgaon Link Flyover theke neme ashe (age ground e chilo) |
| Type 0 | Dhaka Elevated 3 crossing e max 5.3 m uchu holo; baki expressway max 0.14 m bodlalo (grade ekhon real sample distance ar chord e mapa hoy, ager 4.01 % rounding gelo) |

## Test (sotti kotha)
- Python: `selftest` 10/10, `check` ALL OK (2 ta WARN: Kalshi -2.5 m, Dewanhat Overpass -2.9 m = ground road cutting e, NOTE report e).
- TS (ebar AI nijei chalalo, node_modules install kore): `typecheck` OK, `build` OK, `test:elevated` ALL OK (notun: flyover count, `th`, 3 ta crossing gap, flyover deck e ball thake), `test:bed` / `test:width` ALL OK, `test:stream` ager 5 ta purono FAIL (notun FAIL nai).
- **Browser e dekha hoyni.**

## Limit
- Same-level crossing (|dy| <= 1 m), jemon Moghbazar / Khilgaon / Bhulta / Tajuddin x Malibagh: duto deck ek height e kate. Parapet duto deck er-i ache, tai junction e gari parapet e atkabe = "ramp junction / parapet opening" step (porer kaj). Bhulta te asole ek ta arekta er upor diye jay kina data te nai.
- `fixprof` type 1 e chalano hoyni (33 vertex, kichu te grade 13..45 % hoye jeto); deck shudhu ground road er crown dhore.
- Pillar / parapet ekhono box. AI gari deck e cholbe na.

## Dekho (browser e)
1. Mohakhali: key 0, x 89729 z -102600: Dhaka Elevated upore, Mohakhali Flyover niche, majhe faka?
2. Moghbazar-Mouchak x 91150 z -98910 ar Malibagh x 90260 z -99285: branch gulo deck er height e mile, mati te gorto / jump nai?
3. Mayor Hanif x 92700 z -95240 (loop er upor loop), Khilgaon x 92620 z -98350.
4. Kuril x 92300 z -107727, Bhulta x 107180 z -103040.
5. F12 Console error, FPS (deck ager cheye 2 gun).

---

# RC-3b step 6 - viaduct (type 2) game e (v0.50)

## User er kotha
"ok next step" (v0.49 flyover OK) -> step 6 viaduct.

## Ki holo
- Viaduct (type 2 = OSM e `bridge` flag, naam e flyover / expressway nai, major road >= 200 m ba je kono road >= 500 m) ekhon expressway + flyover er sathe ek file e: `make_elevated_deck.py run game\public\data --type 0,1,2 --name ''` (bat updated, ~2 minute lage). Deck jomi theke 6.5 m, slab 1.2 m, pier 25 m, ramp 1:25 (e:1).
- **Je gulo deck hoy NA (ground road thake, ager moto):**
  - Nodir upor (250 m river mask e pore) 43 chain, 42.1 km: egulo nodir bridge, game er automatic water bridge (RC-3a rule) bananor kaj kore (Lalon Shah, Payra, Kanchpur, Kalna, Tista ...).
  - Choto road (tertiary / village / service) e 1000 m er beshi lomba "bridge" = OSM tag er vul (jemon Hoglabunia Matibhanga Road 6.9 km, Pangsha to Narua 6.6 km): 11 ta. Seema `elevated_design.json` e `minorMaxM`.
  - Pahari road jar duto prant er height tofat 1:25 er cheye khara: 1 ta (x 291098 z 89867).
  - Onno deck ke khub kache diye kate ar uthte pare na: 2 ta choto unnamed piece (Kuril / Pragati Sarani er kache).
- Baki tool niyom step 5 er moto (mid-air junction, crossing e upor er deck uchu, crossing pass 7 bar porjonto).

## Songkha (e:1)
| Type | Deck | Km | Note |
|---|---|---|---|
| 0 expressway | 18 | 56.1 | ramp shoho |
| 1 flyover | 55 | 50.6 | v0.49 er moto |
| 2 viaduct | 248 | 151.0 | 78 naam + 100 naam chhara: Bogra City Bypass, Dhaka-Chattogram Hwy, Purbachal Link Road, Dhaka-Narayanganj Link, Dhaka-Rajshahi, BRT Line 3, Aminbazar, Karnaphuli Tunnel Road, Chattogram er 14.3 km elevated expressway (OSM naam "siddie mey'r mhiuddin caudhurii phlaaiobhaar") ... |
Joma pier 5904. File 663 KB (age 243 KB).

## Test (sotti kotha)
- Python `selftest` 10/10, `check` ALL OK (2 WARN ager moto: Kalshi, Dewanhat Overpass cutting).
- TS: `typecheck` OK, `build` OK, `test:elevated` ALL OK (notun: viaduct count; viaduct er niche faka shudhu >= 1.5 m dhora hoy, karon choto viaduct duto ramp er majhe puro 6.5 m e uthte pare na; ramp er ground prant highway embankment er crown e (<= 10.5 m) milte pare), `test:bed` / `test:width` ALL OK, `test:stream` ager 5 ta purono FAIL.
- **Browser e dekha hoyni.**

## Limit
- 2 jaygay deck kache kache: Dhaka Elevated x unnamed viaduct (x 90144 z -104889, 1.7 m) ar Mayor Hanif x unnamed (x 92701 z -95240, 5.5 m). Duto-i junction er 80 m er moddhe, tai tool chhuy ni.
- Choto viaduct (300-400 m) puro 6.5 m e uthe na, majhe ektu kom (ramp 1:25).
- Viaduct er naam OSM theke; naam chhara 100 ta. Kon gulo sotti viaduct ar kon gulo shudhu culvert / choto bridge, data te nai.
- FPS: deck ar pier onek beshi (pier 1928 -> 5904). Chunk e shudhu kacher gulo bana hoy, kintu browser e FPS dekho.

## Dekho (browser e)
1. Bogra City Bypass (key 0 diye Bogra), Purbachal Link Road (Dhaka purbo), Dhaka-Chattogram Highway: uchu deck, pier, duto prante ramp road er sathe mile?
2. Chattogram elevated expressway: Bahaddarhat theke shuru, pahar er upor.
3. Nodir bridge (Kanchpur, Lalon Shah): ager moto automatic bridge ache?
4. F12 Console error, FPS.

---

# RC-3b step 7 - junction e parapet khola (v0.51)

## User er kotha
"ok next" (v0.50 viaduct OK) -> ramp junction: deck theke ramp e gari jete parbe.

## Ki holo
- Game load e (`RoadLines.openJunctions`, `buildElevated` er shesh e) prottek deck piece er duto parapet (dan / bam) check hoy: parapet er jaiga jodi **onno deck er upor ba thik pashe** (tar kinar `junctionIn` = -0.4 m, mane kinar 0.4 m bahire porjonto) ar duto deck er top **0.8 m er moddhe** (`junctionDy`), oi 8 m piece e parapet bana hoy na. Mesh ar Rapier collider duto thekei bad.
- Eta kaj kore: ramp er nose (Dhaka Elevated er 3 ta ramp, Bahaddarhat), branch je onno deck er upor shuru hoy (Moghbazar, Mayor Hanif, Khilgaon, Kalshi ...), ek height e kata kati (Moghbazar, Bhulta, Tajuddin x Malibagh).
- Jekhane duto deck alada height e (ekta arekta er upor diye), kichu khole na. Ek-i deck er nijer piece er sathe kokhono khole na.
- Tool (data): naam chhara carriageway ekhon naam ala carriageway er sathe jora hoy (OSM e prayi ek dik e naam thake). Jora carriageway jodi ekta arekta er upor pore (4 lane tag shudhu ek dik e), choura tar partner er lane nay: Chattogram elevated expressway ar Dewanhat Overpass 4 -> 2 lane. Pier 5720 (median 3204).

## Test (sotti kotha)
- `test:elevated` ALL OK, notun: Dhaka Elevated er 3 ta ramp nose e ramp ar main deck duto tei parapet khola; Dhaka Elevated er majhe duto parapet ache; nose e parapet er jaigay ball felle deck e pore (deck 21.06, ball 21.27; parapet thakle 22.16 hoto). Mot 11704 parapet piece khola (beshir bhag jekhane duto deck ek-i jaigay overlap kore, jemon Chattogram expressway + Bahaddarhat).
- `typecheck`, `build`, `test:bed`, `test:width` OK; `test:stream` ager 5 ta purono FAIL. Python `check` ALL OK.
- **Browser e dekha hoyni.** Gari diye deck theke ramp e jaoya test kora hoyni (shudhu ball).

## Limit
- Khola jaygay ramp ar main deck er majhe 0.3 m porjonto chikon faka thakte pare (gore), parapet nai. Gore er "nose" concrete / road marking nai (RC-3c).
- Divided road er duto carriageway jodi chhuye thake (centre < ~9.5 m), majher parapet khule jay.
- AI gari deck e cholbe na.

## Dekho (browser e)
1. Key 0, x 89394 z -100783 (Dhaka Elevated ramp nose): gari chaliye main deck theke ramp e namo.
2. Tejgaon x 89535 z -101006: Tejgaon Link Flyover theke ramp.
3. Moghbazar x 91150 z -98910: branch e uthte / namte parapet atkay?
4. F12 Console error, FPS.

---

# RC-3c - deck er lane / median / railing detail (v0.52)

## User er kotha
"step 4 koro" -> RC-3c.

## Ki holo (shudhu elevated deck e; nodir bridge ager moto)
| Ki | Kemon (e:1, `Config.roadLines.elevated.detail`) |
|---|---|
| Parapet | New Jersey dhoron: niche 0.35 m uchu chora pa (0.45 m), upore 0.22 m chora deyal, mot 1.1 m |
| Handrail | deyal er 0.3 m upore steel pipe (0.08 m), prottek 8 m e ekta post |
| Lane | 3.65 m lane; one-way deck e lane er majhe dash (3 m dag, 12 m por por); dui pashe edge line |
| Two-way deck | 2-3 lane: ek centre line; 4+ lane: double centre line + concrete median barrier 0.5 x 0.85 m (mesh + collider). Ajker data te 4+ lane two-way deck nai, tai barrier ekhono kothao uthe na |
| Expansion joint | prottek 30 m e deck er upor diye 0.3 m kalo dag |
| Junction | parapet, handrail, median barrier junction opening e bad (v0.51 er moto) |
Collider: parapet ager moto box (1.1 m), handrail er collider nai.

## Test (sotti kotha)
- `test:elevated` ALL OK, notun: deck mesh e steel handrail, expansion joint, lane / edge line ache; handrail er top parapet er upore.
- `typecheck`, `build`, `test:bed`, `test:width` OK; `test:stream` ager 5 ta purono FAIL.
- **Browser e dekha hoyni.**

## Limit
- Deck mesh er vertex ~3.6 gun (Dhaka mid chunk 10.8k -> 39k). Dhaka te FPS dekho; beshi kom hole handrail / post bad deya jay (`detail`).
- Gore e chevron / nose marking nai. Expansion joint shudhu rong (uchu-nichu na). Streetlight / sign nai.

## Dekho (browser e)
1. Dhaka Elevated (x 89729 z -102600) e gari theke namo (F): parapet er shape, handrail, lane dash, kalo joint.
2. Ekta flyover (Mohakhali) ar viaduct (Bogra City Bypass): two-way deck e centre line.
3. F12 Console, FPS (Dhaka).
