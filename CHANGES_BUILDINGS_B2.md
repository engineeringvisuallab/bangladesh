# B2 + B3 - building gulo real map e: city, town, gram (road er dhare) + civic building (v0.43)

## User er kotha
"road kore building korle valo hobe" -> W2 (road width) age shesh, tarpor building. Mall / library / evlab ekhon lagbe na ("baki 2 ta kaj kore daw" = B2 real map placement + B3 civic).

## Ki holo
- Player er kache (550 m radius) real road er dui pashe building boshe: **city** (city weight >= 0.55: ghon, 2nd row, apartment, shop, office, bank, school, mosque ...), **town** (0.25..0.55), **gram** (< 0.25: tin / semi-pucca / kacha / bamboo / brick ghor, fanka, majhe bazaar / mosque / school). Primary road e office tower / mall / bank / petrol pump beshi.
- **B3 civic:** prottek division / district / thana / union er centre er kache nearest road er pashe: division / district = DC office, court, city hall, hospital, college, bank, post office, fire, police ...; thana = upazila complex, police, post, fire, clinic ...; union = union parishad, mosque, primary school, bazaar. Civic circle er bhetor general row boshe na.
- **Road width er shathe mila:** setback = road er `halfWidth` (W1 highway + W2 type width) + 2.2 m ... , tai chowra road er pashe building dure.
- Building gulo **InstancedMesh** (model onujayi), tai 450 ta building = (model x part) draw call. Model prothom lagle build hoy (frame e 1 ta). Interior bad (dur theke shudhu shell). Pahar / dhal e foundation block.
- Float precision: matrix gulo player er kache `anchor` er shapekkhe (1.2 km dure gele anchor soray).
- Nodi / pukur / jol e boshe na (wet check), road er upor boshe na (footprint grid, 3.5 m), duto building overlap hole porer ta skip.
- Prototype yard (`Config.buildings.yard`) er jaygay (x -540..-80, z 60..520) notun building boshe na. `Config.buildings.auto = false` dile shob off.

## Files
- NEW `game/src/buildings/`: `BuildingPlan.ts` (pure logic), `BuildingPlacer.ts`, `BuildingInstancer.ts`, `CityZone.ts` (city_zone.png load), `ModelDims.ts` (generated, 55 model size).
- CHANGED `traffic/RoadGraph.ts` (`GRAPH_CELL`, `cellLines`, `clearance`, `nearestSpot`), `terrain/BdPlaces.ts` (`all()`), `core/Config.ts` (`buildings.auto / loadRadius / unloadRadius / max / addPerFrame`), `core/Engine.ts`, `buildings/index.ts`, `package.json`.
- NEW scripts: `gen-model-dims.ts` (`npm run gen:dims`, model bodlale abar chalao), `placement-test.ts` (`npm run test:place`), `instancer-test.ts` (`npm run test:inst`).

## Test (AI sandbox, browser na)
- `test:place` all ok: Khulna 9 458, Dhaka 9 602, gram 65 building plan; water e 0, road er upor 0 (shob footprint point e road theke >= 0.8 m), shob model chena. Real data (road tile, W1/W2 width, terrain / nodi, city weight).
- `test:inst` 8 / 8, `test:width` ALL OK, `test:building` 55 / 55, typecheck 0 error, `npm run build` OK. `test:stream` ager moto 5 FAIL (purono).

## Sotti kotha / limit
- **Browser e dekhano hoyni.** Tumi dekhbe: Khulna / Dhaka e city block, gram e ghor, district / thana centre e civic row, FPS (max 450 building), F12 Console.
- Eta **generated** (anuman), asol building survey na. Road er dhare shudhu; road chara jomi / poly e building nai.
- **Collision nai** (building er bhetor diye haata jay). Door / interior / wudu ekhon nai (instanced shell). Collision = porer step.
- Mall / library / evlab (EVCity er alada folder) ekhono ani ni.
- Dhaka er moto ghon city te loadRadius 550 m e FPS kom hote pare: `Config.buildings.max / loadRadius` komao.
- Civic row nearest road er pashe, road na thakle (350 m er moddhe) hoy na.
- Pahari / dhal jaygay `maxSpread` er beshi dhal hole building boshe na (faka thakte pare).

## Dekho (browser e)
1. Khulna centre, Dhaka, ekta gram: building road er dhare, mukh road er dike, road er upor nai.
2. 0-key diye district / thana / union centre e jao: civic building row.
3. FPS, F12 Console error.
Porer step: tumi "OK" bolle collision (building solid) ba tumi bolo kon ta.
