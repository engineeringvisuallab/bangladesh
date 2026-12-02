# MASTER PROMPT: BANGLADESH REALISTIC ROAD & RAILWAY NETWORK (user er prompt, 2026-12-02)
Ei file = user er dewa master prompt er shar (rules, table, handoff list). Chobi reference: `docs/ref_road_rail/` (README niche). Kaj shuru korar age ei file + `HANDOFF_SHIMABARI_BN.md` section "ROAD + RAIL MASTER PROMPT" pore nao.
Role: Senior Transportation Engineer + GIS + Railway + Procedural 3D + Three.js. **Alada demo na, existing game e integrate.** GIS field name / CRS anuman korbe na, asol attribute dekhe nao.

## Goal
Real GIS alignment e Bangladesh-wide road + railway: National / Regional highway, Zila, Upazila, Union, Village, Urban road, Expressway; railway, station, railway bridge, road bridge, flyover, underpass, level crossing, junction. **Random road na.**

## 3. Width database (RHD / LGED)
RHD: Type 1 = 3+3 divided 2 x 11.0 m; Type 2 = 2+2 divided 2 x 7.3; Type 3 = 2 lane 7.3; Type 4 = 2 lane 6.2; Type 5 = 2 lane 5.5; Type 6 = 1 lane 3.7. Paved shoulder normally 1.5 m each side.
LGED (2021 Road Design Standard, **verify kore nao**): Zila type 3 = 5.5 m carriageway / 9.8 crest; Zila 4 = 5.5 / 9.8; Zila 5 = 3.7 / 7.3; Upazila 4 = 5.5 / 9.8; Upazila 5 = 3.7 / 7.3; Upazila 6 = 3.7 / 7.3; Union 7 = 3.7 / 5.5; Union 8 = 3.0 / 5.5.
Urban (configurable, **official standard bole label korbe na**): 1, 2, 4, 6, 8 lane divided, service road, residential, industrial, market road.

## 4. Width assignment engine (priority)
1 GIS attribute er measured width > 2 verified road inventory > 3 RHD/LGED design type > 4 verified lane count > 5 class default > 6 uncertain fallback.
**Kokhono** dhore nibe na NH = 6 lane, ba Zila = 2 lane. Prottek segment e: lane count, forward / reverse lane, lane width, carriageway, left / right shoulder, median, footpath, drain, total formation width. Shob ek centralized configurable database e.

## 5-7. Geometry / material / intersection
Real alignment + curve + connectivity thake; smooth interpolation; overlap / gap nai; divided carriageway alada; lane marking, edge line, shoulder, median barrier, drain, embankment (terrain onujayi). **Poro desh ek mesh na: chunk + LOD.** Material: rural / urban / highway / expressway alada (asphalt dark grey + weathering, concrete, white divider, yellow centreline, edge, stop line, zebra, arrow; grass verge, drain, gach, sign, street light, guardrail). Junction: T, Y, 4-way, roundabout, interchange, flyover, underpass, railway crossing; floating / broken junction nai.

## 8. Railway
Broad 1676, Meter 1000, Dual 1000/1676 (3 rail), single / double track, siding, yard, platform, bridge, crossing. **Gauge location theke anuman korbe na**, shudhu inventory attribute / verified data. Rail, sleeper, ballast, track bed, embankment, cutting, drain, signal, crossing barrier, platform. Double track spacing = configurable. Station: GIS ache shudhu tokhon (building, platform, roof, waiting area, signboard, yard); **station position invent korbe na.**

## 9-10. Bridge + terrain
Road bridge: deck, parapet, guardrail, expansion joint, pier, abutment. Rail bridge: deck, rail, sleeper, girder, pier, abutment. Real crossing location; elevation dekhe upor / niche thik kora; **proti GIS intersection e auto bridge na.** DEM, embankment, cut, bridge approach, culvert, river crossing; terrain fokhone unnecessarily flatten korbe na.

## 11-12. GIS + performance
CRS / unit / geometry / name / class / id / gauge / lane / width attribute dekhe nao; geographic coordinate meter na. Chunk, frustum cull, LOD, InstancedMesh, shared material / geometry, lazy load, save / load.

## 13. Data structure (example, asol NH_001 width na)
`{road_id, road_class, design_type, lanes_forward, lanes_backward, lane_width, carriageway_width, left_shoulder, right_shoulder, median_width, surface, width_source, confidence}`. **Prottek segment source data + width provenance rakhbe.**

## 14-16. Editor + validation
Road editor: select, class, lane, carriageway / shoulder / median edit, material, marking, furniture toggle, road id, GIS source; save kore, **original GIS overwrite korbe na.** Railway editor: gauge (shudhu explicitly bollei), track count, sleeper spacing, ballast width, signal / station toggle, save. Validation report: missing / disconnected / duplicate road, wrong width, rail error, floating mesh, terrain penetration, junction gap, road-rail collision, wrong bridge; total segment / length / class / lane, railway length by gauge, station, bridge, unresolved count.

## 17. Handoff list (ek ta kore, **user er OK chara porer ta na**)
01 game architecture inspect; 02 GIS file + attribute; 03 CRS + coordinate; 04 road classification database; 05 width assignment engine; 06 2-lane geometry; 07 4 / 6 lane; 08 rural + village; 09 intersection; 10 road bridge + culvert; 11 railway geometry; 12 station + crossing; 13 terrain + DEM; 14 chunk + LOD; 15 infrastructure editor; 16 validation + performance; 17 save system.
Prottek handoff: age existing code dekho, ki bodlabe bolo, exact file, shudhu ei handoff, test, error + fix, existing feature thik rakho, **OK er jonno wait**.

## 18. Strict rules
Existing feature delete na; poro architecture replace na; random road / railway na; fake official width na; shob road same lane na; alignment bhenge sojasuji na; unrealistic junction na; performance biliye detail na; save file compatible.
