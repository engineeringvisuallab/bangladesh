# Gach SOLID (trunk collider)

Shomoshya: gach-er bhetor diye player/gari dhuke jachchilo (collider chhilo na).
Fix: EVCity-r TreePhysics Bangladesh-e port kora. Player-er 50 m er moddhe gach-er trunk-e Rapier cylinder collider toiri hoy, 70 m dure gele muche jay (lag hobe na).
- Trunk size = TREE_TRUNK x gach-er scale (bash jhar = ekta gol solid, bot/shimul moto trunk).
- Shudhu lata-pata, fern, ful-pata, mora dal (poth-e shuye thaka) walk-through.

Files:
- game/src/vegetation/TreePhysics.ts (notun)
- game/src/vegetation/index.ts, game/src/core/EventBus.ts, game/src/core/Config.ts, game/src/world/WorldManager.ts

Tune: Config.vegetation.trees.collideRadius / collideKeep / collideCell.

RULE (EVCity-r shob kichu solid): ekhon theke EVCity-r jei module Bangladesh-e port hobe (building, bridge, pole, sign, rock, wall, ...), tar collider-shoho port korte hobe. Collider chhara kono object ke "done" bola jabe na.
