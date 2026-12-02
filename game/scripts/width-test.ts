/**
 * W1 road width test (no browser): RoadLines on synthetic highway lines + the REAL width_hw.json records.
 * Run: npx tsx scripts/width-test.ts   (needs public/data/roads/width_hw.json made by tools/preprocess/make_road_widths.py)
 */
import { readFileSync, existsSync } from 'node:fs';
import { RoadLines, type RoadLineFile, type RoadTileIndex, type RoadTileSource } from '../src/roads/RoadLines';
import { decodeWidth, widthMap, describeWidth, type WidthSource } from '../src/roads/RoadWidth';
import { Config } from '../src/core/Config';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const near = (a: number, b: number, e = 0.06): boolean => Math.abs(a - b) <= e;

// ---- decode
{
  const w = decodeWidth([5, 2, 73, 10, 7], 0.1);
  ok(near(w.cw, 7.3) && near(w.sh, 1.0) && near(w.hw, 4.65) && w.divided && w.source === 'osm lanes' && near(w.confidence, 0.7), 'decode: divided 2 lanes 7.3 m + 1.0 m, source osm lanes');
  const d = decodeWidth([0, 2, 73, 15, 0], 0.1);
  ok(!d.divided && d.source === 'class default' && near(d.confidence, 0.4) && near(d.hw, 5.15), 'decode: class default two-way 7.3 m + 1.5 m');
  ok(near(decodeWidth([0, 7, 256, 15, 10], 0.1).confidence, 0.5), 'decode: lane tag above 4 = confidence 0.5');
  ok(describeWidth(w).includes('divided carriageway, 2 lanes'), 'describe text');
  ok(widthMap([[3, 2, 73, 15, 0]], 0.1).get(3)?.lanes === 2 && widthMap(undefined, 0.1).size === 0, 'widthMap by line index');
}

// ---- synthetic tile: line 0 and 1 = divided pair 10 m apart (records as the tool makes them), line 2 = single two-way 2 lanes far away, line 3 = village road without a record
const index: RoadTileIndex = { tile: 5000, classes: ['Primary Route', 'Secondary Route', 'Other road', 'Trail'], tiles: ['0_0'], highway: ['trunk', 'residential'] };
const file: RoadLineFile = { classes: index.classes, lines: [
  { c: 0, m: 0, h: 0, l: 2, p: [100, 1000, 300, 0] },
  { c: 0, m: 0, h: 0, l: 2, p: [100, 1010, 300, 0] },
  { c: 0, m: 0, h: 0, l: 0, p: [100, 2000, 300, 0] },
  { c: 2, m: 0, h: 1, l: 0, p: [100, 3000, 300, 0] },
] };
const widths: WidthSource = { u: 0.1, tiles: { '0_0': [[0, 2, 73, 10, 7], [1, 2, 73, 10, 7], [2, 2, 73, 15, 0]] } };
const src: RoadTileSource = { index, widths, load: async () => file };
const rl = new RoadLines(null, Config.roadLines, src);
{
  rl.ensure(0, 0, 400, 3100);
  await new Promise((r) => setTimeout(r, 30));
  ok(rl.ensure(0, 0, 400, 3100), 'tile loaded');
  const a = rl.widthInfoAt(200, 1000), b = rl.widthInfoAt(200, 1010), c = rl.widthInfoAt(200, 2000), v = rl.widthInfoAt(200, 3000);
  ok(!!a && a.divided && near(a.cw, 7.3) && near(a.sh, 1.0), 'divided carriageway record found');
  ok(!!b && b.divided, 'second carriageway record found');
  ok(!!c && !c.divided && near(c.hw, 5.15), 'single two-way record found');
  ok(v === null, 'village road has no width record (class half width stays)');
  ok(rl.widthInfoAt(200, 1500) === null, 'nothing 500 m away');
  // surface weight: paved formation = carriageway + shoulders, not the old 8 m half width
  ok(rl.surfaceWeight(200, 1000 + 4.6) >= 0.99, 'inside formation (4.6 m from the line) = road');
  ok(rl.surfaceWeight(200, 2000 + 5.0) >= 0.99 && rl.surfaceWeight(200, 2000 + 5.15 + Config.roadLines.surface.shoulder + 0.5) === 0, 'single road: road to 5.15 m, nothing beyond the verge');
  ok(rl.surfaceWeight(200, 3000 + 3.4) >= 0.99, 'village road keeps class half width 3.5 m');
  ok(rl.nearEdge(200, 2000 + 5.15 + 3, 4) && !rl.nearEdge(200, 2000 + 5.15 + 5, 4), 'nearEdge uses the new half width');
  // geometry
  const groundAt = (): number => 3, waterAt = (): number => NaN;
  rl.attachTerrain({ groundAt, waterAt });
  const g = rl.buildSurface(0, 0, 5000, groundAt, 0).road!;
  const pos = g.attributes.position.array as Float32Array, col = g.attributes.color.array as Float32Array;
  const latOf = (z0: number): [number, number] => { let mn = 1e9, mx = -1e9; for (let i = 0; i < pos.length; i += 3) { const z = pos[i + 2]; if (Math.abs(z - z0) < 5 && col[i] === Math.fround(Config.roadLines.surface.asphalt[0])) { mn = Math.min(mn, z - z0); mx = Math.max(mx, z - z0); } } return [mn, mx]; };
  const [l1, r1] = latOf(1000), [l2] = latOf(1010);
  ok(near(l1, -3.65) && near(r1, 3.65), `carriageway asphalt of the divided line is 7.3 m wide (${l1.toFixed(2)}..${r1.toFixed(2)})`);
  ok(r1 + 0.7 <= (1010 + l2) - 1000 + 1e-6, 'the two carriageways do not overlap (asphalt)');
  let shoulderEdge = -1e9; for (let i = 0; i < pos.length; i += 3) { const z = pos[i + 2]; if (Math.abs(z - 2000) < 8) shoulderEdge = Math.max(shoulderEdge, Math.abs(z - 2000)); }
  ok(near(shoulderEdge, 5.15), `single road formation half width 5.15 m (${shoulderEdge.toFixed(2)})`);
  let shoulderVerts = 0; const sc = Config.roadLines.surface.shoulderColour; for (let i = 0; i < col.length; i += 3) if (col[i] === Math.fround(sc[0]) && col[i + 1] === Math.fround(sc[1]) && col[i + 2] === Math.fround(sc[2])) shoulderVerts++;
  ok(shoulderVerts > 0, 'shoulder colour is used');
  // markings: divided = no centre line (yellow) at the line itself; single = yellow centre line
  const yel = Config.roadLines.surface.lineCentre; const yellowAt = (z0: number): boolean => { for (let i = 0; i < col.length; i += 3) if (col[i] === Math.fround(yel[0]) && col[i + 1] === Math.fround(yel[1]) && Math.abs(pos[i + 2] - z0) < 0.3) return true; return false; };
  ok(!yellowAt(1000) && !yellowAt(1010), 'divided road: no yellow centre line');
  ok(yellowAt(2000), 'two-way road: yellow centre line');
}

// ---- REAL width records
const wf = 'public/data/roads/width_hw.json';
if (existsSync(wf)) {
  const W = JSON.parse(readFileSync(wf, 'utf8')) as WidthSource;
  let n = 0, bad = 0, div = 0, maxHw = 0;
  for (const recs of Object.values(W.tiles)) for (const r of recs) {
    n++; const w = decodeWidth(r, W.u); maxHw = Math.max(maxHw, w.hw); if (w.divided) div++;
    if (!(w.cw > 0 && w.sh >= 0 && w.lanes >= 1) || Math.abs(w.cw - w.lanes * 3.65) > 0.5 && !(w.flags & 4)) bad++;
  }
  ok(n > 1000 && bad === 0, `real records: ${n} lines, ${div} divided, all sane (${bad} bad)`);
  ok(maxHw + Config.roadLines.surface.shoulder <= Config.roadLines.surface.maxHalf + Config.roadLines.surface.shoulder, `widest real half width ${maxHw.toFixed(2)} m <= maxHalf ${Config.roadLines.surface.maxHalf}`);
} else console.log('SKIP real records (no width_hw.json)');

console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAIL`);
process.exit(fails === 0 ? 0 : 1);
