import { readFileSync } from 'node:fs';
import { RailNet, pointAt } from '../src/trains/TrainPath';
import type { RailFile } from '../src/rail/RailLines';

const f = JSON.parse(readFileSync(new URL('../public/data/bd_railways.json', import.meta.url), 'utf8')) as RailFile;
const net = new RailNet(f);
let ok = 0, long = 0, maxLen = 0, sharp = 0;
const tmp = { x: 0, z: 0 };
for (let n = 0; n < 200; n++) {
  const l = Math.floor(Math.random() * net.lines.length), i = Math.floor(Math.random() * net.lines[l].xs.length);
  const { path, at } = net.buildPath(l, i, 6000);
  ok++;
  if (path.len > 450) long++;
  maxLen = Math.max(maxLen, path.len);
  pointAt(path, at, tmp);
  if (Math.hypot(tmp.x - net.lines[l].xs[i], tmp.z - net.lines[l].zs[i]) > 0.5) throw new Error('start point mismatch');
  for (let k = 2; k < path.xs.length; k++) {
    const ax = path.xs[k - 1] - path.xs[k - 2], az = path.zs[k - 1] - path.zs[k - 2], bx = path.xs[k] - path.xs[k - 1], bz = path.zs[k] - path.zs[k - 1];
    if ((ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1) < 0) sharp++;
  }
}
console.log(`lines ${net.lines.length}; paths ${ok}; long enough for the train ${long}; longest ${maxLen.toFixed(0)} m; sharp reversals ${sharp}`);
