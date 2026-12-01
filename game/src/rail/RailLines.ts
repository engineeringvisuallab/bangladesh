import * as THREE from 'three';

/**
 * REAL RAILWAYS (Step R1, prototype). From public/data/bd_railways.json (made by tools/preprocess/make_bd_railways.py from the HOT/OSM railways GeoJSON).
 * File: { gauges: [{name, mm, tracks}], names: string[], lines: [{ g: gauge index, e: 1 = gauge ESTIMATED, v: OSM layer, n: name idx, p: [x0, z0, dx1, dz1, ...] }],
 *         stations: [{ x, z, n, w, d, a }] } in game metres.
 *
 * R1 = FLAT: the track is a ribbon laid on the ground (terrain unchanged, no embankment, cutting, bridge or tunnel yet; over a river it rides at the water level).
 * The ribbon texture shows ballast, sleepers and the rails at the right spacing for the gauge (metre 1000 mm, broad 1676 mm, dual = 3 rails).
 * Stations are a PROTOTYPE (platform + small building at the OSM position, turned along the nearest track); real station models replace them later.
 * The OSM data has NO gauge tag: the gauge of each line is an estimate (see make_bd_railways.py / data/railways/gauge_rules.json).
 *
 * Streaming: the whole file (0.3 MB) is read once; meshes are built per 1000 m cell near the player and disposed when the player is far away.
 */
export interface RailFile {
  gauges: { name: string; mm: number; tracks: number }[]; names: string[];
  lines: { g: number; e?: number; v?: number; n?: number; p: number[] }[];
  stations: { x: number; z: number; n: number; w: number; d: number; a: number }[];
}

export interface RailOptions {
  enabled: boolean;
  /** Height of the ribbon above the ground (m). */
  lift: number;
  /** Cells (m) are built when the player is closer than `loadRadius` and disposed beyond `unloadRadius`. */
  cell: number; loadRadius: number; unloadRadius: number;
  /** Maximum ribbon piece length (m): the ribbon follows the ground in pieces this long. */
  step: number;
  /** Ribbon width (m) for metre, broad, dual gauge. */
  width: [number, number, number];
  /** Cells built per frame. */
  perFrame: number;
  stations: boolean;
}

interface Seg { ax: number; az: number; bx: number; bz: number; g: number; line: number }
interface Cell { group: THREE.Group; geos: THREE.BufferGeometry[] }

const TEX_PERIOD = 2.4; // m of track per texture repeat (one sleeper)
const rails = (g: number): number[] => g === 0 ? [-0.5, 0.5] : g === 1 ? [-0.838, 0.838] : [-0.838, 0.162, 0.838]; // rail centres across the track (m): dual = broad rails + one shared metre rail

function trackTexture(g: number, width: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 128, H = 64, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  if (!x) return null;
  x.fillStyle = '#6b665e'; x.fillRect(0, 0, W, H);                 // ballast
  for (let i = 0; i < 260; i++) { x.fillStyle = Math.random() < 0.5 ? '#7d786f' : '#575249'; x.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  x.fillStyle = '#3b2f26';                                         // sleeper (across the track)
  x.fillRect(W * 0.07, H * 0.34, W * 0.86, H * 0.32);
  for (const r of rails(g)) {                                      // rails run along the ribbon (vertical in the texture)
    const px = (r / width + 0.5) * W;
    x.fillStyle = '#25272b'; x.fillRect(px - 2.6, 0, 5.2, H);
    x.fillStyle = '#b7bcc4'; x.fillRect(px - 1.2, 0, 2.4, H);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class RailLines {
  readonly gauges: RailFile['gauges'];
  readonly names: string[];
  readonly file: RailFile;
  private segs: Seg[] = [];
  private cellSegs = new Map<string, number[]>();
  private cellStations = new Map<string, number[]>();
  private stationAngle: number[] = [];
  private cells = new Map<string, Cell>();
  private mats: THREE.Material[] = [];
  private stationMats: { floor: THREE.Material; wall: THREE.Material; roof: THREE.Material } | null = null;
  private groundAt: (x: number, z: number) => number = () => 0;
  private lastX = 1e12; private lastZ = 1e12;

  constructor(f: RailFile, private opt: RailOptions) {
    this.file = f; this.gauges = f.gauges; this.names = f.names;
    const C = opt.cell;
    f.lines.forEach((l, li) => {
      let x = l.p[0], z = l.p[1];
      for (let i = 2; i + 1 < l.p.length; i += 2) {
        const nx = x + l.p[i], nz = z + l.p[i + 1];
        const len = Math.hypot(nx - x, nz - z);
        const pieces = Math.max(1, Math.ceil(len / opt.step));
        for (let k = 0; k < pieces; k++) { // long straight pieces are cut so the ribbon follows the ground
          const s: Seg = { ax: x + (nx - x) * k / pieces, az: z + (nz - z) * k / pieces, bx: x + (nx - x) * (k + 1) / pieces, bz: z + (nz - z) * (k + 1) / pieces, g: l.g, line: li };
          const key = `${Math.floor((s.ax + s.bx) / 2 / C)}_${Math.floor((s.az + s.bz) / 2 / C)}`;
          const si = this.segs.push(s) - 1;
          const a = this.cellSegs.get(key); if (a) a.push(si); else this.cellSegs.set(key, [si]);
        }
        x = nx; z = nz;
      }
    });
    f.stations.forEach((s, i) => {
      const key = `${Math.floor(s.x / C)}_${Math.floor(s.z / C)}`;
      const a = this.cellStations.get(key); if (a) a.push(i); else this.cellStations.set(key, [i]);
      this.stationAngle.push(this.nearestAngle(s.x, s.z));
    });
  }

  get segmentCount(): number { return this.segs.length; }
  get stationCount(): number { return this.file.stations.length; }
  get loadedCells(): number { return this.cells.size; }

  /** Ground height (m) the ribbon rides on; the WorldManager gives terrain height, raised to the water level over rivers. */
  attachTerrain(groundAt: (x: number, z: number) => number): void { this.groundAt = groundAt; }

  /** Direction (radians, along the track) of the nearest track piece within 400 m, else 0. */
  private nearestAngle(x: number, z: number): number {
    let best = 400, ang = 0;
    const C = this.opt.cell, cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) for (const si of this.cellSegs.get(`${ix}_${iz}`) ?? []) {
      const s = this.segs[si], dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
      if (d < best) { best = d; ang = Math.atan2(dz, dx); }
    }
    return ang;
  }

  private material(g: number): THREE.Material {
    if (!this.mats[g]) {
      const w = this.opt.width[g] ?? this.opt.width[0];
      const tex = trackTexture(g, w);
      this.mats[g] = new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : 0x6b665e, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      if (tex) (this.mats[g] as THREE.MeshStandardMaterial).map = tex;
    }
    return this.mats[g];
  }

  private buildCell(key: string): Cell {
    const group = new THREE.Group(), geos: THREE.BufferGeometry[] = [];
    group.name = `Rail_${key}`;
    // 1. track ribbon, one mesh per gauge
    const byGauge: number[][] = [[], [], []];
    for (const si of this.cellSegs.get(key) ?? []) byGauge[this.segs[si].g]?.push(si);
    const lift = this.opt.lift;
    byGauge.forEach((list, g) => {
      if (!list.length) return;
      const hw = (this.opt.width[g] ?? this.opt.width[0]) / 2;
      const pos = new Float32Array(list.length * 4 * 3), uv = new Float32Array(list.length * 4 * 2), idx: number[] = [];
      let acc = 0, v = 0;
      list.forEach((si, i) => {
        const s = this.segs[si], dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz) || 1e-6;
        const nx = -dz / len * hw, nz = dx / len * hw;
        const ya = this.groundAt(s.ax, s.az) + lift, yb = this.groundAt(s.bx, s.bz) + lift;
        const o = i * 12;
        pos.set([s.ax + nx, ya, s.az + nz, s.ax - nx, ya, s.az - nz, s.bx + nx, yb, s.bz + nz, s.bx - nx, yb, s.bz - nz], o);
        const v0 = acc / TEX_PERIOD; acc += len; const v1 = acc / TEX_PERIOD; void v;
        uv.set([0, v0, 1, v0, 0, v1, 1, v1], i * 8);
        const b = i * 4;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx); geo.computeVertexNormals();
      for (let i = 1; i < geo.attributes.normal.array.length; i += 3) (geo.attributes.normal.array as Float32Array)[i] = Math.abs((geo.attributes.normal.array as Float32Array)[i]); // face up whatever the winding
      const m = new THREE.Mesh(geo, this.material(g));
      m.frustumCulled = true; m.receiveShadow = true; m.name = 'RailTrack';
      group.add(m); geos.push(geo);
    });
    // 2. prototype stations: platform + building + roof, turned along the nearest track
    if (this.opt.stations) {
      const st = this.cellStations.get(key) ?? [];
      if (st.length) {
        if (!this.stationMats) this.stationMats = {
          floor: new THREE.MeshStandardMaterial({ color: 0xb9b6ad, roughness: 0.9 }),
          wall: new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.85 }),
          roof: new THREE.MeshStandardMaterial({ color: 0x9a3b32, roughness: 0.8 }),
        };
        const M = this.stationMats;
        for (const i of st) {
          const s = this.file.stations[i], ang = this.stationAngle[i];
          const len = Math.max(50, Math.min(140, s.a ? Math.max(s.w, s.d) : 70));
          const y = this.groundAt(s.x, s.z);
          const g = new THREE.Group();
          g.position.set(s.x, y, s.z); g.rotation.y = -ang; g.name = `Station_${this.names[s.n] ?? i}`;
          const plat = new THREE.Mesh(new THREE.BoxGeometry(len, 1.0, 5), M.floor); plat.position.set(0, 0.5, 6.5);
          const bld = new THREE.Mesh(new THREE.BoxGeometry(Math.min(24, len * 0.4), 5, 8), M.wall); bld.position.set(0, 2.5, 13.5);
          const roof = new THREE.Mesh(new THREE.BoxGeometry(Math.min(26, len * 0.4 + 2), 0.6, 10), M.roof); roof.position.set(0, 5.3, 13.5);
          const shelter = new THREE.Mesh(new THREE.BoxGeometry(len * 0.6, 0.35, 4), M.roof); shelter.position.set(0, 3.6, 6.5);
          for (const m of [plat, bld, roof, shelter]) { m.castShadow = true; m.receiveShadow = true; g.add(m); geos.push(m.geometry); }
          group.add(g);
        }
      }
    }
    return { group, geos };
  }

  /** Call every frame with the player position (true world metres) and the world root (meshes use true world coordinates). */
  update(px: number, pz: number, root: THREE.Object3D): void {
    if (!this.opt.enabled) return;
    const C = this.opt.cell, R = this.opt.loadRadius;
    let built = 0;
    if (Math.hypot(px - this.lastX, pz - this.lastZ) >= 50 || this.cells.size === 0) {
      this.lastX = px; this.lastZ = pz;
      for (const [k, c] of this.cells) { // far cells: dispose
        const [ix, iz] = k.split('_').map(Number);
        const cx = (ix + 0.5) * C, cz = (iz + 0.5) * C;
        if (Math.hypot(cx - px, cz - pz) > this.opt.unloadRadius + C * 0.71) { root.remove(c.group); for (const g of c.geos) g.dispose(); this.cells.delete(k); }
      }
    }
    const x0 = Math.floor((px - R) / C), x1 = Math.floor((px + R) / C), z0 = Math.floor((pz - R) / C), z1 = Math.floor((pz + R) / C);
    for (let ix = x0; ix <= x1 && built < this.opt.perFrame; ix++) for (let iz = z0; iz <= z1 && built < this.opt.perFrame; iz++) {
      const k = `${ix}_${iz}`;
      if (this.cells.has(k) || (!this.cellSegs.has(k) && !this.cellStations.has(k))) continue;
      if (Math.hypot((ix + 0.5) * C - px, (iz + 0.5) * C - pz) > R + C * 0.71) continue;
      const cell = this.buildCell(k);
      root.add(cell.group); this.cells.set(k, cell); built++;
    }
  }

  private bboxes: Float64Array | null = null;

  /** MINIMAP: calls `cb(gauge, pts)` for every rail line that touches the rectangle; `pts` = absolute [x0, z0, x1, z1, ...] game metres. */
  forEachLineIn(x0: number, z0: number, x1: number, z1: number, cb: (gauge: number, pts: number[]) => void): void {
    const L = this.file.lines;
    if (!this.bboxes) {
      const b = new Float64Array(L.length * 4);
      L.forEach((l, i) => {
        let x = l.p[0], z = l.p[1], a = x, c = z, d = x, e = z;
        for (let k = 2; k + 1 < l.p.length; k += 2) { x += l.p[k]; z += l.p[k + 1]; if (x < a) a = x; if (x > d) d = x; if (z < c) c = z; if (z > e) e = z; }
        b.set([a, c, d, e], i * 4);
      });
      this.bboxes = b;
    }
    const b = this.bboxes;
    for (let i = 0; i < L.length; i++) {
      if (b[i * 4 + 2] < x0 || b[i * 4] > x1 || b[i * 4 + 3] < z0 || b[i * 4 + 1] > z1) continue;
      const p = L[i].p, pts = [p[0], p[1]];
      let x = p[0], z = p[1];
      for (let k = 2; k + 1 < p.length; k += 2) { x += p[k]; z += p[k + 1]; pts.push(x, z); }
      cb(L[i].g, pts);
    }
  }

  /** MINIMAP: calls `cb(x, z)` for every station inside the rectangle. */
  forEachStationIn(x0: number, z0: number, x1: number, z1: number, cb: (x: number, z: number) => void): void {
    for (const s of this.file.stations) if (s.x >= x0 && s.x <= x1 && s.z >= z0 && s.z <= z1) cb(s.x, s.z);
  }

  /** Nearest track within `maxDist` m: gauge name, whether the gauge is estimated, line name, distance. */
  nearest(x: number, z: number, maxDist = 30): { gauge: string; estimated: boolean; name: string; dist: number } | null {
    let best = maxDist, bi = -1;
    const C = this.opt.cell, cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) for (const si of this.cellSegs.get(`${ix}_${iz}`) ?? []) {
      const s = this.segs[si], dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
      if (d < best) { best = d; bi = si; }
    }
    if (bi < 0) return null;
    const l = this.file.lines[this.segs[bi].line];
    return { gauge: this.gauges[l.g]?.name ?? 'Railway', estimated: !!l.e, name: (l.n !== undefined && l.n >= 0 ? this.names[l.n] : '') || 'Railway', dist: best };
  }

  dispose(root: THREE.Object3D): void {
    for (const c of this.cells.values()) { root.remove(c.group); for (const g of c.geos) g.dispose(); }
    this.cells.clear();
  }
}

let current: RailLines | null = null;
export function setBdRailLines(r: RailLines | null): void { current = r; }
export function getBdRailLines(): RailLines | null { return current; }
