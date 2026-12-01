# Hilli area terrain fix (pahar-er unchu-nichu)

Problem: Bandarban/CHT-te map-er hill 750 m, kintu pahar ta smooth plateau chhilo (relief shudhu 0.8 m) tai upore gele shob flat lagto.

Fix: pahar-e ridge, valley, spur, chhoto bump add kora hoyeche (jotoi unchu pahar, totoi beshi relief; samatol-e kono change nai).
- game/src/terrain/BdTerrain.ts (notun hillRelief function)
- game/src/core/Config.ts (terrain.hillRelief* number gulo)

Tune: Config.ts -> terrain.hillReliefFrac (beshi = aro unchu-nichu), hillReliefMax, hillReliefWave (ridge-er duri, m).
Note: height ekhono ANUMAN (real DEM nai). Real DEM (SRTM) dile aro thik hobe.
