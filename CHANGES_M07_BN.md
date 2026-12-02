# M07 - divided highway median (v0.39), master prompt handoff 07 er shudhu highway ongsho

## User er kotha
"ok next" (W1b er por). Ami 07 dhorechi (highway er majhe median), W2 (baki class) er age.

## Ki holo
- `make_road_widths.py`: prottek divided line e **gap** (duto carriageway centre er doori, chain median) ar **partner side** (onno carriageway ei line er kon pashe) record e. Record ekhon `[lineIdx, lanes, carriageway, shoulder, flags, gap]`, flag 16 / 32 = partner `+` / `-` normal pashe. Selftest 13 / 13. `width_hw.json` 260 KB.
- `RoadWidth.ts`: `gap`, `partner` decode, `WF.partnerLeft / partnerRight`.
- `RoadLines.ts` `roadRibbon`: divided highway e (LOD 0, bridge bad): majhe free median >= 1.6 m hole prottek carriageway er inner dhare **kerb** (25 cm chora, 12 cm uchu) + majhe **concrete barrier** (50 cm chora, 85 cm uchu; prottek line nijer adha banay, duto mile pura). Free median 0.6..1.6 m hole shudhu barrier. Ribbon er normal ekhon per-vertex (barrier / kerb er pashe alo thik). `Config.roadLines.surface.median`.
- `scripts/width-test.ts` 40 check (median, normal, opposite-direction pair).

## Real data te
Divided 4 973 line: 1 482 e kerb + barrier, 3 489 e shudhu barrier (median choto), 2 e kichu na. (Chain smoothing e fill kora ~139 line e side nai, median hobe na.)

## Test / sotti kotha
`python3 tools/preprocess/make_road_widths.py selftest` 13 / 13; `npx tsx scripts/width-test.ts` ALL OK; `bed-test` OK; changed file stub-`three` diye type check 0 error. `npm run typecheck / build / test:stream` chalano **hoyni** (sandbox e network nai), browser e dekha hoyni.

## Limit
- **Visual only**: barrier / kerb er collider nai, gari ar player eta diye jete pare. Collider = porer sub-step.
- Median e ghas / gach / alo nai (ground jemon ache temon). Service road nai.
- Barrier shesh hoy jekhane line shesh / bridge / junction; end cap nai.
- Majhe free median 0.7 m (bohu jaygay) tai barrier ta shob jaygay prai paved edge er sathe lege thakbe.
- Median open / U-turn gap nai (junction = handoff 09).

## Dekho (browser e)
Mawa Expressway + Dhaka-Tangail: majhe concrete barrier, jekhane median chora sekhane dui pashe kerb. Barrier ta road er upor uthe jay na, shoulder e dhuke na. F12 Console.
