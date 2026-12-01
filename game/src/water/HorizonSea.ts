import * as THREE from 'three';
import { Config } from '../core/Config';
import type { BdMap } from '../terrain/BdMap';
import type { WaterMaterial } from './WaterMaterial';

/**
 * HORIZON SEA (Step T2). Flat sea at y = 0 for the whole Bay of Bengal beyond the loaded chunks (the chunks only reach 1 km), so the sea
 * does not stop where the terrain stops. Built once from the map's sea mask (`BdMap.seaCoast`, nearest pixel):
 *   - the grid is `cell` m (500 m, like the chunks); a cell is drawn if ANY of its 5 sample points (corners + centre) is open sea.
 *     Over-covering the land by up to a cell is harmless: real ground (y >= 1.2 m) hides it, and far away there is only the fake far-ground plane;
 *   - within `nearCoastM` of the coast every cell is its own quad and the water depth (colour / alpha) fades to 0 at the shore;
 *   - farther out up to `maxRun` cells in a row are merged into one quad (deep water, constant depth);
 *   - the grid reaches `margin` m beyond the map raster (the sea goes on beyond the map edge where the edge pixel is sea).
 * The mesh has a HOLE round the player (shader discard < holeR, alpha fades in up to fadeR) where the chunks draw the real water; it shares the
 * water shader (a copy of the material with the hole code and the same uniform objects), so it matches the near sea.
 * Not geography: the sea / land shape is the BD_Map coast; the open sea beyond the raster edge is an extension of the edge pixels.
 */
export interface HorizonStats { quads: number; nearQuads: number; mergedQuads: number; cells: number; cellsSea: number; x0: number; z0: number; x1: number; z1: number }

const HOLE_UNIFORMS = 'uniform vec2 uHoleC;\nuniform float uHoleR;\nuniform float uFadeR;\n';

/** The water fragment shader with a hole round uHoleC (absolute world x, z). Throws if the water shader changed so much that the patch no longer fits. */
export function holeFragment(src: string): string {
  const checks = ['uniform float uTime;', 'void main() {', 'gl_FragColor = vec4(col, alpha);', 'gl_FragColor = vec4(colU, mix(0.9, 1.0, F));'];
  for (const c of checks) if (!src.includes(c)) throw new Error('HorizonSea: water fragment shader changed, patch not found: ' + c);
  return src
    .replace('uniform float uTime;', 'uniform float uTime;\n' + HOLE_UNIFORMS)
    .replace('void main() {', 'void main() {\n  float hrD = length(vAbs - uHoleC);\n  if (hrD < uHoleR) discard;\n  float hrF = smoothstep(uHoleR, uFadeR, hrD);')
    .replace('gl_FragColor = vec4(col, alpha);', 'gl_FragColor = vec4(col, alpha * hrF);')
    .replace('gl_FragColor = vec4(colU, mix(0.9, 1.0, F));', 'gl_FragColor = vec4(colU, mix(0.9, 1.0, F) * hrF);');
}

export class HorizonSea {
  readonly mesh: THREE.Mesh;
  readonly stats: HorizonStats;
  private readonly mat: THREE.ShaderMaterial;
  private readonly holeC = { value: new THREE.Vector2(1e9, 1e9) };
  private readonly holeR = { value: Config.horizonSea.holeR };
  private readonly fadeR = { value: Config.horizonSea.fadeR };

  constructor(water: WaterMaterial, map: BdMap) {
    const H = Config.horizonSea;
    const base = water.material;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: base.vertexShader,
      fragmentShader: holeFragment(base.fragmentShader),
      uniforms: { ...base.uniforms, uHoleC: this.holeC, uHoleR: this.holeR, uFadeR: this.fadeR }, // same uniform objects: the sky / time / waves reach this copy too
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    const { geometry, stats, ox, oz } = HorizonSea.build(map, H);
    this.stats = stats;
    this.mesh = new THREE.Mesh(geometry, this.mat);
    this.mesh.position.set(ox, 0, oz);
    this.mesh.name = 'HorizonSea';
    this.mesh.renderOrder = -1; // before the chunk water (it is behind it where both are drawn: the fade ring)
    this.mesh.frustumCulled = false;
  }

  /** Builds the sea mesh. Vertices are relative to the grid corner (ox, oz) = the mesh position (smaller numbers). Pure function of the map: also used by the test. */
  static build(map: BdMap, H: { cell: number; nearCoastM: number; maxRun: number; margin: number }): { geometry: THREE.BufferGeometry; stats: HorizonStats; ox: number; oz: number } {
    const C = H.cell, m = map.meta;
    const gx0 = Math.floor((m.x0 - H.margin) / C) * C, gz0 = Math.floor((m.z0 - H.margin) / C) * C;
    const nx = Math.ceil((m.x0 + m.cols * m.cell + H.margin - gx0) / C), nz = Math.ceil((m.z0 + m.rows * m.cell + H.margin - gz0) / C);
    // lattice samples: coast distance (m) of open sea, -1 = land (Int16: the coast distance saturates at ~12.7 km)
    const W = nx + 1;
    const lat = new Int16Array(W * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) lat[j * W + i] = map.seaCoast(gx0 + i * C, gz0 + j * C);

    const pos: number[] = [], dep: number[] = [];
    let nearQuads = 0, mergedQuads = 0, cellsSea = 0;
    const quad = (x0: number, z0: number, x1: number, z1: number, d00: number, d10: number, d01: number, d11: number): void => {
      pos.push(x0, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1);
      dep.push(d00, d10, d01, d11);
    };
    const depthAt = (c: number): number => (c < 0 ? 0 : Math.min(60, 0.6 + c * 0.0035));
    const half = C / 2;
    for (let j = 0; j < nz; j++) {
      let runStart = -1;
      const flush = (iEnd: number): void => {
        if (runStart < 0) return;
        quad(runStart * C, j * C, iEnd * C, (j + 1) * C, 60, 60, 60, 60);
        mergedQuads++;
        runStart = -1;
      };
      for (let i = 0; i < nx; i++) {
        const a = lat[j * W + i], b = lat[j * W + i + 1], c = lat[(j + 1) * W + i], d = lat[(j + 1) * W + i + 1];
        const e = map.seaCoast(gx0 + i * C + half, gz0 + j * C + half);
        const anySea = a >= 0 || b >= 0 || c >= 0 || d >= 0 || e >= 0;
        if (!anySea) { flush(i); continue; }
        cellsSea++;
        const allSea = a >= 0 && b >= 0 && c >= 0 && d >= 0 && e >= 0;
        const far = allSea && a >= H.nearCoastM && b >= H.nearCoastM && c >= H.nearCoastM && d >= H.nearCoastM && e >= H.nearCoastM;
        if (far) {
          if (runStart < 0) runStart = i;
          if (i + 1 - runStart >= H.maxRun) flush(i + 1);
        } else {
          flush(i);
          quad(i * C, j * C, (i + 1) * C, (j + 1) * C, depthAt(a), depthAt(b), depthAt(c), depthAt(d));
          nearQuads++;
        }
      }
      flush(nx);
    }
    const n = pos.length / 3, quads = n / 4;
    const idx = new Uint32Array(quads * 6);
    for (let q = 0; q < quads; q++) {
      const v = q * 4, o = q * 6;
      idx[o] = v; idx[o + 1] = v + 2; idx[o + 2] = v + 1; idx[o + 3] = v + 1; idx[o + 4] = v + 2; idx[o + 5] = v + 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nor = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) nor[i * 3 + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
    g.setAttribute('aFlow', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('aStep', new THREE.BufferAttribute(new Float32Array(n).fill(100000), 1)); // flat mesh: the waves only shape the shading here
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return { geometry: g, ox: gx0, oz: gz0, stats: { quads, nearQuads, mergedQuads, cells: nx * nz, cellsSea, x0: gx0, z0: gz0, x1: gx0 + nx * C, z1: gz0 + nz * C } };
  }

  /** Every frame: the player's absolute world position (the hole follows). */
  update(px: number, pz: number): void {
    this.holeC.value.set(px, pz);
  }

  /** Hole centre (test). */
  get hole(): { x: number; z: number; r: number; fade: number } {
    return { x: this.holeC.value.x, z: this.holeC.value.y, r: this.holeR.value, fade: this.fadeR.value };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
