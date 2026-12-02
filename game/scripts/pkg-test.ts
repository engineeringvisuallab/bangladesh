/**
 * Union package test (Step SH-2b, no browser): manifest + real empty chunk files, schema checks, streaming into a chunk group,
 * builders per category, LOD gating, dispose, rejected / missing files.
 * Run: npx tsx scripts/pkg-test.ts
 */
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';
import { UnionPackage, validatePkgChunk, type PkgChunk, type PkgRoad, type PkgBuilder } from '../src/world/UnionPackage';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

const dataDir = new URL('../public/data/shimabari/', import.meta.url);
const disk = async (url: string): Promise<unknown | null> => { // the real files, as the browser would fetch them
  const path = new URL(url.replace(/^.*data\/shimabari\//, ''), dataDir);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
};

// ---- the real package (empty chunks)
const real = new UnionPackage();
await real.load('/', disk);
ok(real.ready, 'manifest pkg_index.json loads');
const idx = JSON.parse(readFileSync(new URL('pkg_index.json', dataDir), 'utf8')) as { chunks: number[][] };
ok(idx.chunks.length > 100, `manifest lists ${idx.chunks.length} union chunks`);
let allFine = true;
for (const [cx, cz] of idx.chunks) { const c = await real.get(cx, cz); if (!c) allFine = false; }
ok(allFine, 'every listed chunk file loads and validates');
ok(real.stats.empty === real.stats.loaded && real.stats.rejected === 0, `all ${real.stats.loaded} chunks are empty, none rejected (empty package = fine)`);
const grp = new THREE.Group();
const h = real.attach(idx.chunks[0][0], idx.chunks[0][1], 0, grp, () => true);
await tick();
ok(h !== null && grp.children.length === 0, 'an empty chunk attaches and adds nothing');
h?.dispose();
ok(real.attach(100, 100, 0, grp, () => true) === null, 'a chunk that is not in the manifest -> no fetch, null');

// ---- schema
const good: PkgChunk = { v: 1, cx: 2, cz: -386, r: [{ k: 0, p: [0, 0, 100, 0], w: 14, h: 1.8, e: 1 }], t: [{ k: 0, p: [10, 10], h: 9 }], b: [{ k: 1, p: [0, 0, 5, 0, 5, 5], f: 2, pl: 0 }] };
ok(validatePkgChunk(good, 2, -386).ok, 'good chunk passes');
ok(!validatePkgChunk(good, 3, -386).ok, 'wrong chunk number is rejected');
ok(!validatePkgChunk({ ...good, v: 2 }, 2, -386).ok, 'wrong version is rejected');
ok(!validatePkgChunk({ v: 1, cx: 2, cz: -386, r: [{ k: 9, p: [0, 0, 1, 1] }] }, 2, -386).ok, 'bad class k is rejected');
ok(!validatePkgChunk({ v: 1, cx: 2, cz: -386, r: [{ k: 0, p: [0, 0, 1] }] }, 2, -386).ok, 'odd coordinate list is rejected');
ok(!validatePkgChunk({ v: 1, cx: 2, cz: -386, r: [{ k: 0, p: [0, 0] }] }, 2, -386).ok, 'a road with one point is rejected');
ok(!validatePkgChunk({ v: 1, cx: 2, cz: -386, b: [{ k: 1, p: [0, 0, 1, 1] }] }, 2, -386).ok, 'a footprint with two points is rejected');
ok(!validatePkgChunk({ v: 1, cx: 2, cz: -386, t: [{ k: 0, p: [NaN, 0] }] }, 2, -386).ok, 'NaN coordinate is rejected');
ok(validatePkgChunk({ v: 1, cx: 2, cz: -386, w: [{ k: 0, line: 1, p: [0, 0, 5, 5], w: 8 }] }, 2, -386).ok, 'a water centre line with 2 points passes');

// ---- streaming into a chunk group with builders
const files: Record<string, unknown> = {
  'data/shimabari/pkg_index.json': { v: 1, chunk: 500, cats: 'r,w,b,t,f', chunks: [[2, -386, 1, 0, 1, 1, 0], [3, -386, 0, 0, 0, 0, 0], [4, -386, 1, 0, 0, 0, 0]] },
  'data/shimabari/pkg/p_2_-386.json': good,
  'data/shimabari/pkg/p_3_-386.json': { v: 1, cx: 3, cz: -386 },
  'data/shimabari/pkg/p_4_-386.json': { v: 1, cx: 4, cz: -386, r: [{ k: 77, p: [0, 0, 1, 1] }] }, // rejected
};
let fetches = 0;
const mem = async (url: string): Promise<unknown | null> => { fetches++; await tick(); const k = Object.keys(files).find((n) => url.endsWith(n)); return k ? files[k] : null; };
const pkg = new UnionPackage();
await pkg.load('/', mem);
const seen: string[] = [];
const roadB: PkgBuilder<PkgRoad> = {
  cat: 'r', maxLod: 1,
  build: (fs, ctx) => { seen.push(`r:${fs.length}@${ctx.cx},${ctx.cz} o=${ctx.ox},${ctx.oz}`); const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)); const g = new THREE.Group(); g.add(m); return g; },
};
pkg.register(roadB);
pkg.register<{ k: number }>({ cat: 'b', maxLod: 0, build: (fs) => { seen.push(`b:${fs.length}`); return new THREE.Group(); } });
const g2 = new THREE.Group();
const hh = pkg.attach(2, -386, 0, g2, () => true);
await tick(); await tick();
ok(g2.children.length === 2 && g2.children.map((c) => c.name).join() === 'pkg-r,pkg-b', 'builders r + b ran at LOD 0, objects added to the chunk group');
ok(seen[0] === 'r:1@2,-386 o=1000,-193000', 'builder gets the features and the chunk origin');
const geo = (g2.children[0].children[0] as THREE.Mesh).geometry;
let disposed = false; geo.addEventListener('dispose', () => { disposed = true; });
hh?.dispose();
ok(g2.children.length === 0 && disposed, 'dispose removes the objects and frees their geometry');
const g3 = new THREE.Group();
pkg.attach(2, -386, 1, g3, () => true); await tick(); await tick();
ok(g3.children.length === 1 && g3.children[0].name === 'pkg-r', 'LOD 1: only the road builder (b has maxLod 0)');
const g4 = new THREE.Group();
pkg.attach(2, -386, 3, g4, () => true); await tick(); await tick();
ok(g4.children.length === 0, 'LOD 3: no builder runs');
const f0 = fetches;
const g5 = new THREE.Group();
pkg.attach(2, -386, 0, g5, () => true); await tick();
ok(fetches === f0 && g5.children.length === 2, 'second attach of the same chunk uses the cache (no new fetch)');
const g6 = new THREE.Group();
pkg.attach(2, -386, 0, g6, () => false); await tick(); await tick();
ok(g6.children.length === 0, 'chunk gone before the data arrived -> nothing added');
const g7 = new THREE.Group();
const h7 = pkg.attach(2, -386, 0, g7, () => true); h7?.dispose(); await tick(); await tick();
ok(g7.children.length === 0, 'disposed before the data arrived -> nothing added');
const g8 = new THREE.Group();
pkg.attach(4, -386, 0, g8, () => true); await tick(); await tick();
ok(g8.children.length === 0 && pkg.stats.rejected === 1, 'a bad chunk file is rejected, the game goes on');
ok((await pkg.get(3, -386)) !== null, 'an empty chunk file is fine');

console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
