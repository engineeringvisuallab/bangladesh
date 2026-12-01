# OSM road (tile system) - shob ekbare load hobe na

Ki holo: HOT/OSM road file (6 lakh line) 5 km-er tile-e bhag kora hoyeche (game/public/data/roads/, 5762 ta tile, mot 60 MB, gzip-e ~12 MB).
Game shudhu player-er kachher tile load kore (EVCity-r chunk-er moto). Tile ashar age oi jaygar chunk build hoy na, tai chunk kokhono road chhara thake na.
- Class 0 = motorway/trunk/primary, 1 = secondary/tertiary, 2 = residential/unclassified/service/road. Trail (path, track, footway) apatoto nai.
- Road-er asol naam HUD-e ar key 3 label-e. Tile ashle label gulo abar toiri hoy.
- Bridge: ager moto game nijei pani dekhe bridge banay. OSM-er bridge flag file-e ache (b:1) kintu ekhono use hoy ni. Tumi pore real bridge thik korbe.
- tile na thakle ager moto bd_roads.json (shudhu boro road, 4.7 MB) load hoy.

Files:
- game/public/data/roads/ (index.json + r_<ix>_<iz>.json), game/public/data/bd_roads.json
- game/src/roads/RoadLines.ts, RoadLabels.ts, index.ts; game/src/terrain/BdMapLoader.ts, index.ts; game/src/core/Engine.ts, Config.ts; game/src/world/WorldManager.ts; game/src/ui/CoordHud.ts
- tools/preprocess/make_bd_road_tiles.py (tile banay), make_bd_roads_osm.py

Note: ekbar load hoye jawa tile memory-te thake (ekhon unload nai). Notun OSM data ele: python3 tools/preprocess/make_bd_road_tiles.py <roads_lines> game/public/data/bd_meta.json game/public/data/roads 2 5000
