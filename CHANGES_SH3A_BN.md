# SH-3a - road vs satellite offset check (v0.31)  - game code CHANGE hoyni

## Ki korlam
OSM road tile (`game/public/data/roads/r_<tx>_<tz>.json`, Shimabari te 4 ta 5 km tile) ke satellite tile er upor draw korlam (`tools/preprocess/road_sat_overlay.py`) ar chhobi dekhe milalam. Chhobi: `docs/sh3/road_vs_sat_all.jpg` (puro union, 6 m/px), `road_vs_sat_a.jpg` (600 m, 1 m/px), `road_vs_sat_c.jpg` (300 m, 0.5 m/px).

## Result 1 - road offset: **kono bhalo shift lagbe na** (chokh e dekha)
- Puro union e N5 highway (lal) satellite er highway corridor er upor ba kache, nodi / gram er road o thik jaygay. Kono ek dike systematic shift (10 m er beshi) dekhini.
- 1 m/px crop e highway er duto kinar er service road (cyan) corridor er dhar er shathe ~3-5 m er moddhe mile.
- **Songkha na, chokh er check.** Sothik (1-2 m) offset ber korte parini, karon niche Result 2.

## Result 2 - **SH-1 mosaic e bug: strip er sawtooth / shear** (ami ager step e \"clean\" bolechilam, seta bhul chhilo)
- 1 m/px ba 0.5 m/px e dekhle chhobi **~8 m er (strip er height) horizontal strip e kata**, prottek strip aktu side e soreche. Highway er kinar, ghor, dhan jomi er shimana sawtooth / wedge (tribhuj) hoye ache. Ghor tukro tukro dekhay (`road_vs_sat_c.jpg`).
- Karon (anuman, PDF dekhini ekhon): `make_shimabari_sat.py` `page_image()` strip gulo **shudhu bbox y** diye boshay, **bbox x ar strip er transform ignore** kore (`out[y0:y1, :w] = a`, x sob shomoy 0). PDF e strip gulo jodi prottek ta alada x e ba tilted hoy, tahole ei sawtooth hoy.
- Dekhte hobe: **`Shimabari_UP.pdf` (266 MB) lagbe.** Ami check korbo `get_image_info` er `bbox` x ar `transform` prottek strip e koto, tarpor mosaic abar banabo (3 min), 155 tile abar. Tile er naam / format same thakbe, game code change lagbe na.
- Ei bug thakle SH-5 (ghor footprint auto-detect) o kharap hobe, tai SH-3 er age fix kora bhalo.

## Ki ashlo / ki bodlalo
- NEW `CHANGES_SH3A_BN.md`, `docs/sh3/road_vs_sat_{all,a,c}.jpg`, `tools/preprocess/road_sat_overlay.py`
- `PROJECT_STEPS.md`, `HANDOFF_SHIMABARI_BN.md`: SH-1 status \"bug paoa geche\", SH-3a result, notun step **SH-1b (mosaic fix)**.
- Game code, data kichu bodlayni. Browser e chalano hoyni (ei step e dorkar chhilo na).
