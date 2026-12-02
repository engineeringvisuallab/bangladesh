# Trains + lean people (prototype)

## Added
- `game/src/trains/` : TrainPath.ts (joins rail lines into long tracks), TrainManager.ts (one 7-car train: loco at both ends, follows curves bogie by bogie, brakes at track end, waits, turns round), TrainHorn.ts (synthesised Bangladesh horn "teeeee - te - teeeee", louder when near, muted with M).
- `game/src/people/PeopleManager.ts` : lean people walking along the real roads (same road graph as the cars), cars brake for them, a fast car knocks them down, fire / blasts hurt them.
- `Config.people` (enabled, max 14, spawn / remove distances) and `Config.trains` (enabled, cars 7, speed 22 m/s, range 2500 m, hornMin / hornMax 25..60 s).
- Engine.ts : creates both after the road graph / rail data exist, updates them each frame, mute + dispose.
- `npm run test:train` : checks path building on the real rail data.

## Not yet
Train: no collision with cars / people, no stations / stopping, no signals or crossing gates, flat on the ribbon (bridges / embankments come with R3). People: no guns, police, fleeing or stations.
