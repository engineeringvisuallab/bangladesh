# SH-2b - Union package schema + streamer (v0.30)

## Ki holo
- **5 category**, ek chunk file e: roads (r), water (w), buildings (b), trees (t), fields (f). Format, unit, rule: `docs/SHIMABARI_PACKAGE_BN.md`.
- **Chunk file**: `game/public/data/shimabari/pkg/p_<cx>_<cz>.json`, manifest `pkg_index.json`. Ekhon **117 ta chunk, shob empty**.
- **Game e streamer**: `game/src/world/UnionPackage.ts` (types, validator, loader, cache, builder registry). `WorldManager` chunk build e `attachPackage()` chalay, chunk unload e dispose. Switch: `Config.shimabari.package`.
- **Converter skeleton**: `tools/preprocess/make_shimabari_pkg.py` (`init`, `validate`, `selftest`, `Package.put`). Pure Python, notun data = script abar chalao.
- **Test**: `npm run test:pkg` (25 check).
- Satellite (SH-2a) ar package alada, ekta onnota ke chhuye na.

## File
- NEW `game/src/world/UnionPackage.ts`, `game/scripts/pkg-test.ts`, `tools/preprocess/make_shimabari_pkg.py`, `docs/SHIMABARI_PACKAGE_BN.md`
- NEW `game/public/data/shimabari/pkg_index.json` + `pkg/*.json` (117, 0.5 MB)
- `game/src/world/WorldManager.ts`, `game/src/core/Config.ts`, `game/package.json` (`test:pkg`), `PROJECT_STEPS.md`, `HANDOFF_SHIMABARI_BN.md`

## Sotti kotha (test)
- `tsc --noEmit` pass, `vite build` pass, `npm run test:pkg` **25/25 ok** (real empty chunk file load, schema accept / reject, builder + dispose + LOD + cache + dead chunk).
- `test:stream`: ager moto **5 FAIL (same 5, unrelated)**, notun fail nai.
- Python `selftest` / `init` / `validate` pass.
- **Browser e chalano hoyni.** Ekhon kono builder nai, tai game e **kichu dekha jabe na** (ei step er acceptance: empty package load hoy, streamer e boshe). Browser e F12 Console e error / "Package chunk ... rejected" warn ashle pathao.
- Notun-ta ki: kono bhaggo e na, tai user er dekhar kichu nai. SH-2a (satellite) browser OK ekhono ashe ni: ager step er screenshot / "OK" dio.
