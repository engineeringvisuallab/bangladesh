# Step 0 report (dekha) - Bangladesh game

## Zip 1: Bangladesh_full_v0_2.zip (2968 file)
- game/ = chalu Bangladesh game (Three.js + Rapier, Vite). 100 ta src file: physics, camera, vehicles, people, weather(rain), water, terrain (placeholder BdTerrain), 500 m chunk streaming.
- evcity-full/ = puro EVCity (967 src, 661 docs, 497 scripts). Eta game e ekhono port hoyni.
- reference/evcity/ = water/roads/vegetation er read-only copy.
- PROJECT_STEPS.md + MODULE_INVENTORY.md = porting order (group 1-9).
- game/ er bhitore "EVCity" naam ache 6 ta file e: core/BootTimer.ts, core/Engine.ts, vehicles/Cockpit.ts, VehicleSpec.ts, VehicleModel.ts, VehicleManager.ts (porer step e rename).
- game/ e ekhono: terrain placeholder (test river x~900, 2 lake, test highway x=250), rail/traffic stub.

## Zip 2: BD_Map.zip (CRS UTM 46N)
- Division_Boundary: 8 polygon (Barisal, Chittagong, Mymensingh ...). bbox x -5k..467k, y 2.29M..2.95M
- International_Boundary: 72 polyline (BORDER = INDIA ...)
- Major_River: 44 polygon (TYPE=Water, RIVNAME mostly khali)
- Elevation/pahar data nai.

## Zip 3: KWASA_LANDBASE.zip (CRS UTM 45N, alada zone)
- ROW: 33 polygon, LayerName=ROW (right-of-way), Khulna er ~10 km x 15 km (x 755k..765k, y 2.52M..2.536M). Zone 45N, tai BD_Map er sathe reproject lagbe.

## Sob milale
- Desh er shape + nodi + Khulna ROW ache. Pahar er height data nai, tai pahar (Chattogram/Sylhet/CHT) apatoto approx banabo (config e).
