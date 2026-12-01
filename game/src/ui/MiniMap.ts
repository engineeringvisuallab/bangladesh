import { Config } from '../core/Config';
import { txt } from '../i18n';
import { getBdRoadLines } from '../roads/RoadLines';

/**
 * Flat minimap (top right, under the coordinate readout): a plain background, a 500 m grid (so you SEE that you move),
 * the REAL roads from the road shapefile (Primary red, Secondary yellow, Other white; trails are not drawn) + the hand-written test roads (only when on), a big red "N" at the top (north is always up) and an arrow = the direction the camera looks.
 * F4 shows / hides it. Redraws 15 times a second.
 */
export class MiniMap {
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D | null;
  private visible = true;
  private acc = 1;
  /** Canvas size (px) and metres per pixel (160 px x 6 m = 960 m across). */
  static readonly SIZE = 160;
  static readonly M_PER_PX = 6;

  constructor(parent: HTMLElement) {
    const S = MiniMap.SIZE, dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = S * dpr; this.cv.height = S * dpr;
    Object.assign(this.cv.style, {
      position: 'fixed', right: '14px', top: '96px', width: `${S}px`, height: `${S}px`, zIndex: '55', pointerEvents: 'none',
      borderRadius: '50%', border: '2px solid rgba(244,255,248,.85)', boxShadow: '0 2px 8px rgba(0,0,0,.45)',
    } satisfies Partial<CSSStyleDeclaration>);
    this.ctx = this.cv.getContext('2d');
    this.ctx?.scale(dpr, dpr);
    parent.appendChild(this.cv);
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

  update(dt: number, cx: number, cz: number, heading: number): void {
    if (!this.visible || !this.ctx) return;
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    const c = this.ctx, S = MiniMap.SIZE, k = 1 / MiniMap.M_PER_PX;
    c.save();
    c.clearRect(0, 0, S, S);
    c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#3f5f35'; c.fillRect(0, 0, S, S); // flat green ground
    // 500 m grid, fixed to the world
    const G = Config.world.chunkSize, half = (S / 2) * MiniMap.M_PER_PX;
    c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 1; c.beginPath();
    for (let gx = Math.ceil((cx - half) / G) * G; gx <= cx + half; gx += G) { const p = MiniMap.toPx(gx, cz, cx, cz).px; c.moveTo(p, 0); c.lineTo(p, S); }
    for (let gz = Math.ceil((cz - half) / G) * G; gz <= cz + half; gz += G) { const p = MiniMap.toPx(cx, gz, cx, cz).py; c.moveTo(0, p); c.lineTo(S, p); }
    c.stroke();
    // real roads (BGD_roads centre lines), dark casing first, then the coloured line on top
    const rl = getBdRoadLines();
    if (rl) {
      const pad = 12, W = [3.2, 2.6, 2.2], COL = ['#ff5d52', '#ffd23c', '#f1f1f1'];
      const segs: number[][] = [[], [], []];
      rl.forEachSegIn(cx - half - pad, cz - half - pad, cx + half + pad, cz + half + pad, (cls, ax, az, bx, bz) => {
        if (cls > 2) return;
        const a = MiniMap.toPx(ax, az, cx, cz), b = MiniMap.toPx(bx, bz, cx, cz);
        segs[cls].push(a.px, a.py, b.px, b.py);
      });
      c.lineJoin = 'round'; c.lineCap = 'round';
      for (const pass of [0, 1]) for (let cls = 2; cls >= 0; cls--) { // other first, primary last = on top
        const a = segs[cls];
        if (!a.length) continue;
        c.strokeStyle = pass === 0 ? 'rgba(0,0,0,.65)' : COL[cls];
        c.lineWidth = pass === 0 ? W[cls] + 2 : W[cls];
        c.beginPath();
        for (let i = 0; i < a.length; i += 4) { c.moveTo(a[i], a[i + 1]); c.lineTo(a[i + 2], a[i + 3]); }
        c.stroke();
      }
    }
    // roads (hand-written test data, off in the game)
    c.strokeStyle = '#2b2c30'; c.lineJoin = 'round'; c.lineCap = 'butt';
    for (const r of Config.roads.testRoads ? Config.roads.list : []) {
      c.lineWidth = Math.max(2, r.halfWidth * 2 * k);
      c.beginPath();
      r.pts.forEach(([x, z], i) => { const p = MiniMap.toPx(x, z, cx, cz); if (i === 0) c.moveTo(p.px, p.py); else c.lineTo(p.px, p.py); });
      c.stroke();
    }
    // player arrow (the camera direction) in the centre
    c.translate(S / 2, S / 2); c.rotate(heading);
    c.fillStyle = '#ffd23c'; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // north sign: always at the top
    c.save();
    c.fillStyle = '#e53935'; c.beginPath(); c.moveTo(S / 2, 3); c.lineTo(S / 2 + 7, 17); c.lineTo(S / 2 - 7, 17); c.closePath(); c.fill();
    c.font = 'bold 15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.7)';
    c.strokeText(txt.minimap.north, S / 2, 19); c.fillStyle = '#fff'; c.fillText(txt.minimap.north, S / 2, 19);
    c.restore();
  }
}
