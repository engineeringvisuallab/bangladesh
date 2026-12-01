# Bangladesh

Open-world driving and exploration game (Three.js + Rapier). Welcome to Bangladesh.

Run it:
```
cd game
npm install
npm run dev        # open the printed address (usually http://localhost:5173)
```
Other commands: `npm run build`, `npm run typecheck`, `npm run test:stream` (headless chunk-streaming and physics test).

Controls: W A S D walk / drive, Shift run, Space jump / handbrake, F get in or out of a vehicle, mouse look, wheel zoom, P first person / driver view, V free camera, N call a vehicle, E / Q gears, G auto / manual, \ day-night mode, M sound, Tab settings, F3 debug overlay.

Next steps and project map: see `PROJECT_STEPS.md` (the block "USER PLAN HANDOFF" at the top has the current steps, rules and status).

Deploy: GitHub Actions (`.github/workflows/deploy.yml`), Settings -> Pages -> Source = GitHub Actions.

Folders: `game/` runnable Bangladesh game, `evcity-full/` complete original EVCity (nothing removed), `reference/` quick guide to water / roads / bridges / vegetation code, `data/` put shapefile + elevation here, `MODULE_INVENTORY.md` porting order.
