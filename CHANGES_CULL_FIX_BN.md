# Pahar-e terrain gayeb hoye jaoa (culling fix)

Karon: terrain chunk-er bounding box hardcode chhilo (-30 .. 60 m). Pahar 700 m uchu, tai camera shoja takale chunk "culled" hoye jeto, shudhu flat sobuj plane (FarGround) dekha jeto. Nich-e takale dekha jeto (tai screenshot 1 thik, screenshot 2 flat).
Fix: bounding box ekhon chunk-er asol height theke hishab hoy.
File: game/src/world/WorldManager.ts
