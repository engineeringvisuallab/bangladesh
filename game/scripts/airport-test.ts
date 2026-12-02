/**
 * A1 airport test (no browser): public/data/sites/dac_airport.json through world/Sites.ts (pad height, paved grid, meshes, Rapier bodies).
 * Run: npx tsx scripts/airport-test.ts   (needs sites/dac_airport.json from tools/preprocess/make_airport_from_image.py)
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SiteLayer, buildSiteMesh, inPoly, type SiteFile } from '../src/world/Sites';
import { PhysicsWorld } from '../src/physics/PhysicsWorld';
import { FloatingOrigin } from '../src/world/FloatingOrigin';
import { EventBus, type EngineEvents } from '../src/core/EventBus';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const dir = new URL('../public/data/sites/', import.meta.url);
const idx = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')) as { sites: string[] };
ok(idx.sites.includes('dac_airport'), `sites/index.json lists ${idx.sites.join(', ')}`);
const f = JSON.parse(readFileSync(new URL('dac_airport.json', dir), 'utf8')) as SiteFile;
const L = new SiteLayer([f]);
const R = f.runway!;

// runway: length + bearing (real 14/32 is about 3.2 km, heading about 142 deg)
const len = Math.hypot(R.b[0] - R.a[0], R.b[1] - R.a[1]);
const brg = ((Math.atan2(R.b[0] - R.a[0], -(R.b[1] - R.a[1])) * 180) / Math.PI + 360) % 360;
ok(len > 3000 && len < 3300, `runway ${len.toFixed(0)} m (real about 3200 m)`);
ok(Math.abs(brg - 142) < 4, `runway bearing ${brg.toFixed(1)} deg (14/32)`);

// pad: whole runway inside, height = pad y in the middle, fades to 0 outside the blend
const pt = { y: 0, w: 0 };
let allIn = true, allPaved = true, asphalt = 0, n = 0;
for (let s = 0; s <= 1; s += 0.01) {
  const x = R.a[0] + (R.b[0] - R.a[0]) * s, z = R.a[1] + (R.b[1] - R.a[1]) * s;
  if (!L.blocked(x, z)) allIn = false;
  L.pad(x, z, pt); if (pt.w < 0.999) allIn = false;
  const k = f.paved ? (L.paved(x, z) ? 1 : 0) : 0; if (!k) allPaved = false;
  n++; if (L.sites[0].pavedAt(x, z) === 1) asphalt++;
}
ok(allIn, 'the runway centre line is inside the pad, pad weight 1 all along');
ok(allPaved, 'the runway centre line is on paved cells all along');
ok(asphalt / n > 0.8, `${((asphalt / n) * 100).toFixed(0)} % of the runway centre line reads as asphalt`);
const far = { y: 0, w: 0 }; L.pad(R.a[0] - 3000, R.a[1] - 3000, far);
ok(far.w === 0, 'pad weight 0 far from the airport');
// blend: just outside the polygon the weight is between 0 and 1, and it falls with the distance
const P = f.pad.poly; let cx = 0, cz = 0; for (const [x, z] of P) { cx += x; cz += z; } cx /= P.length; cz /= P.length;
let edgeOk = 0, tried = 0, zero = 0;
for (let i = 0; i < P.length; i++) {
  const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], mx = (ax + bx) / 2, mz = (az + bz) / 2;
  const dx = mx - cx, dz = mz - cz, d = Math.hypot(dx, dz), ox = mx + (dx / d) * 20, oz = mz + (dz / d) * 20, fx = mx + (dx / d) * 200, fz = mz + (dz / d) * 200;
  if (inPoly(P, ox, oz) || inPoly(P, fx, fz)) continue;
  tried++;
  const a = { y: 0, w: 0 }, b = { y: 0, w: 0 }; L.pad(ox, oz, a); L.pad(fx, fz, b);
  if (a.w > 0.1 && a.w < 1 && b.w < a.w) edgeOk++;
  if (b.w === 0) zero++;
}
// (a concave corner can bring the 200 m point near another edge of the polygon, so that one need not be 0)
ok(tried > 5 && edgeOk === tried && zero >= tried - 2, `pad blends out over ${f.pad.blend} m on ${tried} edges (weight 0..1 at 20 m out, lower at 200 m out, 0 on ${zero})`);
ok(f.pad.y > 4 && f.pad.y < 15, `pad height ${f.pad.y} m (Dhaka plain)`);

// buildings away from the runway strip, none in the runway
let clash = 0;
const ux = (R.b[0] - R.a[0]) / len, uz = (R.b[1] - R.a[1]) / len;
for (const b of f.buildings) for (const [x, z] of b.p) {
  const s = (x - R.a[0]) * ux + (z - R.a[1]) * uz, o = (x - R.a[0]) * -uz + (z - R.a[1]) * ux;
  if (s > -60 && s < len + 60 && Math.abs(o) < 150) clash++;
}
ok(clash === 0, `no building corner within 150 m of the runway centre line (${f.buildings.length} buildings)`);
for (const b of f.buildings) ok(b.p.every(([x, z]) => L.blocked(x, z)), `${b.kind} (${b.h} m): every corner inside the pad`);

// meshes
const g = buildSiteMesh(f);
const cnt = (nm: string): number => ((g.getObjectByName(nm) as THREE.Mesh).geometry.getAttribute('position').count);
ok(cnt('paved') > 1000 && cnt('paved') < 600_000, `paved mesh ${cnt('paved')} vertices`);
ok(cnt('markings') > 200, `runway markings ${cnt('markings')} vertices`);
ok(cnt('buildings') > 100, `buildings mesh ${cnt('buildings')} vertices`);
ok(Math.abs(g.position.y - f.pad.y) < 1e-6, 'site group sits at the pad height');
const bb = new THREE.Box3().setFromObject(g);
ok(bb.max.y - f.pad.y > 45, `top of the site ${(bb.max.y - f.pad.y).toFixed(1)} m over the pad (control tower ${f.tower?.h} m + mast)`);

// physics: a ball dropped on the terminal 3 roof stays on it, one dropped on the apron rests on nothing from the site (falls past y pad)
const bus = new EventBus<EngineEvents>();
const physics = await PhysicsWorld.create(bus);
const root = new THREE.Group();
const origin = new FloatingOrigin(root, bus);
origin.origin.set(cx, 0, cz);
const sites = new SiteLayer([f]);
sites.update(root, cx, cz, physics, origin);
const site = sites.sites[0];
ok(site.group !== null && root.children.includes(site.group), 'update() adds the site group when the player is near');
ok(site.bodies.length === f.buildings.length + (f.tower ? 1 : 0) + (f.tanks?.length ?? 0), `${site.bodies.length} fixed bodies (buildings + tower + tanks)`);
const t3 = f.buildings.find((b) => b.kind === 'terminal3')!;
let tx = 0, tz = 0; for (const [x, z] of t3.p) { tx += x; tz += z; } tx /= t3.p.length; tz /= t3.p.length;
const RA = physics.RAPIER;
const ball = physics.world.createRigidBody(RA.RigidBodyDesc.dynamic().setTranslation(tx - cx, f.pad.y + t3.h + 4, tz - cz));
physics.world.createCollider(RA.ColliderDesc.ball(0.5), ball);
for (let i = 0; i < 180; i++) physics.step();
ok(Math.abs(ball.translation().y - (f.pad.y + t3.h + 0.5)) < 0.3, `ball on the terminal 3 roof rests at y ${ball.translation().y.toFixed(2)} (roof ${(f.pad.y + t3.h).toFixed(2)})`);
const T = f.tower!;
const b2 = physics.world.createRigidBody(RA.RigidBodyDesc.dynamic().setTranslation(T.x - cx + 30, f.pad.y + 10, T.z - cz).setLinvel(-30, 0, 0));
physics.world.createCollider(RA.ColliderDesc.ball(0.5), b2);
for (let i = 0; i < 90; i++) physics.step();
ok(b2.translation().x > T.x - cx, `a ball thrown at the control tower bounces off it (x ${(b2.translation().x - (T.x - cx)).toFixed(1)} m from the tower axis)`);
// again after a floating-origin shift: bodies move with it
sites.update(root, cx, cz, physics, origin);
ok(sites.sites[0].bodies.length === site.bodies.length, 'update() does not build twice');

console.log(fails ? `\n${fails} FAILED` : '\nALL OK');
process.exit(fails ? 1 : 0);
