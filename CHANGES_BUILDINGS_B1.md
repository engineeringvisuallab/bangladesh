# B1 - EVCity building models in the Bangladesh game (prototype yard)

## What
- ALL 55 finished EVCity building models (`game/src/buildings/models/`, copied unchanged from EVCity `src/buildings/models`, with their textures) are in the game. None left out: mud hut, bamboo hut, tin / semi-pucca / brick houses, row house, villa, apartments, residential tower, hostel, labour quarters, bazaar, baganbari, shops, pharmacy, restaurant, petrol pump, bank, supermarket, mall, cinema, offices, hotels, schools, college, university, engineering lab, hospital, clinic, diagnostic, mosque, temple, church, eidgah, overwater villas, cliff mansion, marina, beach resort, tropical villa, lighthouse, village / hill farm, union parishad, upazila complex, police station, fire station, post office, court, DC office, city hall.
- `game/src/buildings/BuildingYard.ts`: stands every model in a grid (8 per row, grouped by kind) on its own flat pad, built one per frame. Position `Config.buildings` (x -500, z 100 = dry flat land just south-west of the start; checked with the real terrain). `Config.buildings.yard = false` switches it off.
- Engine.ts: creates and updates the yard, disposes it.
- `npm run test:building`: builds all 55 models headlessly (55 / 55 OK).

## Not yet
Not on the real map yet (cities / villages), no collision, no interiors switching, no Bangla names on signs, mall / library / evlab complexes (separate EVCity folders) not ported yet.
