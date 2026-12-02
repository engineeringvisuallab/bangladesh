// Headless test of the building placement plan on the REAL data: real road tiles + real road widths (W1 / W2), real terrain (rivers), real city weight and place list.
import './dom-stub';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { BdMap, type BdMeta } from '../src/terrain/BdMap';
import { BdDem, decodeDem } from '../src/terrain/BdDem';
import { BdTerrain } from '../src/terrain/BdTerrain';
import { RoadGraph } from '../src/traffic/RoadGraph';
import { CityZone } from '../src/buildings/CityZone';
import { planLine, planCivic, CIVIC, type Item, type PlanCtx } from '../src/buildings/BuildingPlan';
import { MODEL_DIMS } from '../src/buildings/ModelDims';
import { BUILDING_MODEL_BY_ID } from '../src/buildings/models/registry';
import { minorWidth, widthMap, type WidthSource } from '../src/roads/RoadWidth';
import { Config } from '../src/core/Config';

const dir = new URL('../public/data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('bd_meta.json', dir), 'utf8')) as BdMeta;
const map = new BdMap(meta, PNG.sync.read(readFileSync(new URL('bd_a.png', dir))).data, PNG.sync.read(readFileSync(new URL('bd_b.png', dir))).data);
const info = meta.dem!;
map.dem = new BdDem(info, decodeDem(new Uint8Array(inflateSync(readFileSync(new URL(info.file, dir)))), info.cols, info.rows), meta.x0, meta.z0);
const T = new BdTerrain(map); const s = T.makeSample();
const zj = JSON.parse(readFileSync(new URL('roads/city_zone.json', dir), 'utf8'));
const zp = PNG.sync.read(readFileSync(new URL('roads/city_zone.png', dir)));
const zone = new CityZone(zp.data, zp.width, zp.height, zj.x0, zj.z0, 4, zj.cell);
const idx = JSON.parse(readFileSync(new URL('roads/index.json', dir), 'utf8')) as { tile: number; highway: string[] };
const W = JSON.parse(readFileSync(new URL('roads/width_hw.json', dir), 'utf8')) as WidthSource;

/** Road graph of the tiles around (cx, cz), with the SAME half widths the game gives the lines (highway record, else type table, else class). */
function graphAround(cx: number, cz: number, rad: number): RoadGraph {
  const g = new RoadGraph(); let id = 1;
  const T5 = idx.tile;
  for (let ix = Math.floor((cx - rad) / T5); ix <= Math.floor((cx + rad) / T5); ix++) for (let iz = Math.floor((cz - rad) / T5); iz <= Math.floor((cz + rad) / T5); iz++) {
    const key = `${ix}_${iz}`;
    let d: { lines: { c: number; h: number; b?: number; l?: number; m: number; p: number[] }[] };
    try { d = JSON.parse(readFileSync(new URL(`roads/r_${key}.json`, dir), 'utf8')); } catch { continue; }
    const wm = widthMap(W.tiles[key], W.u);
    d.lines.forEach((L, k) => {
      const xs: number[] = [], zs: number[] = []; let x = 0, z = 0, len = 0;
      for (let i = 0; i + 1 < L.p.length; i += 2) { x = i === 0 ? L.p[0] : x + L.p[i]; z = i === 0 ? L.p[1] : z + L.p[i + 1]; if (xs.length) len += Math.hypot(x - xs[xs.length - 1], z - zs[zs.length - 1]); xs.push(x); zs.push(z); }
      const hn = idx.highway[L.h];
      const w = wm.get(k) ?? minorWidth(W.minor, hn, L.l, W.maxLanesMinor);
      g.add({ id: id++, c: L.c, hn, halfWidth: w ? w.hw : Config.roadLines.surface.halfWidth[L.c] ?? 3.5, median: L.m, bridge: !!L.b, xs, zs, length: len });
    });
  }
  return g;
}

const ground = (x: number, z: number, out: { h: number; wet: boolean }): void => { T.sample(x, z, s); out.h = s.h; out.wet = !Number.isNaN(s.water) && s.h < s.water + 0.2; };
let fail = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { fail++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

check(Object.keys(MODEL_DIMS).every((k) => !!BUILDING_MODEL_BY_ID[k]) && Object.keys(BUILDING_MODEL_BY_ID).every((k) => !!MODEL_DIMS[k]), 'ModelDims ids = building registry ids (run npm run gen:dims after a model change)');

for (const [name, cx, cz] of [['Khulna', 0, 0], ['Dhaka', 91034, -106065], ['village near Khulna', -9000, -9000]] as [string, number, number][]) {
  const graph = graphAround(cx, cz, 1500);
  const ctx: PlanCtx = { graph, ground, zone: (x, z) => zone.weight(x, z), civicAt: () => false };
  const t0 = Date.now(); const items: Item[] = []; const byId: Record<string, number> = {};
  for (const L of graph.lines.values()) {
    if (Math.hypot(L.xs[0] - cx, L.zs[0] - cz) > 1500) continue;
    for (const a of planLine(L, ctx).values()) items.push(...a);
  }
  for (const it of items) byId[it.id] = (byId[it.id] ?? 0) + 1;
  const top = Object.entries(byId).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', ');
  const wAvg = items.length ? items.reduce((a, i) => a + zone.weight(i.x, i.z), 0) / items.length : 0;
  console.log(`${name}: lines ${graph.count}, buildings ${items.length}, city weight avg ${wAvg.toFixed(2)}, ${Date.now() - t0} ms\n   top: ${top}`);
  check(items.length > 20, `${name}: buildings planned`);
  let wet = 0, onRoad = 0, unknown = 0, minClear = 99;
  for (const it of items) {
    const cs = Math.cos(it.yaw), sn = Math.sin(it.yaw);
    const o = { h: 0, wet: false };
    for (const [lx, lz] of [[0, 0], [-it.w / 2, -it.d / 2], [it.w / 2, -it.d / 2], [-it.w / 2, it.d / 2], [it.w / 2, it.d / 2], [0, it.d / 2], [0, -it.d / 2]] as [number, number][]) {
      const px = it.x + lx * cs + lz * sn, pz = it.z - lx * sn + lz * cs;
      ground(px, pz, o); if (o.wet) wet++;
      const c = graph.clearance(px, pz, 10);
      if (c < minClear) minClear = c;
      if (c < 0) onRoad++;
    }
    if (!MODEL_DIMS[it.id]) unknown++;
  }
  check(wet === 0 && onRoad === 0 && unknown === 0, `${name}: footprint points in water (${wet}), on a road surface (${onRoad}), unknown models (${unknown}); closest edge-to-road ${minClear.toFixed(2)} m`);
  if (name === 'Khulna') {
    const civ = planCivic('district', 0, 0, 5, ctx);
    check(civ.length >= 4, `Khulna civic row: ${civ.map((i) => i.id).join(', ')}`);
    check(civ.every((i) => CIVIC.district.includes(i.id)), 'civic ids come from the district list');
  }
}
console.log(fail ? `${fail} FAILED` : 'all ok');
process.exit(fail ? 1 : 0);
