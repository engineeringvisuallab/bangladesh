import './dom-stub';
import { BUILDING_MODELS } from '../src/buildings/models/registry';
let ok = 0; const bad: string[] = []; let widest = 0, deepest = 0, tall = 0;
for (const m of BUILDING_MODELS) {
  try {
    const b = m.build(1);
    ok++; widest = Math.max(widest, b.width); deepest = Math.max(deepest, b.depth); tall = Math.max(tall, b.height);
    if (b.width > 90 || b.depth > 90) console.log('LARGE', m.id, b.width.toFixed(0), b.depth.toFixed(0));
    b.dispose();
  } catch (e) { bad.push(`${m.id}: ${(e as Error).message}`); }
}
console.log(`models ${BUILDING_MODELS.length}, built ${ok}, failed ${bad.length}; widest ${widest.toFixed(0)} m, deepest ${deepest.toFixed(0)} m, tallest ${tall.toFixed(0)} m`);
for (const b of bad) console.log('FAIL', b);
