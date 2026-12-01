# CHANGES - DEM (v0.23): real elevation (Copernicus GLO-90)

## Ki holo
- Game er jomi ekhon **real height**: tumi je `output_hh.tif` (Copernicus GLO-90, 90 m) dile seta theke. Plain + pahar duto-i DEM theke ashe (ager banano plain slope + approximate hill zone ar noy).
- Khulna ~5 m, Dhaka ~11 m, Rangpur ~35 m, Chattogram ~17 m, Saka Haphong ~1000 m (real ~1050 m).
- Border er opare (India / Myanmar) pahar-o real, 10 km porjonto detail, tar pore smooth (keu shekhane jay na).
- `hill` raster (`bd_b.png` R) ekhon DEM theke: valley floor theke 6 m er beshi uchu holei hill. Gach / ground colour / minimap / grass sob ei real hill dekhe cholbe.
- Nodi: pani-r level = oi jaygar valley floor (DEM er lowest within ~700 m), DEM er cheye max 6 m niche. Nodi er jaygay carve ager moto, kintu uttor / pahare ar onek gobhir canyon hoy na.

## File
- NEW `game/public/data/bd_dem.bin` (8.4 MB, 125 m grid, zlib, delta-coded)
- CHANGED `game/public/data/bd_b.png` (R channel = real hill), `bd_meta.json` (`dem` entry)
- NEW `game/src/terrain/BdDem.ts` (decoder + smooth bicubic height)
- CHANGED `BdMap.ts` (dem slot), `BdMapLoader.ts` (loads bd_dem.bin), `BdTerrain.ts` (height + river level from DEM), `terrain/index.ts`, `Config.ts` (`Config.terrain.dem`)
- NEW `tools/preprocess/make_bd_dem.py`: `python3 tools/preprocess/make_bd_dem.py <dem.tif> game/public/data` (numpy, scipy, pillow, tifffile; pyproj lage na)
- NEW `game/scripts/dem-test.ts` (`npm run test:dem`), `package.json` e script
- Fallback: DEM file na paile / load fail hole ager approximate terrain (console warn). Off: `Config.terrain.dem.enabled = false`.

## Process (DEM -> game)
1. UTM 46N <-> lon/lat nijer hishab (Kruger series, round-trip error 1e-11 deg; game origin = 89.5425 E 22.8361 N, mile).
2. DSM clean-up (Copernicus e gach / bari ache): grey opening 3x3 + gaussian; flat jaygay beshi smooth (90 m er +-1 m noise er kono mane nai); border er 6-10 km dure smooth.
3. Alignment check: DEM er sea (0 m) vs shapefile coast: 3.5 % mismatch (estuary / char), 1 cell shift korleo bhalo hoy na = position thik.

## Sotti kotha / limit
- Browser e chalano hoy ni, `npm install` kora jay ni (network off). Type check (strict, three er stub diye) pass. DEM + BdTerrain node e fake `three` diye chalie dekhechi (Khulna 5.2, Dhaka 10.9, peak 1005 m, plain line e 5 m e max 0.32 m step, dry land e 0.7 % < 0.9 m, puddle 0). Tumi `npm run typecheck`, `npm run test:dem`, `npm run test:stream` ar browser e dekho.
- `test:stream` DEM load kore na, tai ager approximate terrain e cholbe (ager check gulo thik thakar kotha). **Kintu hill raster bodle gese**: "Bandarban > 100 m", "hill < 1 m at Khulna chunk" er moto kichu check fail korte pare. Fail hole text pathao, ami thik kori.
- Resolution 125 m (source 90 m). Choto pahar / bandh / road embankment (1-3 m) ei grid e nai. Boro pahar thik, chor / bil er 1 m difference approximate. Delta te DSM er vertical error +-2 m thakte pare.
- Copernicus DEM DSM: gach / bari er height filter kore beshirbhag komano, kintu pura jai ni (Dhaka er ghono area, Sundarbans er mangrove e kichu m beshi thakte pare). FABDEM pele aro bhalo.
- bd_dem.bin 8.4 MB boot e download hoy (ekbar, cache hoy).
- Border wall (v0.22) ekhon real ground follow kore, tai pahari border e wall ou real ground er upor 5 m.
- Tree / grass placement er `s.h < 0.9` (mud flat) rule ager moto; DEM te coast e 0.7 % land e ei rule lage.
