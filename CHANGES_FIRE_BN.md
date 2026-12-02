# CHANGES - FIRE (gari bust / burn hole fire + blast), v0.40

Ager obostha: `VehicleFire.ts` chilo kintu kono jaygay chalu hoy nai (`vehicles.setFx` kokhono call hoy nai), tai gari bust / burn hole kichu dekha jeto na.

Notun / change:
- NEW `game/src/combat/Explosions.ts` (evcity theke; people `null` hole cholbe, tree blast optional)
- NEW `game/src/combat/CombatEffects.ts` (evcity theke, spark / puff)
- `game/src/core/Engine.ts`: Explosions + CombatEffects toiri, `vehicles.setFx`, origin:shift, update, mute, dispose
- `game/src/vehicles/VehicleFire.ts`: `FireVictims.onFoot.world` e `y` add (type only)

Limit: people nai tai manush jokhom hoy na (people step e `people: null` er jaygay PeopleManager debe). Gach blast e porbe na (TreeDestruction port hoy nai).
Check: typecheck / test:stream / build / headless = NOT RUN (offline, node_modules nai).
