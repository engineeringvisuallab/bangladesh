# CHANGES - RIVER DEPTH (v0.25)

## Ki holo
- Nodir bed ager cheye onek gobhir. Choto nodi: ~4 m + bank 1 m = proy 5 m. Boro nodi (Padma / Jamuna / Meghna type, onek chaora): modhykhane proy 14 + 1 = 15 m.
- Chaora nodi ke code "boro" dhore ei bhabe: nodi coverage `riverRingM` (600 m) er ringe 8 ta point e gor kore (`BdTerrain.riverInner`). Modhyer dike beshi gobhir, par er dike dhal.
- Dhire dhire (900 m scale) depth ektu kombesi hoy (thalweg), jate bed sob jaygay ek na hoy (+-25 %).
- Par (bank) ager cheye ektu khara: carve `sm(0.08, 0.6, river)`.

## File
- CHANGED `game/src/terrain/BdTerrain.ts` (river block + `riverInner`)
- CHANGED `game/src/core/Config.ts` (`riverDepth` 5 -> 4, NEW `riverDepthWide` 14, `riverRingM` 600)

## Tune
- Aro gobhir: `riverDepthWide` barao (20-25). Choto nodi gobhir: `riverDepth`.
- Water level (pani-r upor) change hoy ni, shudhu bed niche gese.

## Sotti kotha
- Browser e / `npm run build` e chalano hoy ni (shudhu syntax check). Main game zip ashe ni, tai ager merged file er upor kora.
- River raster (bd_a.png G) 250 m cell: choto nodi / sharu nodi ekhono jhapsa. Seta alada step (finer river raster).
- `Major_River.shp` e shudhu 44 ta boro polygon (251 550 point), width / depth / nam (RIVNAME khali) nai. Choto nodi / khal ei data te nai.
