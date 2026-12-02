/**
 * W1 road width test (no browser): RoadLines on synthetic highway lines + the REAL width_hw.json records.
 * Run: npx tsx scripts/width-test.ts   (needs public/data/roads/width_hw.json made by tools/preprocess/make_road_widths.py)
 */
import { readFileSync, existsSync } from 'node:fs';
import { RoadLines, type RoadLineFile, type RoadTileIndex, type RoadTileSource } from '../src/roads/RoadLines';
import { decodeWidth, widthMap, describeWidth, minorWidth, type WidthSource } from '../src/roads/RoadWidth';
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
  { c: 0, m: 0, h: 0, l: 2, p: [400, 1010, -300, 0] }, // opposite direction, like the two carriageways of a real divided highway
  { c: 0, m: 0, h: 0, l: 0, p: [100, 2000, 300, 0] },
  { c: 2, m: 0, h: 1, l: 0, p: [100, 3000, 300, 0] },
  { c: 0, m: 0, h: 0, l: 2, p: [100, 4000, 300, 0] },
  { c: 0, m: 0, h: 0, l: 2, p: [400, 4016, -300, 0] },
] };
const widths: WidthSource = { u: 0.1, tiles: { '0_0': [[0, 2, 73, 10, 7 | 16, 100], [1, 2, 73, 10, 7 | 16, 100], [2, 2, 73, 15, 0, 0], [4, 2, 73, 15, 3 | 16, 160], [5, 2, 73, 15, 3 | 16, 160]] } };
const src: RoadTileSource = { index, widths, load: async () => file };
const rl = new RoadLines(null, Config.roadLines, src);
{
  rl.ensure(0, 0, 400, 4100);
  await new Promise((r) => setTimeout(r, 30));
  ok(rl.ensure(0, 0, 400, 4100), 'tile loaded');
  const a = rl.widthInfoAt(200, 1000), b = rl.widthInfoAt(200, 1010), c = rl.widthInfoAt(200, 2000), v = rl.widthInfoAt(200, 3000);
  ok(!!a && a.divided && near(a.cw, 7.3) && near(a.sh, 1.0), 'divided carriageway record found');
  ok(!!b && b.divided, 'second carriageway record found');
  ok(!!a && near(a.gap, 10) && a.partner === 1, 'M07: gap 10 m and the other carriageway on the + side');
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
  // M07 median: gap 10, formation half width 4.65 => free 0.7 m => barrier only (no kerb); gap 16 => free 6.7 m => kerbs + barrier
  const M = Config.roadLines.surface.median, topY = 3 + Config.roadLines.surface.lift;
  const tallAt = (zc: number, h: number): { n: number; minZ: number; maxZ: number } => { let n = 0, mn = 1e9, mx = -1e9; for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i + 2] - zc) < 3 && Math.abs(pos[i + 1] - (topY + h)) < 0.01) { n++; mn = Math.min(mn, pos[i + 2]); mx = Math.max(mx, pos[i + 2]); } return { n, minZ: mn, maxZ: mx }; };
  const bar1 = tallAt(1005, M.barrierH);
  ok(bar1.n > 0 && near(bar1.minZ, 1005 - M.barrierW / 2, 0.02) && near(bar1.maxZ, 1005 + M.barrierW / 2, 0.02), `narrow median: one concrete barrier ${M.barrierW} m wide in the middle, both halves meet (${bar1.minZ.toFixed(2)}..${bar1.maxZ.toFixed(2)})`);
  ok(tallAt(1005, M.kerbH).n === 0, 'narrow median: no kerb');
  const bar2 = tallAt(4008, M.barrierH), kerb = tallAt(4008, M.kerbH);
  ok(bar2.n > 0 && near(bar2.minZ, 4008 - M.barrierW / 2, 0.02) && near(bar2.maxZ, 4008 + M.barrierW / 2, 0.02), 'wide median: barrier in the middle');
  ok(kerb.n > 0, 'wide median: kerbs along both carriageway edges');
  let upNormals = 0, sideNormals = 0; const nr = g.attributes.normal.array as Float32Array; for (let i = 0; i < nr.length; i += 3) { if (nr[i + 1] === 1) upNormals++; else if (Math.abs(nr[i + 1]) < 1e-6) sideNormals++; }
  ok(upNormals > 0 && sideNormals > 0 && nr.length === pos.length, 'normals: up for the flat parts, sideways for barrier / kerb faces');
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
  ok(n > 1000 && bad === 0, `real records (gap + side): ${n} lines, ${div} divided, all sane (${bad} bad)`);
  ok(maxHw + Config.roadLines.surface.shoulder <= Config.roadLines.surface.maxHalf + Config.roadLines.surface.shoulder, `widest real half width ${maxHw.toFixed(2)} m <= maxHalf ${Config.roadLines.surface.maxHalf}`);
} else console.log('SKIP real records (no width_hw.json)');

// ---- W2: minor roads (type table, lane tag)
if (existsSync(new URL('../public/data/roads/width_hw.json', import.meta.url))) {
  const W2 = JSON.parse(readFileSync(new URL('../public/data/roads/width_hw.json', import.meta.url), 'utf8')) as WidthSource;
  const M = W2.minor, mx = W2.maxLanesMinor;
  ok(!!M && !!M['secondary'] && !!M['residential'], 'W2: minor table in width_hw.json');
  const sec = minorWidth(M, 'secondary', undefined, mx), tert = minorWidth(M, 'tertiary', undefined, mx), res = minorWidth(M, 'residential', undefined, mx), svc = minorWidth(M, 'service', undefined, mx);
  ok(!!sec && !!tert && !!res && !!svc && sec.cw > tert.cw && tert.cw > res.cw && res.cw > svc.cw, `W2: widths ordered secondary ${sec?.cw.toFixed(1)} > tertiary ${tert?.cw.toFixed(1)} > residential ${res?.cw.toFixed(1)} > service ${svc?.cw.toFixed(1)} m`);
  ok(!!sec && sec.marked && !!res && !res.marked && sec.source === 'class default' && near(sec.confidence, 0.3), 'W2: secondary marked, residential plain, source class default');
  const s4 = minorWidth(M, 'secondary', 4, mx), r1 = minorWidth(M, 'residential', 1, mx), r9 = minorWidth(M, 'tertiary', 9, mx);
  ok(!!s4 && near(s4.cw, 13.4) && s4.source === 'osm lanes' && !!r1 && near(r1.cw, 3.0) && !!r9 && r9.lanes === 6, 'W2: lane tag 4 = 13.4 m, residential 1 lane = minCw 3.0 m, tag 9 clamped to 6 lanes');
  ok(minorWidth(M, 'motorway', undefined, mx) === null && minorWidth(undefined, 'secondary', 2) === null, 'W2: unknown type / no table = null (class half width)');
  // RoadLines: a tile with a secondary, a residential and a lane-tagged tertiary, no highway records
  const idx2: RoadTileIndex = { tile: 5000, classes: ['Primary Route', 'Secondary Route', 'Other road', 'Trail'], tiles: ['0_0'], highway: ['secondary', 'residential', 'tertiary'] };
  const file2: RoadLineFile = { classes: idx2.classes, lines: [
    { c: 1, m: 0, h: 0, p: [0, 0, 400, 0] }, { c: 2, m: 0, h: 1, p: [0, 500, 400, 0] }, { c: 2, m: 0, h: 2, l: 4, p: [0, 1000, 400, 0] },
  ] };
  const src2: RoadTileSource = { index: idx2, widths: W2, load: async () => file2 };
  const rl2 = new RoadLines(null, Config.roadLines, src2);
  rl2.addFile(file2);
  const wi = (z: number) => rl2.widthInfoAt(200, z, 3);
  ok(near(wi(0)?.cw ?? 0, 6.7) && near(wi(500)?.cw ?? 0, 4.8) && near(wi(1000)?.cw ?? 0, 12.0), `W2: RoadLines widths secondary ${wi(0)?.cw} / residential ${wi(500)?.cw} / tagged tertiary (4 x 3.0) ${wi(1000)?.cw} m`);
  ok(near(rl2.surfaceWeight(200, 4.0), 1) && near(rl2.surfaceWeight(200, 500 + 2.5), 1) && rl2.surfaceWeight(200, 500 + 7) < rl2.surfaceWeight(200, 500 + 2.5) - 0.2, 'W2: asphalt weight follows the new half width (secondary 4.35 m, residential 2.7 m, verge outside)');
}

console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAIL`);
process.exit(fails === 0 ? 0 : 1);
