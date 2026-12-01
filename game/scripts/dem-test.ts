/**
 * Real elevation test (no browser): decodes public/data/bd_dem.bin and checks the terrain at known places.
 * Run: npx tsx scripts/dem-test.ts
 */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { BdMap, type BdMeta } from '../src/terrain/BdMap';
import { BdDem, decodeDem } from '../src/terrain/BdDem';
import { BdTerrain } from '../src/terrain/BdTerrain';
import { Config } from '../src/core/Config';

const dir = new URL('../public/data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('bd_meta.json', dir), 'utf8')) as BdMeta;
const map = new BdMap(meta, PNG.sync.read(readFileSync(new URL('bd_a.png', dir))).data, PNG.sync.read(readFileSync(new URL('bd_b.png', dir))).data);
let fail = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { fail++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
check(!!meta.dem, 'bd_meta.json describes the DEM');
const info = meta.dem!;
map.dem = new BdDem(info, decodeDem(new Uint8Array(inflateSync(readFileSync(new URL(info.file, dir)))), info.cols, info.rows), meta.x0, meta.z0);
const T = new BdTerrain(map);
const s = T.makeSample();
const at = (x: number, z: number): number => { T.sample(x, z, s); return s.h; };

// game coordinates (x east, z south, m) of known places (UTM 46N minus the Khulna origin)
const places: [string, number, number, number, number][] = [
  ['Khulna', -47, 10, 2, 9], ['Dhaka', 91034, -106065, 5, 16],
];
for (const [name, x, z, lo, hi] of places) { const h = at(x, z); check(h >= lo && h <= hi, `${name} ${h.toFixed(1)} m (expected ${lo}..${hi})`); }

// Saka Haphong (the highest peak of Bangladesh, ~1050 m) must be there, from the highest DEM value in the south-east hills
let top = 0;
for (let x = 300000; x < 330000; x += 125) for (let z = 105000; z < 135000; z += 125) top = Math.max(top, map.dem.height(x, z));
check(top > 850 && top < 1300, `highest point of the south-east hills ${top.toFixed(0)} m (real ~1050 m)`);

// smooth ground: no steps on a 20 km line over the plain
let step = 0, prev = at(91034, -106065), nan = 0;
for (let i = 1; i <= 4000; i++) { const h = at(91034 + i * 5, -106065); if (!Number.isFinite(h)) nan++; step = Math.max(step, Math.abs(h - prev)); prev = h; }
check(nan === 0 && step < 1, `plain line: max step ${step.toFixed(2)} m per 5 m, no NaN`);

// dry land: almost no tidal-flat puddles; rivers sit at the valley floor (the DEM at a river sample is a few m above the water: 99 % within riverMaxDrop + 6 m)
let n = 0, low = 0, wetLand = 0;
const drops: number[] = [];
let seed = 12345; const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
for (let i = 0; i < 600000; i++) {
  const x = meta.x0 + rnd() * meta.cols * meta.cell, z = meta.z0 + rnd() * meta.rows * meta.cell;
  if (map.land(x, z) < 0.95) continue;
  if (map.river(x, z) > 0.7) { T.sample(x, z, s); if (!Number.isNaN(s.water)) drops.push(map.dem.height(x, z) - s.water); continue; }
  if (map.river(x, z) > 0.03) continue;
  T.sample(x, z, s); n++;
  if (s.h < 0.9) low++;
  if (!Number.isNaN(s.water)) wetLand++;
}
check(n > 1000 && low / n < 0.03, `${(100 * low / n).toFixed(1)} % of the dry land is below 0.9 m (< 3 %)`);
check(wetLand === 0, `no puddles on dry land (${wetLand})`);
drops.sort((a, b) => a - b);
const p99 = drops.length ? drops[Math.floor(drops.length * 0.99)] : 99;
check(drops.length > 100 && p99 <= Config.terrain.dem.riverMaxDrop + 6, `rivers: ${drops.length} samples, 99 % have the DEM at most ${p99.toFixed(1)} m above the water`);

console.log(fail ? `${fail} FAILED` : 'ALL OK');
process.exit(fail ? 1 : 0);
