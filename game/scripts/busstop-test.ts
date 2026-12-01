import * as THREE from 'three';
import { readFileSync } from 'fs';
import { BusStops } from '../src/roads/BusStops';
import { Config } from '../src/core/Config';
const f = JSON.parse(readFileSync(new URL('../public/data/bd_busstops.json', import.meta.url), 'utf8'));
const b = new BusStops(f, Config.busStops); b.attachTerrain(() => 2);
console.log('bus stops', b.count);
const root = new THREE.Group(), x = f.stops[0], z = f.stops[1];
for (let i = 0; i < 20; i++) b.update(x, z, root);
let inst = 0; root.traverse((o: any) => { if (o.isInstancedMesh) inst = Math.max(inst, o.count); });
console.log('cells', b.loadedCells, 'max instances per mesh', inst, 'nearest', b.nearest(x, z, 5));
for (let i = 0; i < 5; i++) b.update(x + 80000, z, root);
console.log('after moving far: cells', b.loadedCells);
if (b.loadedCells !== 0 || inst < 1) { console.log('FAIL'); process.exit(1); }
console.log('ok');
