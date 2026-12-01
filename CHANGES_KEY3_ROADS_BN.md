# Key 3 — road centre line + naam

Karon: `game/` e 3 key-er kono handler chhilo na (shudhu touch button-er naam chhilo), line shobshomoy ankha thakto, naam kono kichu dekhato na.

Ekhon:
- 3 chaple road centre line show/hide (shuru-te hide). Primary = lal, Secondary = holud, onno = shada.
- Prottek ~1.5 km-e ekta label (4 km-er moddhe thakle dekha jay), road-er CLASS lekha (Primary Route / Secondary Route / Other road).
- Dur-er chunk-e ribbon matir niche na dube, tai LOD onujayi lift.

JORURI: shapefile-e road-er NAAM ba NUMBER nei, shudhu class. Naam/number dekhate hole onno road file lagbe (jemon OSM-er name/ref). Ami invent korbo na. Apni file dile ota diye label korbo.

Files: game/src/roads/RoadLabels.ts (new), RoadLines.ts, index.ts, world/WorldManager.ts, core/Engine.ts, core/Config.ts, PROJECT_STEPS.md
