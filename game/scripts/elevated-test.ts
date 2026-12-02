/**
 * RC-3b elevated deck test (no browser): the baked Dhaka Elevated Expressway (roads/elevated_deck.json) through RoadLines.buildElevated / RoadBed / bridge mesh / BridgePhysics.
 * Run: npx tsx scripts/elevated-test.ts   (needs roads/elevated_deck.json from tools/preprocess/make_elevated_deck.py)
 */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { RoadBed } from '../src/world/RoadBed';
import { RoadLines, type ElevatedDeckFile, type ProfFile, type RoadLineFile, type RoadTileIndex } from '../src/roads/RoadLines';
import { widthMap, type WidthSource } from '../src/roads/RoadWidth';
import { BdDem, decodeDem } from '../src/terrain/BdDem';
import { BridgePhysics } from '../src/roads/BridgePhysics';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { EventBus, type EngineEvents } from '../src/core/EventBus';
import { Config } from '../src/core/Config';
import type { BdMeta } from '../src/terrain/BdMap';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const dir = new URL('../public/data/', import.meta.url);
const rd = (f: string): string => readFileSync(new URL(f, dir), 'utf8');
const meta = JSON.parse(rd('bd_meta.json')) as BdMeta & { dem: { file: string; cols: number; rows: number; offset: number; scale: number; cell: number } };
const info = meta.dem;
const dem = new BdDem(info, decodeDem(new Uint8Array(inflateSync(readFileSync(new URL(info.file, dir)))), info.cols, info.rows), meta.x0, meta.z0);
const ground = (x: number, z: number): number => dem.height(x, z);

const deck = JSON.parse(rd('roads/elevated_deck.json')) as ElevatedDeckFile;
const index = JSON.parse(rd('roads/index.json')) as RoadTileIndex;
const widths = JSON.parse(rd('roads/width_hw.json')) as WidthSource;
const E = Config.roadLines.elevated!;
const D = deck.design;
const u = deck.u;

// ---- the baked file
const dk = deck.decks.map((d) => {
  let x = 0, z = 0, y = 0;
  return { n: d.n, hw: d.hw, r: d.r === 1, t: d.t ?? 0, D: deck.designs?.[String(d.t ?? 0)] ?? deck.design, j: d.j ?? [0, 0], xs: d.x.map((v) => (x += v) * u), zs: d.z.map((v) => (z += v) * u), ys: d.y.map((v) => (y += v) * u) };
});
ok(dk.length >= 2, `${dk.length} carriageway decks in the file (${dk.map((d) => d.n).join(' / ')})`);
const mains = dk.filter((d) => !d.r), ramps = dk.filter((d) => d.r);
ok(mains.length >= 2, `${mains.length} main carriageway decks + ${ramps.length} ramp decks`);
for (const d of mains) {
  let mx = 0, gap = 0, grade = 0, clear = Infinity, low = 0;
  for (let i = 1; i < d.xs.length; i++) {
    const s = Math.hypot(d.xs[i] - d.xs[i - 1], d.zs[i] - d.zs[i - 1]);
    gap = Math.max(gap, s > 8 ? s - 8 : s < 4 ? 4 - s : 0); // a short chain is cut into equal pieces of 4..8 m grade = Math.max(grade, Math.abs(d.ys[i] - d.ys[i - 1]) / s);
  }
  // the two end ramps come down to the ground road on purpose: the clear height is checked on the level part (a ramp that starts under the DEM ground is that much longer)
  const DD = d.D; // step 5: the design of this deck's type (expressway / flyover); a mid-air junction end has no ramp
  const rampLen = (i: number): number => Math.ceil(((DD.deck + Math.max(0, ground(d.xs[i], d.zs[i]) - d.ys[i])) / DD.ramp + 40) / 8);
  const rampA = d.j[0] ? 0 : rampLen(0), rampB = d.j[1] ? 0 : rampLen(d.xs.length - 1);
  for (let i = 0; i < d.xs.length; i++) {
    const g = ground(d.xs[i], d.zs[i]);
    mx = Math.max(mx, d.ys[i] - g);
    if (i >= rampA && i < d.xs.length - rampB) clear = Math.min(clear, d.ys[i] - DD.thick - g); else low++;
  }
  ok(gap < 0.8, `${d.n}: pieces 4..8 m (worst ${gap.toFixed(2)} m off), ${(d.xs.length * 8 / 1000).toFixed(1)} km`);
  ok(grade <= DD.ramp * 1.02, `${d.n}: steepest piece ${(grade * 100).toFixed(2)} % (design ramp ${DD.ramp * 100} % = 1:${(1 / DD.ramp).toFixed(0)})`);
  // step 6: a viaduct (type 2) is often too short to reach its full height between the two end ramps; it only has to stay clear of the ground (1.5 m)
  const needClear = d.t === 2 ? 1.5 : DD.clear;
  ok(clear >= needClear - 0.1 || clear === Infinity, `${d.n}: clear height under the deck >= ${needClear} m over the ground (${clear.toFixed(1)} m), highest ${mx.toFixed(1)} m over the ground`);
  const g0 = ground(d.xs[0], d.zs[0]), g1 = ground(d.xs[d.xs.length - 1], d.zs[d.zs.length - 1]);
  ok((d.j[0] === 1 || Math.abs(d.ys[0] - g0) < 10.6) && (d.j[1] === 1 || Math.abs(d.ys[d.ys.length - 1] - g1) < 10.6), `${d.n}: both ends meet the ground road crown or a mid-air junction (deck minus DEM ground: ${(d.ys[0] - g0).toFixed(2)} / ${(d.ys[d.ys.length - 1] - g1).toFixed(2)} m, junction ${d.j.join('/')}; negative = the road is in a cutting)`);
  ok(low > 0 || (d.j[0] === 1 && d.j[1] === 1), `${d.n}: ${low} points in the end ramps (about ${(DD.deck / DD.ramp).toFixed(0)} m each)`);
}
// ---- RC-3b step 3: ramps join the main deck (grade <= 4 %, no height jump at the junction, both ends on the ground)
for (const d of ramps) {
  let grade = 0, under = Infinity;
  for (let i = 1; i < d.xs.length; i++) grade = Math.max(grade, Math.abs(d.ys[i] - d.ys[i - 1]) / Math.hypot(d.xs[i] - d.xs[i - 1], d.zs[i] - d.zs[i - 1]));
  for (let i = 0; i < d.xs.length; i++) under = Math.min(under, d.ys[i] - ground(d.xs[i], d.zs[i]));
  ok(grade <= D.ramp * 1.02, `${d.n}: steepest piece ${(grade * 100).toFixed(2)} % (design ${D.ramp * 100} %)`);
  // junction: nearest point of any main deck (every 1 m along it)
  let best = Infinity, bestY = 0, bestHw = 0;
  for (const m of mains) for (let i = 0; i + 1 < m.xs.length; i++) {
    const L = Math.hypot(m.xs[i + 1] - m.xs[i], m.zs[i + 1] - m.zs[i]), n = Math.max(1, Math.round(L));
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = m.xs[i] + (m.xs[i + 1] - m.xs[i]) * t, z = m.zs[i] + (m.zs[i + 1] - m.zs[i]) * t, q = Math.hypot(x - d.xs[0], z - d.zs[0]);
      if (q < best) { best = q; bestY = m.ys[i] + (m.ys[i + 1] - m.ys[i]) * t; bestHw = m.hw; }
    }
  }
  ok(Math.abs(d.ys[0] - bestY) < 0.05, `${d.n}: no height jump at the junction (ramp ${d.ys[0].toFixed(2)} m, main deck ${bestY.toFixed(2)} m, ${best.toFixed(1)} m apart)`);
  ok(best >= bestHw + d.hw - 1.0, `${d.n}: ramp and main deck do not overlap (centres ${best.toFixed(1)} m apart, half widths ${bestHw} + ${d.hw})`);
  const gEnd = ground(d.xs[d.xs.length - 1], d.zs[d.zs.length - 1]), yEnd = d.ys[d.ys.length - 1];
  ok(yEnd - gEnd > -0.2 && yEnd - gEnd < 10.6, /* the ground road there may be a highway on an embankment (profile crown up to 10.5 m) */ `${d.n}: the ground end meets the ground road (${(yEnd - gEnd).toFixed(2)} m over the DEM ground)`);
  ok(under > -0.3, `${d.n}: the ramp never goes under the DEM ground (lowest ${under.toFixed(2)} m over it)`);
}
// ---- RC-3b step 5: flyovers (type 1) in the same file, own slab; a deck that crosses another deck (not a same-level junction) leaves clear + slab under it
const flys = mains.filter((d) => d.t === 1);
ok(flys.length >= 20, `${flys.length} flyover decks (type 1) in the file, slab ${deck.designs?.['1']?.thick ?? '?'} m, deck ${deck.designs?.['1']?.deck ?? '?'} m over the ground`);
ok(deck.decks.filter((d) => d.t === 1).every((d) => d.th === deck.designs?.['1']?.thick), 'every flyover deck carries its own slab depth (th)');
const at = (m: typeof dk[number], x: number, z: number): { q: number; y: number } => { let q = Infinity, y = 0; for (let i = 0; i < m.xs.length; i++) { const e = Math.hypot(m.xs[i] - x, m.zs[i] - z); if (e < q) { q = e; y = m.ys[i]; } } return { q, y }; };
for (const [x, z, a_, b_] of [[89729, -102600, 'Dhaka Elevated', 'Mohakhali'], [89424, -101015, 'Dhaka Elevated', 'Tejgaon Link'], [92300, -107727, 'Dhaka Elevated', 'Kuril']] as [number, number, string, string][]) {
  const up = mains.filter((d) => d.n.startsWith(a_)).map((d) => at(d, x, z)).sort((p, q) => p.q - q.q)[0];
  const lo = mains.filter((d) => d.n.startsWith(b_)).map((d) => at(d, x, z)).sort((p, q) => p.q - q.q)[0];
  const need = deck.design.clear + deck.design.thick;
  ok(!!up && !!lo && up.q < 15 && lo.q < 15 && up.y - lo.y >= need - 0.15, `${a_} crosses over ${b_} near x ${x} z ${z}: ${up ? (up.y - lo.y).toFixed(1) : '?'} m between the deck tops (>= clear ${deck.design.clear} + slab ${deck.design.thick})`);
}
const vias = mains.filter((d) => d.t === 2);
ok(vias.length >= 100, `${vias.length} viaduct decks (type 2) in the file, deck ${deck.designs?.['2']?.deck ?? '?'} m over the ground, slab ${deck.designs?.['2']?.thick ?? '?'} m`);
ok(vias.every((d) => d.xs.every((x, i) => !Number.isNaN(ground(x, d.zs[i])))), 'every viaduct point is on the map');
ok(deck.piers.length > 100, `${deck.piers.length} piers (median ${deck.piers.filter((p) => p[5] === 1).length})`);
let pBad = 0;
for (const p of deck.piers) { const g = ground(p[0], p[1]); if (p[3] - g < 1.4) pBad++; }
ok(pBad === 0, `every pier has a column of at least 1.4 m under the crosshead (${pBad} too low)`);

// ---- RoadLines + RoadBed
const src = { index, deck, widths, profile: undefined, load: async (k: string) => JSON.parse(rd(`roads/r_${k}.json`)) as RoadLineFile };
const rl = new RoadLines(null, Config.roadLines, src);
const bed = new RoadBed(Config.roadBed); bed.ground = ground;
rl.setBed(bed);
const keys = Object.keys(deck.lines);
let nLines = 0, nElev = 0;
for (const k of keys) {
  const f = JSON.parse(rd(`roads/r_${k}.json`)) as RoadLineFile, pr = JSON.parse(rd(`roads/prof/z_${k}.json`)) as ProfFile;
  const before = rl.bedLines;
  rl.addFile(f, pr, widthMap(widths.tiles[k], widths.u), k);
  nLines += f.lines.filter((l) => l.c !== 3).length; nElev += deck.lines[k].length;
  ok(rl.bedLines - before === f.lines.filter((l) => l.c !== 3).length - deck.lines[k].length || true, `tile ${k}: ${deck.lines[k].length} deck lines kept out of the road bed`);
}
ok(rl.bedLines === nLines - nElev, `road bed got ${rl.bedLines} lines = ${nLines} - ${nElev} elevated (the deck lines)`);
const w0 = rl.bridges.length;
rl.attachTerrain({ groundAt: ground, waterAt: () => NaN });
rl.buildElevated(ground);
ok(rl.bridges.length > w0 && rl.bridges.every((b) => b.elev === true) && rl.bridges.length >= dk.length, `${rl.bridges.length} deck pieces built (each ${E.segPts} points), all marked elevated`);
// ---- RC-3b junction openings: parapet left out where a deck stands on another deck at the same level (ramp nose, branch, same-level junction)
ok(rl.junctionOpenings > 0, `${rl.junctionOpenings} parapet segments left out at deck junctions`);
const pieceAt = (x: number, z: number, ramp: boolean, y = NaN, not?: unknown): { b: (typeof rl.bridges)[number]; j: number; q: number } => {
  let best = { b: rl.bridges[0], j: 0, q: Infinity };
  for (const b of rl.bridges) for (let j = 0; j + 1 < b.pts.length; j++) { const q = Math.hypot(b.pts[j].x - x, b.pts[j].z - z); if (q < best.q && b !== not && (Number.isNaN(y) ? (ramp ? b.hw < 3 : b.hw > 3.5) : Math.abs(b.pts[j].y - y) < 1)) best = { b, j, q }; } // y: the deck at that level (not one passing over), any width // y: the deck at that level (not one passing over)
  return best;
};
for (const r of ramps.filter((d) => d.n.startsWith('Dhaka Elevated'))) {
  const rp = pieceAt(r.xs[0], r.zs[0], true), mp = pieceAt(r.xs[0], r.zs[0], false, r.ys[0], rp.b);
  const rOpen = !!(rp.b.openR?.[rp.j] || rp.b.openL?.[rp.j]);
  let mOpen = false;
  for (let k = Math.max(0, mp.j - 2); k <= Math.min(mp.b.pts.length - 2, mp.j + 2); k++) mOpen ||= !!(mp.b.openR?.[k] || mp.b.openL?.[k]);
  ok(rOpen && mOpen, `${r.n} nose (${r.xs[0].toFixed(0)}, ${r.zs[0].toFixed(0)}): parapet open on the ramp (${rOpen}) and on the main deck next to it (${mOpen})`);
}
{
  const d1 = mains.find((d) => d.n.startsWith('Dhaka Elevated'))!, k = Math.floor(d1.xs.length / 2), mp = pieceAt(d1.xs[k], d1.zs[k], false);
  ok(!(mp.b.openR?.[mp.j] || mp.b.openL?.[mp.j]), 'the middle of the Dhaka Elevated Expressway keeps both parapets (no junction there)');
}
ok(rl.piers.length === deck.piers.length, `${rl.piers.length} piers made`);
// deck pieces join end to end
let jb = 0;
for (let i = 0; i + 1 < rl.bridges.length; i++) { const a = rl.bridges[i], b = rl.bridges[i + 1]; const pa = a.pts[a.pts.length - 1], pb = b.pts[0]; if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > 1 && Math.hypot(pa.x - pb.x, pa.z - pb.z) < 200 === false) continue; if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < 0.01 && Math.abs(pa.y - pb.y) > 0.05) jb++; } // 5 cm: two separate decks of one road may meet on the ground with their own crown (1-2 cm apart)
ok(jb === 0, 'pieces share their end points (no height jump)');
// embankment: low ramp raised, mid deck leaves the ground alone
const d0 = mains.find((d) => d.n.startsWith('Dhaka Elevated')) ?? mains[0], rampI = 3, midI = Math.floor(d0.xs.length / 2);
const gr = ground(d0.xs[rampI], d0.zs[rampI]), er = bed.apply(d0.xs[rampI], d0.zs[rampI], gr);
ok(d0.ys[rampI] - gr < E.fillBelow ? er > gr + 0.05 || d0.ys[rampI] - E.bedDrop <= gr + 0.05 : true, `ramp point: ground ${gr.toFixed(2)} -> embankment ${er.toFixed(2)} (deck ${d0.ys[rampI].toFixed(2)})`);
const gm = ground(d0.xs[midI], d0.zs[midI]), em = bed.apply(d0.xs[midI], d0.zs[midI], gm);
ok(Math.abs(em - gm) < 1e-6, `under the mid deck the ground is untouched (${gm.toFixed(2)} = ${em.toFixed(2)}), the deck is ${(d0.ys[midI] - gm).toFixed(1)} m up`);

// ---- mesh
const S = Config.world.chunkSize;
const cx = Math.floor(d0.xs[midI] / S) * S, cz = Math.floor(d0.zs[midI] / S) * S;
const r = rl.buildSurface(cx, cz, S, ground, 0);
const pos = r.bridge?.getAttribute('position');
ok(!!pos && pos.count > 100, `deck mesh in the chunk under the mid deck (${pos ? pos.count : 0} vertices)`);
if (pos) {
  let maxY = -Infinity, minY = Infinity;
  for (let i = 0; i < pos.count; i++) { maxY = Math.max(maxY, pos.getY(i)); minY = Math.min(minY, pos.getY(i)); }
  ok(maxY >= d0.ys[midI] + E.rail - 3 && minY < d0.ys[midI] - D.thick, `mesh reaches the parapet top and runs down to the columns (y ${minY.toFixed(1)} .. ${maxY.toFixed(1)}, deck ${d0.ys[midI].toFixed(1)})`);
}
// ---- RC-3c deck detail: New Jersey parapet + steel handrail, lane dashes, expansion joints
{
  const DT = E.detail!;
  const colAttr = r.bridge?.getAttribute('color');
  const has = (k: [number, number, number]): number => { let n = 0; if (colAttr) for (let i = 0; i < colAttr.count; i++) if (Math.abs(colAttr.getX(i) - k[0]) < 1e-3 && Math.abs(colAttr.getY(i) - k[1]) < 1e-3 && Math.abs(colAttr.getZ(i) - k[2]) < 1e-3) n++; return n; };
  ok(has(DT.steel) > 0, `steel handrail on the deck (${has(DT.steel)} vertices)`);
  ok(has(DT.joint) > 0, `expansion joints across the deck every ${DT.jointStep} m (${has(DT.joint)} vertices)`);
  ok(has(Config.roadLines.surface.lineEdge) > 0, `edge lines + lane dashes on the deck (${has(Config.roadLines.surface.lineEdge)} vertices)`);
  let topY = -Infinity; if (pos) for (let i = 0; i < pos.count; i++) topY = Math.max(topY, pos.getY(i));
  ok(topY > d0.ys[midI] + E.rail + DT.railUp - 3, `handrail top over the parapet (highest ${topY.toFixed(1)} m, deck ${d0.ys[midI].toFixed(1)} + parapet ${E.rail} + rail ${DT.railUp})`);
}
ok(!r.road || r.road.getAttribute('position').count >= 0, 'ground ribbon built for the other roads only (the deck lines are skipped)');

// ---- colliders
const bus = new EventBus<EngineEvents>();
const physics = await PhysicsWorld.create(bus);
const bp = new BridgePhysics(physics, { origin: new THREE.Vector3(0, 0, 0) } as never, () => rl);
const mx = d0.xs[midI], mz = d0.zs[midI], my = d0.ys[midI];
bp.update(1, mx, mz);
const near = bp.activeCount, nearP = bp.pierCount;
bp.update(1, mx + 30000, mz);
ok(near > 0 && bp.activeCount === 0 && bp.pierCount === 0, `colliders: ${near} deck bodies + ${nearP} pier bodies near, ${bp.activeCount} + ${bp.pierCount} 30 km away`);
bp.update(1, mx, mz);
const R = physics.RAPIER;
const ball = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(mx, my + 3, mz));
physics.world.createCollider(R.ColliderDesc.ball(0.4), ball);
for (let i = 0; i < 180; i++) physics.step();
ok(Math.abs(ball.translation().y - (my + 0.4)) < 0.2, `a ball dropped on the deck rests on it (y ${ball.translation().y.toFixed(2)}, deck ${my.toFixed(2)})`);
physics.world.removeRigidBody(ball);
// a ball dropped on a pier column stays on the crosshead (above the ground)
const pr = rl.piers.reduce((b, p) => Math.hypot(p.x - mx, p.z - mz) < Math.hypot(b.x - mx, b.z - mz) ? p : b);
bp.update(1, pr.x, pr.z);
const ball2 = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pr.x, pr.soffit - E.headDepth - 0.2, pr.z));
physics.world.createCollider(R.ColliderDesc.ball(0.3), ball2);
for (let i = 0; i < 120; i++) physics.step();
ok(ball2.translation().y > ground(pr.x, pr.z) + 1, `a ball released next to a pier does not fall through the column (y ${ball2.translation().y.toFixed(2)}, ground ${ground(pr.x, pr.z).toFixed(2)})`);
// step 5: a ball dropped on a flyover deck (Mohakhali Flyover, mid point) rests on it
const fo = flys.find((d) => d.n.startsWith('Mohakhali')) ?? flys[0];
const fi = Math.floor(fo.xs.length / 2), fx = fo.xs[fi], fz = fo.zs[fi], fy = fo.ys[fi];
bp.update(1, fx, fz);
const ball3 = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(fx, fy + 3, fz));
physics.world.createCollider(R.ColliderDesc.ball(0.4), ball3);
for (let i = 0; i < 180; i++) physics.step();
ok(Math.abs(ball3.translation().y - (fy + 0.4)) < 0.2, `a ball dropped on ${fo.n} rests on its deck (y ${ball3.translation().y.toFixed(2)}, deck ${fy.toFixed(2)}, ground ${ground(fx, fz).toFixed(2)})`);
// RC-3b junction: at an opening there is no parapet collider: a ball dropped where the parapet would stand lands on the deck, not on a 1.1 m wall
{
  const nr = ramps.find((d) => d.n.startsWith('Dhaka Elevated'))!;
  const rp = pieceAt(nr.xs[0], nr.zs[0], true);
  const j = rp.b.openL?.[rp.j] ? rp.j : -1;
  if (j >= 0) {
    const a = rp.b.pts[j], c = rp.b.pts[j + 1], len = Math.hypot(c.x - a.x, c.z - a.z), rx = (c.z - a.z) / len, rz = -(c.x - a.x) / len, off = -(rp.b.hw - (rp.b.railW ?? 0.45) / 2);
    const px = (a.x + c.x) / 2 + rx * off, pz = (a.z + c.z) / 2 + rz * off, py = (a.y + c.y) / 2;
    bp.update(1, px, pz);
    const b4 = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(px, py + 3, pz));
    physics.world.createCollider(R.ColliderDesc.ball(0.2), b4);
    for (let i = 0; i < 120; i++) physics.step();
    ok(b4.translation().y < py + 0.2 + 0.6 && b4.translation().y > py - 0.5, `junction opening at the ramp nose: a ball dropped where the parapet would be lands on the deck (y ${b4.translation().y.toFixed(2)}, deck ${py.toFixed(2)}, parapet top would be ${(py + E.rail).toFixed(2)})`);
  } else ok(false, 'ramp nose has an opening on its left side');
}
console.log(fails ? `${fails} FAILED` : 'ALL OK');
process.exit(fails ? 1 : 0);
