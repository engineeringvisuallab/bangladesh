# Step T3b — Gach (trees)

Ki holo: EVCity-r gach model (27 dhoroner: sal, segun, koroi, bot, shimul, narikel, khejur, tal, kola, bash, krishnachura ...) Bangladesh map-e boshano hoyechhe.
- Pahari jaygay (map-er hill > 25 m) = jongol (sal, segun, koroi, shimul, bash ...)
- Samotol = gram-er bagan (narikel, khejur, kola, bash, koroi ...) + kichu ekla gach
- Nodi, rasta, samudro, beach, onno desh, pani-r niche = gach nei
- LOD 0 = detailed model, LOD 1 = simple model; Quality preset-er treeMul density thik kore

## Files (changed / new)
- game/src/vegetation/TreeAssets.ts, PalmAssets.ts, TreeChunkBuilder.ts, TreePlacement.ts (new), index.ts
- game/src/world/WorldManager.ts (chunk-e gach + memory free)
- game/src/core/Config.ts (vegetation.trees, leafDark, shadeFloor, treeShadows, windStrength)
- PROJECT_STEPS.md (status + done log: 2e-GOTO, T3b)

## Note
- Gach-er mix APPROXIMATION (forest-type data nei).
- Ekhono nei (T3b2): gach-er collider (gari/manush ekhon gach-er bhetor diye jabe), gach kata, gach-e chorha, LakeTree, tree shadow switch.
- Headless test: Khulna 133 gach/chunk, Dhaka 129, Chittagong hill 730, samudro 0; ~25 ms/chunk.
- npm install chhara typecheck/build chalano jayni: `cd game && npm run typecheck && npm run build` chalaye error thakle pathan.
