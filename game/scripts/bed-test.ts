/**
 * Road bed test (Step RD-2, no browser): RoadBed on synthetic roads and on the REAL road + profile tiles through RoadLines.
 * Run: npx tsx scripts/bed-test.ts   (needs roads/prof made by make_road_profiles.py)
 */
import { readFileSync, existsSync } from 'node:fs';
import { RoadBed } from '../src/world/RoadBed';
import { RoadLines, type ProfFile, type RoadLineFile, type RoadTileIndex } from '../src/roads/RoadLines';
import { Config } from '../src/core/Config';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const near = (a: number, b: number, e = 0.02): boolean => Math.abs(a - b) <= e;
const B = Config.roadBed;
const line = (z: number): [number[], number[]] => [[0, 200], [z, z]];

{ // FILL: ground 3 m, highway half width 8, crown 7.5
  const bed = new RoadBed(B); bed.ground = () => 3;
  const [x, z] = line(100); bed.addLine(0, 8, x, z, [7.5, 7.5]);
  ok(near(bed.apply(100, 100, 3), 7.5), 'crown 7.5 m');
  ok(near(bed.apply(100, 108, 3), 7.5), 'crown flat over the half width');
  ok(near(bed.apply(100, 100 + 8 + B.shoulder, 3), 7.5 - B.camber), 'shoulder falls by the camber');
  const d0 = 100 + 8 + B.shoulder, run1 = B.fillHighFromM * B.fillSlope;
  ok(near(bed.apply(100, d0 + run1, 3), 7.5 - B.camber - B.fillHighFromM, 0.03), `1 : ${B.fillSlope} slope for the first ${B.fillHighFromM} m`);
  const toe = d0 + run1 + (7.5 - B.camber - B.fillHighFromM - 3) * B.fillSlopeHigh;
  ok(near(bed.apply(100, toe - 0.01, 3), 3, 0.05) && near(bed.apply(100, toe + 2, 3), 3), 'toe meets the ground, natural beyond');
  ok(near(bed.apply(100, 160, 3), 3), 'far from the road nothing changes');
  ok(near(bed.apply(100, 92, 3), bed.apply(100, 108, 3)), 'symmetric');
}
{ // CUT: ground 20, crown 17
  const bed = new RoadBed(B); bed.ground = () => 20;
  const [x, z] = line(100); bed.addLine(0, 8, x, z, [17, 17]);
  ok(near(bed.apply(100, 100, 20), 17), 'cutting: crown 17 under ground 20');
  const d0 = 100 + 8 + B.shoulder;
  ok(near(bed.apply(100, d0 + 1.5, 20), 17 - B.camber + 1.5 / B.cutSlope, 0.03), `cutting slope 1 : ${B.cutSlope}`);
  ok(near(bed.apply(100, d0 + (3 + B.camber) * B.cutSlope + 1, 20), 20), 'natural beyond the cutting');
}
{ // class order, overlap, water
  const bed = new RoadBed(B); bed.ground = () => 3;
  const mk = (rank: number, z: number, y: number, hw: number): void => { const [x, zz] = line(z); bed.addLine(rank, hw, x, zz, [y, y]); };
  mk(0, 50, 7.5, 8); mk(1, 150, 6.2, 4.5); mk(2, 250, 5, 3.5); mk(3, 350, 4, 2);
  const c = [50, 150, 250, 350].map((z) => bed.apply(100, z, 3));
  ok(c[0] > c[1] && c[1] > c[2] && c[2] > c[3], `classes step down: ${c.map((v) => v.toFixed(2)).join(' > ')}`);
  const b2 = new RoadBed(B); b2.ground = () => 3;
  b2.addLine(3, 2, [0, 100], [100, 100], [4, 4]); b2.addLine(0, 8, [100, 100], [0, 200], [7.5, 7.5]);
  ok(near(b2.apply(100, 100, 3), 7.5) && near(b2.apply(50, 100, 3), 4), 'highway wins at its crown, village road keeps its own away from it');
  const w = new RoadBed(B); w.ground = () => NaN; w.addLine(1, 4, [0, 100], [10, 10], [5, 5]);
  ok(w.pieces === 0, 'a piece under water is dropped');
}
{ // REAL tiles through RoadLines
  const dir = new URL('../public/data/roads/', import.meta.url);
  const rd = (n: string): unknown | null => { const p = new URL(n, dir); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; };
  const index = rd('index.json') as RoadTileIndex, pidx = rd('prof/index.json') as { tiles: string[] } | null;
  ok(!!pidx && pidx.tiles.length > 0, `profile tiles: ${pidx?.tiles.length ?? 0}`);
  if (pidx) {
    const prof = new Set(pidx.tiles);
    const src = { index, load: async (k: string) => rd(`r_${k}.json`) as RoadLineFile | null, profile: { tiles: prof, load: async (k: string) => rd(`prof/z_${k}.json`) as ProfFile | null } };
    for (const [name, tile] of [['open land', '0_-39'], ['Dhaka city', '18_-20'], ['Bandarban hills', '54_14'], ['Khulna', '0_0']] as const) {
      if (!prof.has(tile)) { console.log(`skip ${name}: no profile tile ${tile}`); continue; }
      const rl = new RoadLines(null, Config.roadLines, src), bed = new RoadBed(B);
      let ground = 0; bed.ground = () => ground; rl.setBed(bed);
      const [ix, iz] = tile.split('_').map(Number), T = index.tile;
      let guard = 0;
      while (!rl.ensure(ix * T + 100, iz * T + 100, ix * T + T - 100, iz * T + T - 100) && guard++ < 400) await new Promise((r) => setTimeout(r, 5));
      ok(guard < 400 && rl.bedLines > 0, `${name}: tile ${tile}, ${rl.bedLines} lines, ${bed.pieces} segments in the bed`);
      const file = rd(`r_${tile}.json`) as RoadLineFile, pf = rd(`prof/z_${tile}.json`) as ProfFile;
      let n = 0, good = 0, worst = 0;
      file.lines.forEach((l, k) => {
        const hn = index.highway?.[l.h ?? -1];
        if (hn !== 'motorway' && hn !== 'trunk' && hn !== 'primary') return;
        if (l.b) return; // bridge / flyover pieces cross other roads at a different height: not a bed point
        let x = l.p[0], z = l.p[1], y = pf.z[k][0];
        for (let i = 0; i < l.p.length / 2; i++) {
          if (i > 0) { x += l.p[i * 2]; z += l.p[i * 2 + 1]; y += pf.z[k][i]; }
          if (i % 3) continue;
          const cr = y * pf.u;
          ground = cr - 2; const d1 = Math.abs(bed.apply(x, z, ground) - cr);
          ground = cr + 2; const d2 = Math.abs(bed.apply(x, z, ground) - cr);
          n++; worst = Math.max(worst, d1, d2); if (d1 < 0.35 && d2 < 0.35) good++;
        }
      });
      if (n > 0) ok(good / n > 0.97, `${name}: highway vertices sit at their profile crown, fill and cut (${good} / ${n}, worst ${worst.toFixed(2)} m)`);
      else console.log(`note ${name}: no highway line in this tile`);
    }
  }
}
console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
