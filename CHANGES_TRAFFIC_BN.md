# CHANGES - TRAFFIC 2a (lean AI cars on ALL real roads), v0.41

Shob road (OSM tile) e AI gari cholbe. Global graph nai: road tile stream hole line gulo graph e jay, player er kache gari spawn hoy.

NEW  game/src/traffic/RoadGraph.ts      - stream howa road line gulo (car road only: motorway..track, footway/cycleway/steps bad), junction = shared node (6 m grid)
NEW  game/src/traffic/LaneDriver.ts     - line follow, LEFT lane, bend e slow, samner gari/manush dekhle brake, junction e kokhono turn
NEW  game/src/traffic/TrafficManager.ts - 80..230 m dure spawn (max 12), 320 m dure / stuck / wreck 60 s / ground nai hole remove
NEW  game/src/traffic/index.ts
EDIT game/src/roads/RoadLines.ts        - setTrafficSink hook + TrafficLine (highway name, median, bridge)
EDIT game/src/vehicles/VehicleManager.ts- spawnAI(spec, world, yaw, brain, body?)
EDIT game/src/core/Config.ts            - traffic.enabled / max / spawnMin / spawnMax / removeDist / interval
EDIT game/src/core/Engine.ts            - graph + TrafficManager wiring (fixedUpdate before vehicles, update after)
traffic/AIDriver.ts (stub interface) change hoy nai.

Limit: gari te manush nai (people = Step 2b), signal / overtake / U-turn nai, bridge line e spawn hoy na (cholte pare),
divided highway e direction jana nai (centre e cholbe, ulta dik e jete pare), spawn shudhu jekhane physics ground ase.
Check: tsc (stub three, rough) kono wiring error nai; LaneDriver + RoadGraph node logic test (L-road, junction, lane) cholse. Real typecheck / test:stream / build / headless = NOT RUN.
