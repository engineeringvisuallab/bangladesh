import { Config } from '../core/Config';
import { txt } from '../i18n';
import { getBdRoadLines } from '../roads/RoadLines';
import { getBdRailLines } from '../rail/RailLines';
import { getBdBusStops } from '../roads/BusStops';
import { getBdMap } from '../terrain/BdMap';

/**
 * Flat minimap (top right, under the coordinate readout): a plain background, a 500 m grid (so you SEE that you move),
 * the REAL roads from the road shapefile (Primary red, Secondary yellow, Other white; trails are not drawn) + the hand-written test roads (only when on), a big red "N" at the top (north is always up) and an arrow = the direction the camera looks.
 * Land / hills / rivers / sea / foreign land come from the map rasters (one small picture, built once, 500 m per pixel).
 * F4 shows / hides it. U cycles the zoom: 0 close (~1.2 km across), 1 medium (~6 km), 2 wide (~30 km), 3 whole country (bigger circle).
 * Redraws 15 times a second (5 at the whole-country zoom).
 */
export class MiniMap {
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D | null;
  private visible = true;
  private acc = 1;
  private dpr = 1;
  private zoom = 0;
  /** Current canvas size (px) and metres per pixel. */
  private size = 200;
  private mpp = 6;
  /** Whole-country picture (1 px = TEX_CELL m) built in slices, see buildTexture. */
  private tex: HTMLCanvasElement | null = null;
  private texRow = 0;
  private texImg: ImageData | null = null;
  /** Zoom steps: metres per pixel (the last one is computed from the map size) and circle size in px. */
  static readonly ZOOMS = [6, 30, 150, 0];
  static readonly SIZES = [200, 200, 200, 340];
  static readonly ZOOM_NAMES = ['close', 'medium', 'wide', 'whole country'];
  /** Base values of the CLOSE zoom at the OLD size (kept for the tests: toPx / SIZE). */
  static readonly SIZE = 160;
  static readonly M_PER_PX = 6;
  private static readonly TEX_CELL = 500;

  constructor(parent: HTMLElement) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    Object.assign(this.cv.style, {
      position: 'fixed', right: '14px', top: '96px', zIndex: '55', pointerEvents: 'none',
      borderRadius: '50%', border: '2px solid rgba(244,255,248,.85)', boxShadow: '0 2px 8px rgba(0,0,0,.45)',
    } satisfies Partial<CSSStyleDeclaration>);
    this.ctx = this.cv.getContext('2d');
    this.applySize();
    parent.appendChild(this.cv);
  }

  private applySize(): void {
    const S = this.size;
    this.cv.width = S * this.dpr; this.cv.height = S * this.dpr;
    this.cv.style.width = `${S}px`; this.cv.style.height = `${S}px`;
    this.ctx?.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.acc = 1;
  }

  /** Zoom level 0..3 (see ZOOMS). Level 3 shows the whole country in a bigger circle. */
  setZoom(z: number): void {
    this.zoom = Math.max(0, Math.min(3, Math.round(z)));
    const m = getBdMap()?.meta;
    this.mpp = this.zoom === 3 && m ? Math.max(m.cols, m.rows) * m.cell / MiniMap.SIZES[3] : MiniMap.ZOOMS[Math.min(2, this.zoom)];
    this.size = MiniMap.SIZES[this.zoom];
    this.applySize();
  }
  get zoomLevel(): number { return this.zoom; }
  /** Next zoom step; returns the new level. */
  cycleZoom(): number { this.setZoom((this.zoom + 1) % 4); return this.zoom; }
  /** Width of the circle in metres (for the toast / the scale text). */
  get acrossM(): number { return this.size * this.mpp; }

  /** Builds the country picture a few rows per call (cheap); true while it is not finished. */
  private buildTexture(): boolean {
    const map = getBdMap();
    if (!map) return false;
    const m = map.meta, C = MiniMap.TEX_CELL;
    const w = Math.ceil(m.cols * m.cell / C), h = Math.ceil(m.rows * m.cell / C);
    if (!this.tex) {
      this.tex = document.createElement('canvas'); this.tex.width = w; this.tex.height = h;
      this.texImg = this.tex.getContext('2d')?.createImageData(w, h) ?? null;
      this.texRow = 0;
    }
    if (!this.texImg || this.texRow >= h) return false;
    const d = this.texImg.data, end = Math.min(h, this.texRow + 70);
    for (let j = this.texRow; j < end; j++) {
      const z = m.z0 + (j + 0.5) * C;
      for (let i = 0; i < w; i++) {
        const x = m.x0 + (i + 0.5) * C;
        let r: number, g: number, b: number;
        if (map.river(x, z) > 0.25) { r = 70; g = 130; b = 205; }
        else if (map.foreign(x, z) > 0.5) { r = 128; g = 126; b = 112; }
        else if (map.land(x, z) > 0.5) {
          const t = Math.min(1, map.hill(x, z) / 300); // plain green -> hill brown
          r = 74 + 62 * t; g = 122 - 10 * t; b = 60 - 4 * t;
        } else if (map.seaCoast(x, z) >= 0) { r = 26; g = 74; b = 132; }
        else { r = 74; g = 122; b = 60; }
        const o = (j * w + i) * 4;
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
      }
    }
    this.texRow = end;
    if (end >= h) this.tex.getContext('2d')?.putImageData(this.texImg, 0, 0);
    else this.tex.getContext('2d')?.putImageData(this.texImg, 0, 0, 0, 0, w, end);
    return end < h;
  }

  /** Draws the country picture for the view window centred on (cx, cz). */
  private drawTexture(c: CanvasRenderingContext2D, cx: number, cz: number): boolean {
    const map = getBdMap();
    if (!map || !this.tex) return false;
    const m = map.meta, C = MiniMap.TEX_CELL, S = this.size;
    const half = (S / 2) * this.mpp;
    // window in picture pixels
    let sx = (cx - half - m.x0) / C, sy = (cz - half - m.z0) / C;
    const sw = (2 * half) / C, sh = sw;
    let dx = 0, dy = 0, dw = S, dh = S, ssx = sx, ssy = sy, ssw = sw, ssh = sh;
    const tw = this.tex.width, th = this.tex.height;
    // clip the source to the picture, keep the destination in step
    if (ssx < 0) { const k = -ssx / sw; dx += k * S; dw -= k * S; ssw += ssx; ssx = 0; }
    if (ssy < 0) { const k = -ssy / sh; dy += k * S; dh -= k * S; ssh += ssy; ssy = 0; }
    if (ssx + ssw > tw) { const over = ssx + ssw - tw; dw -= (over / sw) * S; ssw -= over; }
    if (ssy + ssh > th) { const over = ssy + ssh - th; dh -= (over / sh) * S; ssh -= over; }
    if (ssw <= 0 || ssh <= 0 || dw <= 0 || dh <= 0) return true;
    c.imageSmoothingEnabled = this.zoom < 3;
    c.drawImage(this.tex, ssx, ssy, ssw, ssh, dx, dy, dw, dh);
    return true;
  }

  get isVisible(): boolean { return this.visible; }
  setVisible(on: boolean): void { this.visible = on; this.cv.style.display = on ? 'block' : 'none'; this.acc = 1; }
  toggle(): void { this.setVisible(!this.visible); }

  /** World (x east, z south) -> minimap pixel, north up, centred on (cx, cz). */
  static toPx(x: number, z: number, cx: number, cz: number): { px: number; py: number } {
    const S = MiniMap.SIZE, k = 1 / MiniMap.M_PER_PX;
    return { px: S / 2 + (x - cx) * k, py: S / 2 + (z - cz) * k };
  }

  /** Heading in radians clockwise from north (0 = north, PI/2 = east) from a look direction (x east, z south). */
  static heading(dx: number, dz: number): number { return Math.atan2(dx, -dz); }

  private px(x: number, z: number, cx: number, cz: number): { px: number; py: number } {
    const k = 1 / this.mpp, S = this.size;
    return { px: S / 2 + (x - cx) * k, py: S / 2 + (z - cz) * k };
  }

  update(dt: number, px: number, pz: number, heading: number): void {
    if (!this.visible || !this.ctx) return;
    const building = this.buildTexture();
    this.acc += dt;
    if (this.acc < (this.zoom === 3 ? 1 / 5 : 1 / 15) && !building) return;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    const c = this.ctx, S = this.size, k = 1 / this.mpp, half = (S / 2) * this.mpp;
    const map = getBdMap();
    // view centre: the player, or the middle of the country at the whole-country zoom
    const cx = this.zoom === 3 && map ? map.meta.x0 + map.meta.cols * map.meta.cell / 2 : px;
    const cz = this.zoom === 3 && map ? map.meta.z0 + map.meta.rows * map.meta.cell / 2 : pz;
    c.save();
    c.clearRect(0, 0, S, S);
    c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#1a4a84'; c.fillRect(0, 0, S, S); // outside the map picture = sea
    const hasTex = this.drawTexture(c, cx, cz);
    if (!hasTex) { c.fillStyle = '#3f5f35'; c.fillRect(0, 0, S, S); } // map not loaded: flat green ground
    // 500 m grid, fixed to the world (close and medium zoom only)
    if (this.zoom <= 1) {
      const G = Config.world.chunkSize;
      c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 1; c.beginPath();
      for (let gx = Math.ceil((cx - half) / G) * G; gx <= cx + half; gx += G) { const p = this.px(gx, cz, cx, cz).px; c.moveTo(p, 0); c.lineTo(p, S); }
      for (let gz = Math.ceil((cz - half) / G) * G; gz <= cz + half; gz += G) { const p = this.px(cx, gz, cx, cz).py; c.moveTo(0, p); c.lineTo(S, p); }
      c.stroke();
    }
    // real roads (BGD_roads centre lines), dark casing first, then the coloured line on top
    const rl = getBdRoadLines();
    if (rl) {
      const pad = 12, thin = this.zoom >= 2, W = thin ? [2, 1.4, 1] : [3.2, 2.6, 2.2], COL = ['#ff5d52', '#ffd23c', '#f1f1f1'];
      const segs: number[][] = [[], [], []];
      rl.forEachSegIn(cx - half - pad, cz - half - pad, cx + half + pad, cz + half + pad, (cls, ax, az, bx, bz) => {
        if (cls > 2 || (this.zoom === 3 && cls === 2)) return; // whole country: only Primary + Secondary
        const a = this.px(ax, az, cx, cz), b = this.px(bx, bz, cx, cz);
        segs[cls].push(a.px, a.py, b.px, b.py);
      });
      c.lineJoin = 'round'; c.lineCap = 'round';
      for (const pass of thin ? [1] : [0, 1]) for (let cls = 2; cls >= 0; cls--) { // other first, primary last = on top
        const a = segs[cls];
        if (!a.length) continue;
        c.strokeStyle = pass === 0 ? 'rgba(0,0,0,.65)' : COL[cls];
        c.lineWidth = pass === 0 ? W[cls] + 2 : W[cls];
        c.beginPath();
        for (let i = 0; i < a.length; i += 4) { c.moveTo(a[i], a[i + 1]); c.lineTo(a[i + 2], a[i + 3]); }
        c.stroke();
      }
    }
    // railways (dark casing + gauge colour + dark dashes = rail look): metre grey, broad orange, dual purple; stations = white squares; bus stops = blue dots (close + medium zoom)
    const rw = getBdRailLines();
    if (rw) {
      const pad = 12, RCOL = ['#aab4c0', '#ff9800', '#d05ce3'], RW = this.zoom >= 2 ? 1.6 : 2.6;
      const byG: number[][][] = [[], [], []];
      rw.forEachLineIn(cx - half - pad, cz - half - pad, cx + half + pad, cz + half + pad, (g, pts) => {
        const o: number[] = [];
        for (let i = 0; i + 1 < pts.length; i += 2) { const p = this.px(pts[i], pts[i + 1], cx, cz); o.push(p.px, p.py); }
        (byG[g] ?? byG[0]).push(o);
      });
      c.lineJoin = 'round'; c.lineCap = 'butt';
      const path = (): void => { c.beginPath(); for (const gl of byG) for (const o of gl) { c.moveTo(o[0], o[1]); for (let i = 2; i < o.length; i += 2) c.lineTo(o[i], o[i + 1]); } };
      c.setLineDash([]); c.strokeStyle = 'rgba(0,0,0,.7)'; c.lineWidth = RW + 2; path(); c.stroke();
      for (let g = 0; g < 3; g++) {
        if (!byG[g].length) continue;
        c.strokeStyle = RCOL[g]; c.lineWidth = RW; c.beginPath();
        for (const o of byG[g]) { c.moveTo(o[0], o[1]); for (let i = 2; i < o.length; i += 2) c.lineTo(o[i], o[i + 1]); }
        c.stroke();
      }
      if (this.zoom <= 1) { c.setLineDash([5, 5]); c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = RW; path(); c.stroke(); c.setLineDash([]); }
      const sz = this.zoom <= 1 ? 6 : 4;
      rw.forEachStationIn(cx - half - pad, cz - half - pad, cx + half + pad, cz + half + pad, (x, z) => {
        const p = this.px(x, z, cx, cz);
        c.fillStyle = '#ffffff'; c.strokeStyle = '#000'; c.lineWidth = 1.2; c.fillRect(p.px - sz / 2, p.py - sz / 2, sz, sz); c.strokeRect(p.px - sz / 2, p.py - sz / 2, sz, sz);
      });
    }
    const bs = getBdBusStops();
    if (bs && this.zoom <= 1) {
      const r = this.zoom === 0 ? 3 : 2;
      c.fillStyle = '#2a8cff'; c.strokeStyle = '#fff'; c.lineWidth = 1;
      bs.forEachIn(cx - half - 4, cz - half - 4, cx + half + 4, cz + half + 4, (x, z) => { const p = this.px(x, z, cx, cz); c.beginPath(); c.arc(p.px, p.py, r, 0, Math.PI * 2); c.fill(); c.stroke(); });
    }
    // roads (hand-written test data, off in the game)
    c.strokeStyle = '#2b2c30'; c.lineJoin = 'round'; c.lineCap = 'butt';
    for (const r of Config.roads.testRoads && this.zoom === 0 ? Config.roads.list : []) {
      c.lineWidth = Math.max(2, r.halfWidth * 2 * k);
      c.beginPath();
      r.pts.forEach(([x, z], i) => { const p = this.px(x, z, cx, cz); if (i === 0) c.moveTo(p.px, p.py); else c.lineTo(p.px, p.py); });
      c.stroke();
    }
    // player arrow (the camera direction): in the centre, or where the player is on the whole-country map
    const pp = this.px(px, pz, cx, cz);
    c.translate(this.zoom === 3 ? Math.max(6, Math.min(S - 6, pp.px)) : S / 2, this.zoom === 3 ? Math.max(6, Math.min(S - 6, pp.py)) : S / 2);
    c.rotate(heading);
    if (this.zoom === 3) c.scale(0.7, 0.7);
    c.fillStyle = '#ffd23c'; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // north sign: always at the top
    c.save();
    c.fillStyle = '#e53935'; c.beginPath(); c.moveTo(S / 2, 3); c.lineTo(S / 2 + 7, 17); c.lineTo(S / 2 - 7, 17); c.closePath(); c.fill();
    c.font = 'bold 15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.7)';
    c.strokeText(txt.minimap.north, S / 2, 19); c.fillStyle = '#fff'; c.fillText(txt.minimap.north, S / 2, 19);
    // scale: how wide the circle is
    const km = this.acrossM / 1000, label = km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
    c.font = 'bold 11px sans-serif'; c.textBaseline = 'bottom'; c.lineWidth = 3;
    c.strokeText(label, S / 2, S - 6); c.fillText(label, S / 2, S - 6);
    c.restore();
  }
}
