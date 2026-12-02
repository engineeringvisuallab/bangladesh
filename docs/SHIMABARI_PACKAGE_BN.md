# SHIMABARI UNION PACKAGE - format (SH-2b, v0.30)

Ek ta jaygay union er shob data: **roads, water, buildings, trees, fields**. Prottek 500 m chunk er ek ta file, shob category ek shathe. Notun data pele script abar chalao (`tools/preprocess/make_shimabari_pkg.py`), shob category ek shathe update hoy.

## File
| File | Kaj |
|---|---|
| `game/public/data/shimabari/pkg_index.json` | manifest: kon chunk e file ache + prottek category te koyta feature (`[cx, cz, r, w, b, t, f]`) |
| `game/public/data/shimabari/pkg/p_<cx>_<cz>.json` | ek chunk er shob category |
| `game/src/world/UnionPackage.ts` | schema (types + validator), loader, builder registry |
| `tools/preprocess/make_shimabari_pkg.py` | `init` (empty chunk file + manifest), `validate`, `selftest`; `Package.put(cat, feature)` |
| `game/scripts/pkg-test.ts` (`npm run test:pkg`) | headless test |

Ekhon 118 ta chunk file. **Category r (roads) bhora** (SH-3b, `tools/preprocess/make_shimabari_roads.py`: 237 piece, 61.9 km, prottek piece ek chunk e, pore er chunk er prothom point soho); baki category empty (`{"v":1,"cx":..,"cz":..}`). Manifest e jeta nai, game seta fetch-i kore na.

## Chunk file
```json
{"v":1,"cx":0,"cz":-386,
 "r":[{"k":0,"p":[10,0,300,10],"w":14,"h":1.8,"e":1}],
 "w":[],"b":[],"t":[],"f":[]}
```
- `v` = 1 (version). `cx, cz` file er naam er shathe milte hobe, na hole reject.
- Category key (shob optional, nai mane khali): **r** roads, **w** water, **b** buildings, **t** trees, **f** fields.
- **Coordinate** = metre, chunk er **nijer frame**: (0,0) = chunk er **north-west** kon, **x purbo, z dokkhin**. Satellite tile (`s_<cx>_<cz>.jpg`) ar WorldManager er chunk group er same frame. Game metre (Khulna origin) = `cx*500 + x`, `cz*500 + z`.
- Feature ta **tar prothom point er chunk e** thake. Coordinate **clip kora hoy na**: 0..500 er baire jete pare (road / pukur chunk shimana paar korle ek ta e feature, duto na). Absolute limit +-5000 m.
- `p` shob jaygay **flat list** `[x0, z0, x1, z1, ...]`, 0.1 m precision.
- Prottek feature e `k` (type, integer), optional `e` (1 = **estimate**, auto / anuman; nai = measured ba user confirm), optional `i` (id, user correction er jonno).

## Category gulo
| Cat | `k` | Field | Min point |
|---|---|---|---|
| **r** road | 0 highway, 1 union / upazila, 2 village, 3 footpath / ail | `p` centre line, `w` width m, `h` crown height jomi er upor m (rule: SHIMABARI_REF_BN.md 2a), `br` 1 = bridge (embankment hoy na), `n` naam, `hs` (optional) prottek point e 0..1: union er baire embankment er height kombe (SH-3b) | 2 |
| **w** water | 0 nodi, 1 khal, 2 pukur | `p` ring (area) **ba** `line:1` + `w` width (centre line), `d` gobhirota m, `bh` par er uchuta m | 3 (line: 2) |
| **b** building | 0 kacha (tin / mati), 1 pakka brick, 2 bohutola, 3 dokan, 4 mosjid / school, 5 shed | `p` footprint ring, `f` tola, `a` yaw degree, `pl` 0 = nearest road level, 1 = ground, 2 = highway er cheye nichu, `ph` plinth height m (override) | 3 |
| **t** trees | 0 aam, 1 kola, 2 narkel, 3 supari, 4 rain tree / mahogany, 5 taal / palm, 6 bash, 7 onno | `p` = gach er point gulo, `h` height m | 1 |
| **f** field | 0 dhan, 1 sobji, 2 bagan, 3 khola mati, 4 balu / pola, 5 uthon, 6 ghas | `p` ring | 3 |

Songkha (`w`, `h`, `d`, `bh`, `f` ...) **anuman**, Config e tune korar moto (`SHIMABARI_REF_BN.md` section 2). Real data pele `e` tule dao.

## Game e (streamer)
- `WorldManager.build()` chunk bonaye `UnionPackage.attach(cx, cz, lod, chunkGroup, alive)` chalay (manifest e thakle). File fetch (cache, 48 chunk) -> validate -> builder.
- **Builder**: prottek category r ekta, `unionPackage.register({ cat, maxLod, build(features, ctx) })`. `ctx = {cx, cz, ox, oz, lod}`. `build` ja Object3D dey seta **chunk group er local frame e** boshe (position = chunk NW kon), chunk er shathe dispose hoy (geometry free; material shared, dispose hoy na). Default `maxLod` = 1 (LOD 0-1 e; dur chunk e bhari jinish bonabe na).
- **SH-3 roads, SH-4 water, SH-5 buildings / trees / fields** ei registry te builder dibe. Ekhon **kono builder nai**, tai package load + validate + stream hoy kintu kichu ankhe na.
- Kharap file (version / chunk number / `k` / coordinate bhul) = **warn + skip**, game cholte thake. Missing file = bhul na.
- Terrain edit (embankment, pukur khoda) pashe er chunk e o lagte pare: eta SH-3 e `heightAt` er upor hobe, package er format e na.

## Notun data dhukano (SH-3 theke)
```python
pk = Package(); pk.read_existing()          # ager data rakhe
pk.put('r', {'k': 1, 'p': [[x0, z0], [x1, z1]], 'w': 6, 'h': 1.0, 'e': 1})   # GAME metre, script nije chunk + local kore
pk.write(union_chunks())                     # validate kore likhe, manifest banay
```
Duplicate bachate: source script prottek bar nijer category ta **puro** notun kore dibe (`pk.chunks[...][cat] = []` kore tarpor `put`), onno category ta chhuye na.
