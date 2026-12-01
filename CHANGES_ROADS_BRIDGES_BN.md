# Step 2g + T3b-FIX (v0.17)

## Ki holo
1. **Play (pause) icon**: ager moto shob somoy thakbe na. Mouse capture na thakle 2.5 sec dekhay, tarpor fade hoye jay; mouse nadle abar 2.5 sec ashe. (`ui/HUD.ts`)
2. **Gach**: shob jaigai ager cheye ~3 gun beshi (ghono). Road er upor ba road edge er 4 m er moddhe kono gach nai (real road shapefile er jonno). Bot gach prai nai (0.3%). (`vegetation/TreePlacement.ts`, `core/Config.ts`)
3. **Flat road**: real road (shapefile) er upor ground level e flat asphalt road. Road width APATOTO ANUMAN (shapefile e width nai): Primary 16 m, Secondary 9 m, Other 7 m (Config.roadLines.surface.halfWidth). Majhkhane + kinar line (4 m half-width er upor).
4. **Auto bridge**: road jekhane nodi/pani cross kore sekhane bridge: duto ramp (max 5%), pani theke 5.5 m uchu flat deck, railing, pier. Deck er Rapier collider ache (gari + player uper diye jay).
5. 7 ta hat-e lekha Khulna test road ekhon OFF (`Config.roads.testRoads`). Real road gulo ager moto key 3 diye centre line + naam dekha jay.

## Files
- game/src/roads/RoadLines.ts (tumi dile, ami change kori ni)
- game/src/roads/BridgePhysics.ts (new)
- game/src/world/WorldManager.ts, game/src/terrain/BdTerrain.ts, game/src/core/Config.ts
- game/src/vegetation/TreePlacement.ts, game/src/ui/HUD.ts, game/src/ui/MiniMap.ts
- game/scripts/stream-test.ts, PROJECT_STEPS.md

## Check
- `test:stream`: notun 9 ta check pass (bridge, collider, ball deck e thake, gach road e nai). Ager 3 ta FAIL ager moto (shudhu test road, game e ar nai).
- `npm run typecheck` / `build` sandbox e cholena (type package bhanga). Tumi chalaye error dile pathao.

## Tune korte hole (Config.ts)
- Gach kom/beshi: `vegetation.trees.plainChance / villageChance / villageShare`
- Road width: `roadLines.surface.halfWidth` [Primary, Secondary, Other, Trail]
- Bridge uchute: `roadLines.surface.bridge.clearance`
