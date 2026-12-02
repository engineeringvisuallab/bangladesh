# SH-1 - Shimabari satellite mosaic + union boundary (v0.27)

## Ki holo
- `Shimabari_UP.pdf` (116 page atlas, Esri World Imagery) theke **clean satellite** ber kora holo. Lal / cyan line, grid, label PDF e vector, tai chhobi te nai (chhobi clean).
- 116 page ek **mosaic** e jora holo: 15759 x 12430 px, **0.5 m / pixel**, UTM 45N (EPSG:32645), north up. Page overlap ~33 m, linear feather diye mishano.
- Mosaic theke game er **500 m chunk tile** banano holo: `game/public/data/shimabari/sat/s_<cx>_<cz>.jpg` (1000 x 1000 px, JPEG q80). **155 tile** (94 ta puro covered, 61 ta atlas er dhar e ongsho covered), cx -8..7, cz -390..-377, total **15 MB**.
- Union boundary (atlas er cyan line) theke **ek ta closed polygon**: `sat_lines.json` -> `union_polygon` (1098 point, game metres), area **20.78 km2** (game er ager coarse `bd_unions.json` polygon 20.76 km2, mile jay).

## Coordinate (verify kora)
- PDF er vitore georeference ache (GPTS + WKT): **UTM Zone 45N**, game er BD_Map **UTM 46N**. Tai tile gulo **convert + ghurano**: game grid UTM45 grid er theke ~**2.5 degree** ghora, tile banate pyproj diye game (x east, z south, Khulna origin) e resample kora holo. Affine fit max error **0.34 m**.
- Check: PDF er extent game metre e x -4116..4031, z -194880..-188325; `bd_unions.json` er Shimabari polygon x -3883..3863, z -194704..-188530. Mile geche.
- Tile (cx, cz) = game x [cx*500, cx*500+500), z [cz*500, cz*500+500); pixel (0,0) = north-west kone. Atlas er baire er ongsho mean colour diye bhora (`sat_index.json` e prottek tile er coverage ache).

## Resolution (sotti kotha)
- PDF er chhobi 6800 px / 685 m = 0.1 m / px, kintu **asol detail ~0.5 m** (upsampled). Tai 0.5 m / px rakha holo; aro boro korle shudhu file boro hobe, detail barbe na.
- Mane: upor theke / dur theke bhalo. Gari ba player er chokh e (kache) **jhapsa / soft** lagbe. Kache er jonno game er ground detail texture (mati, ghash) mishabo (SH-5 / ground step).
- Chhaya (gach, ghor er) chhobi te baked ache. Tai ghor / gach 3D boshale chhobi te duita dekha jabe; seta SH-5 e handle hobe.
- Satellite georeference er absolute bhul (Esri typical kome-beshi kichu metre) ekhono road (OSM) er shathe milano hoyni. SH-3 e road boshaar shomoy check kore dekhabo.

## File
- NEW `tools/preprocess/make_shimabari_sat.py` (stage: mosaic / tiles / lines / preview; command file er matha e)
- NEW `game/public/data/shimabari/sat/*.jpg` (155), `sat_index.json`, `sat_lines.json`
- NEW `docs/shimabari_sat_preview.jpg` (2 m / px, tile grid + union polygon)
- `PROJECT_STEPS.md` (SH-1 DONE, done log), `docs/SHIMABARI_REF_BN.md` (status)
- Game code CHANGE hoyni. Tile gulo ekhono game e load hoy na (SH-2 / ground step e).

## Sotti kotha (test)
- Browser e / `npm run build` e chalano hoyni (game code touch hoyni). Python script sandbox e chalano, tile / polygon / preview dekhe check kora.
- Atlas er lal line = shudhu page index grid (export kora hoyni). Cyan = union boundary.
- Raw mosaic (587 MB) zip e nai (script diye abar banano jay: `mosaic` stage).
