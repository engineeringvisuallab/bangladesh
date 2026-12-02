/**
 * Road embankment test (Step SH-3b, no browser): RoadBed on synthetic and on the real package data.
 * Run: npx tsx scripts/bed-test.ts
 */
import { readFileSync, existsSync } from 'node:fs';
import { RoadBed } from '../src/world/RoadBed';
import { UnionPackage, type PkgRoad } from '../src/world/UnionPackage';
import { Config } from '../src/core/Config';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const near = (a: number, b: number, e = 0.02): boolean => Math.abs(a - b) <= e;
const B = Config.shimabari.bed;
const noSrc = { has: () => false, get: async () => null, settled: () => true };

// ---- synthetic: flat ground 3 m, one 16 m wide highway along x at z = 100 (chunk 0, 0), crown 1.8
{
  const bed = new RoadBed(noSrc);
  bed.ground = () => 3;
  const hw: PkgRoad = { k: 0, p: [0, 100, 200, 100], w: 16, h: 1.8 };
  bed.addChunk(0, 0, [hw]);
  ok(bed.pieces === 1, 'one segment added');
  ok(near(bed.raise(100, 100, 3), 4.8), `crown = ground + 1.8 (${bed.raise(100, 100, 3).toFixed(2)})`);
  ok(near(bed.raise(100, 108, 3), 4.8), 'crown is flat over the paved half width (8 m)');
  const edge = bed.raise(100, 100 + 8 + B.shoulder, 3);
  ok(near(edge, 4.8 - B.camber), `shoulder drops by camber (${edge.toFixed(2)})`);
  const slopeRun = (1.8 - B.camber) * B.slope;
  const mid = bed.raise(100, 100 + 8 + B.shoulder + slopeRun / 2, 3);
  ok(near(mid, 3 + (1.8 - B.camber) / 2, 0.05), `slope is 1 : ${B.slope} (${mid.toFixed(2)})`);
  ok(near(bed.raise(100, 100 + 8 + B.shoulder + slopeRun + 1, 3), 3), 'beyond the toe the ground is natural');
  ok(near(bed.raise(100, 140, 3), 3), 'far from the road nothing changes');
  ok(near(bed.raise(100, 100, 9), 9), 'fill only: higher natural ground is kept');
  ok(near(bed.raise(100, 92, 3), bed.raise(100, 108, 3)), 'symmetric left / right');
}
// ---- class order, bridge, taper, water
{
  const bed = new RoadBed(noSrc);
  bed.ground = (x) => (x > 900 ? NaN : 3);
  const mk = (k: 0 | 1 | 2 | 3, z: number, h: number, extra: Partial<PkgRoad> = {}): PkgRoad => ({ k, p: [0, z, 200, z], w: k === 0 ? 16 : 7, h, ...extra });
  bed.addChunk(0, 0, [mk(0, 50, 1.8), mk(1, 150, 1.0), mk(2, 250, 0.5), mk(3, 350, 0.2), mk(2, 450, 0.5, { br: 1 })]);
  const c = [50, 150, 250, 350].map((z) => bed.raise(100, z, 3) - 3);
  ok(c[0] > c[1] && c[1] > c[2] && c[2] > c[3] && c[3] > 0.1, `road classes step down: ${c.map((v) => v.toFixed(2)).join(' > ')}`);
  ok(near(bed.raise(100, 450, 3), 3), 'a bridge piece raises nothing');
  const t = new RoadBed(noSrc);
  t.ground = () => 0;
  t.addChunk(0, 0, [{ k: 0, p: [0, 10, 100, 10, 200, 10], w: 16, h: 2, hs: [1, 0.5, 0] }]);
  ok(near(t.raise(0, 10, 0), 2) && near(t.raise(100, 10, 0), 1) && near(t.raise(200, 10, 0), 0), 'hs fades the crown along the piece (2 -> 1 -> 0)');
  const w = new RoadBed(noSrc);
  w.ground = (x) => (x < 100 ? 2 : NaN); // the second half of the piece is in water
  w.addChunk(0, 0, [{ k: 1, p: [0, 10, 150, 10], w: 8, h: 1 }]);
  ok(near(w.raise(50, 10, 2), 3), 'a wet end takes the crown of the dry end (no ramp into the river)');
  const dry = new RoadBed(noSrc); dry.ground = () => NaN;
  dry.addChunk(0, 0, [{ k: 1, p: [0, 10, 100, 10], w: 8, h: 1 }]);
  ok(dry.pieces === 0, 'a piece under water at both ends is dropped');
}
// ---- ensure(): needs the files round the chunk, nothing is built before they are in
{
  const calls: string[] = [];
  let settled = false;
  const src = {
    has: (cx: number, cz: number) => cx >= 0 && cx <= 1 && cz === 0,
    get: async (cx: number, cz: number) => { calls.push(`${cx},${cz}`); return { r: [{ k: 2, p: [10, 100, 400, 100], w: 7, h: 0.5 }] as PkgRoad[] }; },
    settled: () => settled,
  };
  const bed = new RoadBed(src);
  bed.ground = () => 0;
  ok(!bed.ensure(0, 0, 500, 500), 'ensure waits while the manifest is not there');
  settled = true;
  ok(!bed.ensure(0, 0, 500, 500), 'ensure starts the loading (false)');
  await new Promise((r) => setTimeout(r, 10));
  ok(bed.ensure(0, 0, 500, 500), 'ensure is true when the files have arrived');
  ok(calls.length === 2 && calls.includes('0,0') && calls.includes('1,0'), `the neighbour chunk file is loaded too (${calls.join(' ')})`);
  ok(bed.ensure(1500, 1500, 2000, 2000), 'a place with no package file is ready at once');
  ok(near(bed.raise(100, 100, 0), 0.5), 'the loaded road is in the bed');
}
// ---- the REAL package
{
  const dataDir = new URL('../public/data/shimabari/', import.meta.url);
  const disk = async (url: string): Promise<unknown | null> => { const p = new URL(url.replace(/^.*data\/shimabari\//, ''), dataDir); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; };
  const pkg = new UnionPackage();
  await pkg.load('/', disk);
  const bed = new RoadBed({ has: (a, b) => pkg.has(a, b), get: (a, b) => pkg.get(a, b), settled: () => pkg.ready || pkg.failed });
  bed.ground = () => 5;
  const idx = JSON.parse(readFileSync(new URL('pkg_index.json', dataDir), 'utf8')) as { chunks: number[][] };
  const S = Config.world.chunkSize;
  let guard = 0;
  while (!bed.ensure(-4500, -195000, 4500, -188000) && guard++ < 400) await new Promise((r) => setTimeout(r, 5));
  ok(guard < 400, 'the whole union loads through ensure()');
  ok(bed.pieces > 400, `${bed.pieces} road segments in the bed`);
  // every piece vertex of a highway (k 0) inside the union core must be raised by about its crown, a village road (k 2) by about 0.5
  let nHw = 0, okHw = 0, nVl = 0, okVl = 0, nSeen = 0;
  for (const [cx, cz] of idx.chunks) {
    const c = await pkg.get(cx, cz);
    for (const r of c?.r ?? []) {
      if (r.br || !r.p) continue;
      nSeen++;
      for (let i = 0; i < r.p.length / 2; i += 3) {
        const t = r.hs ? r.hs[i] : 1;
        if (t < 0.99) continue;
        const up = bed.raise(cx * S + r.p[i * 2], cz * S + r.p[i * 2 + 1], 5) - 5;
        if (r.k === 0) { nHw++; if (up >= 1.75) okHw++; } else if (r.k === 2) { nVl++; if (up >= 0.45) okVl++; }
      }
    }
  }
  ok(nSeen > 150, `${nSeen} road pieces read from the package`);
  ok(nHw > 20 && okHw === nHw, `highway points raised ~1.8 m (${okHw} / ${nHw})`);
  ok(nVl > 50 && okVl === nVl, `village road points raised ~0.5 m (${okVl} / ${nVl})`);
}
console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
