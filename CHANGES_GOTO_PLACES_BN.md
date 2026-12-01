# Key 0 — Division / District / Thana / Union dropdown (Step 2e-GOTO)

Ki holo: game-e `0` chaple (ba touch menu-r "Go to a place (0)") ekta box khole. Division > District > Thana > Union dropdown, ekta ekta kore choose korle porerta bhore. "Go" chaple shesh choose kora jaygar CENTER-e player chole jay. X/Z likhle seta menu-r cheye agey kaj kore (age-r moto).

## Changed / new files
- tools/preprocess/make_bd_places.py (new) — game-er bd_*.json polygon theke centre + parent ber kore
- game/public/data/bd_places.json (new, 186 KB) — 8 division, 64 district, 545 thana, 5160 union
- game/src/terrain/BdPlaces.ts (new), BdMapLoader.ts (loadBdPlaces), index.ts (export)
- game/src/ui/GotoPanel.ts (new)
- game/src/core/Engine.ts — panel, gotoPosition(), 0-key touch hook, dispose
- game/src/input/TouchControls.ts — "Go to a place (0)" button

## Note
- Centre sob somoy nijer polygon-er bhetor (test: division/district/thana 100%, union 5158/5160).
- 3 ta chhoto region (Comilla Sadar Dakshin, Laksam thana; Baghmara union) simplified polygon-e nei, tai list-e nei.
- Regenerate: python3 tools/preprocess/make_bd_places.py game/public/data game/public/data/bd_places.json
- Npm install chhara full tsc check kora jayni (syntax + data test pass).
