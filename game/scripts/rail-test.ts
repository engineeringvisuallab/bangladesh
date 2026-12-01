import * as THREE from 'three';
import { readFileSync } from 'fs';
import { RailLines } from '../src/rail/RailLines';
import { Config } from '../src/core/Config';
const f = JSON.parse(readFileSync('/tmp/Bangladesh_full/game/public/data/bd_railways.json', 'utf8'));
const r = new RailLines(f, Config.railways); r.attachTerrain(() => 2);
console.log('segments', r.segmentCount, 'stations', r.stationCount);
const root = new THREE.Group();
// walk along the Dhaka-ish area: find a station and stand there
const s = f.stations.find((x: any) => x.n >= 0) ?? f.stations[0];
const t0 = Date.now(); r.update(s.x, s.z, root); for (let i = 0; i < 30; i++) r.update(s.x, s.z, root);
console.log('cells', r.loadedCells, 'ms', Date.now() - t0, 'children', root.children.length);
console.log('nearest at station', r.nearest(s.x, s.z, 400));
let tri = 0; root.traverse((o: any) => { if (o.geometry?.index) tri += o.geometry.index.count / 3; }); console.log('triangles', tri);
r.update(s.x + 60000, s.z, root); for (let i = 0; i < 5; i++) r.update(s.x + 60000, s.z, root); console.log('after moving far: cells', r.loadedCells);
