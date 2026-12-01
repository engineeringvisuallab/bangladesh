# CHANGES - BORDER-WALL (v0.22): International boundary te 5 m transparent wall

## Ki holo
- Bangladesh er real international boundary (`International_Boundary` shapefile, India + Myanmar, ~3905 km) er upor 5 m ucchu, transparent (soft cyan) wall.
- Wall er pa 1.5 m mati/pani er niche dhuke thake (slope e gap dekha jay na), upor e patla ujjol line. River / sea er upor diye border gele wall pani-r surface theke uthe.
- Sudhu **visual**. Collider nai. Game ager moto map raster er playable edge e thamay (`insidePlayable`).
- Player er 5 km er moddhe tile (1 km) gulo toiri hoy, 6.5 km er baire gele muche jay. Memory / FPS e cost kom (test: ~10-40 tile, 1-3 ms).

## Notun / bodlano file
- NEW `game/src/world/BorderWall.ts`
- NEW `game/public/data/bd_border.json` (290 KB, delta-coded game metres)
- NEW `tools/preprocess/make_bd_border.py` (pure python + numpy + pillow: `python3 tools/preprocess/make_bd_border.py data/shapefile/BD_Map game/public/data`)
- `game/src/core/Config.ts` -> `Config.borderWall` (enabled, height 5, colour, opacity, tile / radius)
- `game/src/terrain/BdMapLoader.ts` + `terrain/index.ts` -> `loadBdBorder()`
- `game/src/core/Engine.ts` -> file load (missing file = wall nai, error nai)
- `game/src/world/WorldManager.ts` -> BorderWall toiri, update, dispose

## Boddho / sotto kotha
- Browser e chalano hoy ni, `npm install` kora jay ni (network off). `BorderWall.ts` strict TS check pass (three er stub diye) ar node e fake terrain diye tile logic test pass. Tumi `npm run typecheck` + browser e dekho; error hole F12 Console text pathao.
- **Wall vs game stop-line mile na**: playable edge ashole 250 m raster (`bd_a.png`) theke ashe. Border line er upor sdf: median 50 m, 90% jaygay 312 m er moddhe, kichu jaygay (coast er kache) beshi. Tai kothao wall er age / pore thamte paro. Fix = border polyline theke exact stop (next step, tumi bolle).
- Sea te playable edge (coast theke 12 km) e wall nai, karon shapefile e sudhu land border ache.
- Pahari jaygay ground height approximate (DEM nai), tai wall o sei approximate ground ke follow kore.
- Wall on/off: `Config.borderWall.enabled`.
