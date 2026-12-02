# SH-2a - Shimabari satellite ground in the game (v0.29)

## Ki holo
- Union er prottek 500 m chunk e (155 tile er moddhe jeta ache) ground er **upor satellite tile** dekha jay. Procedural ground (ghas / mati) niche ache, tar upor satellite alpha-blend kora.
- **Kemon**: chunk build hole terrain geometry te `uv` + `aSat` (opacity) attribute jog hoy, ar **ek ta extra mesh** (same geometry, alada material) satellite tile ta ground er upor ankhe. Mesh ta chunk er shathe dispose hoy.
- **Union er baire fade**: `sat_lines.json` er union polygon theke 10 m cell er mask (inside = 1, baire `Config.shimabari.fadeM` = 120 m er moddhe 0 te kome), tai shimana te hard edge nai, ager ground look e mishe jay. Mask build ~40 ms, ekbar.
- **Lazy load + cache**: tile chunk build er shomoy fetch hoy (`s_<cx>_<cz>.jpg`). Cache ref-counted: chunk unload hole tile er use kome; use na thakle 6 ta (`keepUnused`) rakhe, baki `dispose()`. LOD 0-1 e 1000 px, LOD 2-3 e 500 px (GPU memory ordhek).
- **Seam**: uv half-texel inset (tile er edge texel er kendro = chunk er edge), tai pashapashi tile er majhe clamp line hoyna. (Browser e dekha hoyni, niche \"Sotti kotha\".)
- **Kache**: 0.5 m/px chhobi kache soft, tai 60 m er moddhe (`detailNear`) shader e halka fine grain (absolute world position, floating origin e nare na) mishano. Eta shudhu halka; ashol detail chhobi theke ashbe na (handoff e likha).
- **Switch**: `Config.shimabari.satellite` (start e on/off) ar **key 9** (game e on/off, touch menu te \"Shimabari satellite (9)\"). Key 9 vehicle menu / goto panel khola thakle kaj kore na (ager key 3 er moto).

## File
- NEW `game/src/world/SatelliteLayer.ts` (mask, tile cache, overlay material)
- `game/src/world/WorldManager.ts` (chunk build e `attachSatellite`, release e dispose, `toggleSatellite`, origin set)
- `game/src/core/Config.ts` (`Config.shimabari`)
- `game/src/core/Engine.ts` (key 9)
- `game/src/input/TouchControls.ts` (menu button)
- `PROJECT_STEPS.md`, `HANDOFF_SHIMABARI_BN.md` (status)

## Ki dekhbe (user)
1. `npm run dev`, key **0** (GotoPanel) -> Shimabari union e jao. Ground e satellite dekha jabe; key **9** diye on/off compare koro.
2. Union er sheema (cyan line er jaygay) e jao: baire 120 m er moddhe satellite dhire dhire sobuj ground e mishe jay.
3. Ghor / gach er chhaya chhobi te baked, tai 3D object boshale duita dekha jabe (SH-5 e handle hobe).
4. Road centre line (key 3) satellite er road er shathe milche kina dekho. **Offset thakle ekhon-i bolo**, SH-3 e shift / warp dibo.

## Sotti kotha (test)
- `tsc --noEmit` pass, `vite build` pass.
- `npm run test:stream`: 5 ta FAIL, **ager zip e o same 5 ta FAIL** (road dash / ribbon / bend / Bandarban hill / road file count), amar change er por notun fail nai. Headless test e satellite load hoy na (browser lage).
- Fade mask polygon diye alada test kora: ei polygon e 1 chunk ground e ~0.98 -> 60 m baire 0.38 -> 100 m 0.02 -> 140 m 0. Union er bhitor 1.0.
- **Browser e chalano hoyni.** Texture orientation (north-up), seam, GPU memory, fps, key 9 -- shob browser e dekha baki. Ulto / ghurano dekhle screenshot + HUD X Y Z pathao.
- Satellite ar road (OSM) er absolute offset ekhono check hoyni (SH-3).
