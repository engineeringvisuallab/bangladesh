import * as THREE from 'three';
import { Config } from '../core/Config';
import { Q } from '../core/Quality';

/**
 * SHIMABARI SATELLITE GROUND (Step SH-2a).
 * The union is covered by 155 satellite tiles (public/data/shimabari/sat/s_<cx>_<cz>.jpg, 500 m = 1000 x 1000 px, pixel (0,0) = north-west corner).
 * For every terrain chunk that has a tile, WorldManager adds ONE extra mesh that shares the terrain geometry and draws the tile on top of the
 * procedural ground (polygonOffset, alpha-blended). Outside the union boundary (sat_lines.json -> union_polygon) the picture fades out over
 * Config.shimabari.fadeM metres, so the old ground look takes over without a hard edge.
 *
 *  - Tiles are loaded lazily when their chunk is built, kept in a small cache (ref-counted) and disposed when no chunk uses them any more.
 *  - Far chunks (LOD 2-3) get a half-size copy of the tile (500 px) to save GPU memory.
 *  - Satellite = ground base colour only. Roads, houses, trees, water are the game's own 3D objects (the shadows of the photo are baked in, see CHANGES_SH2A_BN.md).
 *  - No browser (headless test): nothing is loaded, `covers()` is false.
 */

interface SatIndexFile { chunk: number; tilePx: number; tiles: [number, number, number][] }
interface SatLinesFile { union_polygon: [number, number][][] }

interface CacheEntry { tex: THREE.Texture; refs: number; size: number }

const MASK_CELL = 10; // m, resolution of the fade mask

export interface SatHandle { dispose(): void; setVisible(v: boolean): void }

export class SatelliteLayer {
  /** Master switch (Config.shimabari.satellite at start, key 9 at run time). */
  enabled = Config.shimabari.satellite;
  ready = false;
  private tiles = new Set<string>();
  private tilePx = 1000;
  private chunkM = 500;
  private baseUrl = '';
  private uOrigin = { value: new THREE.Vector2() };
  private cache = new Map<string, CacheEntry>();
  private loading = new Map<string, Promise<THREE.Texture | null>>();
  private handles = new Set<SatHandle>();
  private onReady: (() => void)[] = [];

  // fade mask: alpha 1 inside the union, falling to 0 within fadeM metres outside
  private mx0 = 0; private mz0 = 0; private mw = 0; private mh = 0;
  private mask: Float32Array | null = null;

  static get available(): boolean { return typeof document !== 'undefined' && typeof createImageBitmap !== 'undefined' && typeof fetch !== 'undefined'; }

  /** Starts loading the index + boundary (small files). Never throws: without the files the layer just stays off. */
  async load(baseUrl: string): Promise<void> {
    this.baseUrl = baseUrl;
    try {
      const [ir, lr] = await Promise.all([fetch(`${baseUrl}data/shimabari/sat_index.json`), fetch(`${baseUrl}data/shimabari/sat_lines.json`)]);
      if (!ir.ok || !lr.ok) throw new Error(`HTTP ${ir.status} / ${lr.status}`);
      const idx = (await ir.json()) as SatIndexFile;
      const lines = (await lr.json()) as SatLinesFile;
      this.tilePx = idx.tilePx; this.chunkM = idx.chunk;
      for (const [cx, cz] of idx.tiles) this.tiles.add(`${cx},${cz}`);
      this.buildMask(lines.union_polygon[0] ?? []);
      this.ready = true;
      for (const f of this.onReady) f();
      this.onReady = [];
    } catch (e) {
      console.warn('Shimabari satellite not loaded (the normal ground is used):', e);
    }
  }

  /** Called once when the index is loaded (chunks that were built before that get their overlay then). */
  whenReady(f: () => void): void { if (this.ready) f(); else this.onReady.push(f); }

  covers(cx: number, cz: number): boolean { return this.ready && this.tiles.has(`${cx},${cz}`); }

  /** Floating origin (absolute world x / z), for the stable detail noise. */
  setOrigin(x: number, z: number): void { this.uOrigin.value.set(x, z); }

  /** Key 9: shows / hides every overlay. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    for (const h of this.handles) h.setVisible(on);
  }

  // ------------------------------------------------------------------ fade mask
  private buildMask(ring: [number, number][]): void {
    if (ring.length < 3) return;
    const fade = Config.shimabari.fadeM;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
    const pad = fade + 3 * MASK_CELL;
    this.mx0 = minX - pad; this.mz0 = minZ - pad;
    const w = Math.ceil((maxX - minX + 2 * pad) / MASK_CELL) + 1, h = Math.ceil((maxZ - minZ + 2 * pad) / MASK_CELL) + 1;
    this.mw = w; this.mh = h;
    const dist = new Float32Array(w * h).fill(1e9);
    // inside = 0 (even-odd scanline fill, one scanline per grid row)
    const xs: number[] = [];
    for (let j = 0; j < h; j++) {
      const z = this.mz0 + j * MASK_CELL;
      xs.length = 0;
      for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) {
        const [x1, z1] = ring[m], [x2, z2] = ring[k];
        if ((z1 <= z) !== (z2 <= z)) xs.push(x1 + ((z - z1) / (z2 - z1)) * (x2 - x1));
      }
      xs.sort((a, b) => a - b);
      for (let p = 0; p + 1 < xs.length; p += 2) {
        const i0 = Math.max(0, Math.ceil((xs[p] - this.mx0) / MASK_CELL)), i1 = Math.min(w - 1, Math.floor((xs[p + 1] - this.mx0) / MASK_CELL));
        for (let i = i0; i <= i1; i++) dist[j * w + i] = 0;
      }
    }
    // chamfer distance transform (cells), two passes
    const D1 = 1, D2 = Math.SQRT2;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let d = dist[j * w + i];
      if (i > 0) d = Math.min(d, dist[j * w + i - 1] + D1);
      if (j > 0) {
        d = Math.min(d, dist[(j - 1) * w + i] + D1);
        if (i > 0) d = Math.min(d, dist[(j - 1) * w + i - 1] + D2);
        if (i < w - 1) d = Math.min(d, dist[(j - 1) * w + i + 1] + D2);
      }
      dist[j * w + i] = d;
    }
    for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
      let d = dist[j * w + i];
      if (i < w - 1) d = Math.min(d, dist[j * w + i + 1] + D1);
      if (j < h - 1) {
        d = Math.min(d, dist[(j + 1) * w + i] + D1);
        if (i < w - 1) d = Math.min(d, dist[(j + 1) * w + i + 1] + D2);
        if (i > 0) d = Math.min(d, dist[(j + 1) * w + i - 1] + D2);
      }
      dist[j * w + i] = d;
    }
    const a = new Float32Array(w * h);
    for (let i = 0; i < a.length; i++) {
      const t = Math.min(1, Math.max(0, (dist[i] * MASK_CELL) / fade));
      a[i] = 1 - t * t * (3 - 2 * t);
    }
    this.mask = a;
  }

  /** Satellite opacity at an absolute world position: 1 inside the union, 0 farther than fadeM outside. */
  alphaAt(x: number, z: number): number {
    const m = this.mask;
    if (!m) return 0;
    const fx = (x - this.mx0) / MASK_CELL, fz = (z - this.mz0) / MASK_CELL;
    if (fx < 0 || fz < 0 || fx >= this.mw - 1 || fz >= this.mh - 1) return 0;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const w = this.mw;
    const a = m[j * w + i], b = m[j * w + i + 1], c = m[(j + 1) * w + i], d = m[(j + 1) * w + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }

  // ------------------------------------------------------------------ per chunk overlay
  /**
   * Adds `uv` + `aSat` to the terrain geometry of chunk (cx, cz) and, when the tile has arrived, a mesh that draws it into `parent`.
   * `alive()` tells whether the chunk still exists when the (async) tile arrives. Returns null when the chunk has no visible satellite.
   * The geometry is shared with the terrain mesh: it is disposed by the chunk; `dispose()` of the handle frees only the material and the tile.
   */
  attach(geo: THREE.BufferGeometry, cx: number, cz: number, lod: number, parent: THREE.Object3D, alive: () => boolean): SatHandle | null {
    if (!SatelliteLayer.available || !this.covers(cx, cz)) return null;
    const S = this.chunkM, ox = cx * S, oz = cz * S;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const n = pos.count;
    const uv = new Float32Array(n * 2), sat = new Float32Array(n);
    // half a texel inset: the edge texel centres sit on the chunk edge, so neighbouring tiles join without a clamp-to-edge line
    const k = (this.tilePx - 1) / this.tilePx, o = 0.5 / this.tilePx;
    let any = false;
    for (let i = 0; i < n; i++) {
      const px = pos.getX(i), pz = pos.getZ(i);
      uv[i * 2] = o + (px / S) * k;
      uv[i * 2 + 1] = o + (pz / S) * k; // row 0 of the image = north = smallest z; the texture has flipY = false
      const a = this.alphaAt(ox + px, oz + pz);
      sat[i] = a;
      if (a > 0.002) any = true;
    }
    if (!any) return null;
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aSat', new THREE.BufferAttribute(sat, 1));

    const mat = this.makeMaterial();
    const res = lod <= 1 ? this.tilePx : Math.round(this.tilePx / 2);
    const key = `${cx},${cz},${res}`;
    let mesh: THREE.Mesh | null = null;
    let released = false;
    let acquired = false; // the tile cache counts this handle as a user once the texture has arrived
    const handle: SatHandle = {
      setVisible: (v: boolean) => { if (mesh) mesh.visible = v; },
      dispose: () => {
        if (released) return;
        released = true;
        this.handles.delete(handle);
        if (mesh) parent.remove(mesh);
        mesh = null;
        mat.dispose();
        if (acquired) this.release(key);
      },
    };
    this.handles.add(handle);
    this.acquire(key, cx, cz, res).then((tex) => {
      if (tex) acquired = true;
      if (released) { if (tex) this.release(key); return; }
      if (!tex || !alive()) { handle.dispose(); return; }
      mat.map = tex;
      mat.needsUpdate = true;
      mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'sat';
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      mesh.visible = this.enabled;
      parent.add(mesh);
    });
    return handle;
  }

  private makeMaterial(): THREE.MeshLambertMaterial {
    const m = new THREE.MeshLambertMaterial({
      color: new THREE.Color(Config.shimabari.brightness, Config.shimabari.brightness, Config.shimabari.brightness),
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const near = Config.shimabari.detailNear;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSatOrigin = this.uOrigin;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSat;\nvarying float vSat;\nvarying vec3 vSatWPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSat = aSat;\nvSatWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vSat;
varying vec3 vSatWPos;
uniform vec2 uSatOrigin;
float satHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float satNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(satHash(i), satHash(i + vec2(1.0, 0.0)), f.x), mix(satHash(i + vec2(0.0, 1.0)), satHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.a *= vSat;
{
  // close up the 0.5 m/px photo is soft: a little fine grain (absolute world position, stable when the origin moves) keeps the ground alive
  float cd = distance(vSatWPos, cameraPosition);
  float nearK = 1.0 - smoothstep(${near.toFixed(1)} * 0.35, ${near.toFixed(1)}, cd);
  vec2 ap = vSatWPos.xz + uSatOrigin;
  float g = satNoise(ap * 2.3) * 0.55 + satNoise(ap * 6.1 + 3.7) * 0.45;
  diffuseColor.rgb *= 1.0 + (g - 0.5) * 0.34 * nearK;
}`);
    };
    m.customProgramCacheKey = () => 'bd-shimabari-sat-v1';
    return m;
  }

  // ------------------------------------------------------------------ tile cache
  private acquire(key: string, cx: number, cz: number, res: number): Promise<THREE.Texture | null> {
    const hit = this.cache.get(key);
    if (hit) { hit.refs++; return Promise.resolve(hit.tex); }
    let p = this.loading.get(key);
    if (!p) {
      p = this.fetchTile(cx, cz, res).finally(() => this.loading.delete(key));
      this.loading.set(key, p);
    }
    // every caller counts as a reference; the first one to see the texture registers the entry
    return p.then((tex) => {
      if (!tex) return null;
      const e = this.cache.get(key);
      if (e) { e.refs++; return e.tex; }
      this.cache.set(key, { tex, refs: 1, size: res });
      return tex;
    });
  }

  private release(key: string): void {
    const e = this.cache.get(key);
    if (!e) return;
    e.refs--;
    if (e.refs > 0) return;
    // keep a few unused tiles (the player turns round, a LOD flips back): dispose the oldest beyond the limit
    const unused = [...this.cache.entries()].filter(([, v]) => v.refs <= 0);
    while (unused.length > Config.shimabari.keepUnused) {
      const [k, v] = unused.shift()!;
      v.tex.dispose();
      this.cache.delete(k);
    }
  }

  private async fetchTile(cx: number, cz: number, res: number): Promise<THREE.Texture | null> {
    try {
      const r = await fetch(`${this.baseUrl}data/shimabari/sat/s_${cx}_${cz}.jpg`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const bmp = res >= this.tilePx
        ? await createImageBitmap(blob, { premultiplyAlpha: 'none' })
        : await createImageBitmap(blob, { premultiplyAlpha: 'none', resizeWidth: res, resizeHeight: res, resizeQuality: 'high' });
      const tex = new THREE.Texture(bmp);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = Math.max(2, Math.min(16, Q.maxAniso * 4));
      tex.needsUpdate = true;
      return tex;
    } catch (e) {
      console.warn(`Satellite tile s_${cx}_${cz} not loaded:`, e);
      return null;
    }
  }

  /** Frees every tile (game shutdown). */
  dispose(): void {
    for (const h of [...this.handles]) h.dispose();
    for (const e of this.cache.values()) e.tex.dispose();
    this.cache.clear();
  }

  /** For the debug overlay / tests. */
  get stats(): { tiles: number; cached: number; mb: number } {
    let mb = 0;
    for (const e of this.cache.values()) mb += (e.size * e.size * 4 * 1.33) / 1048576;
    return { tiles: this.tiles.size, cached: this.cache.size, mb };
  }
}
