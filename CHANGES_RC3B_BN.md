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
