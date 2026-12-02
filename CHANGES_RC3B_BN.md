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
