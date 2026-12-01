import { UI_FONT } from './theme';
import { txt } from '../i18n';
import { formatLatLon, gameToLatLon, type LatLon } from '../geo/GameGeo';
import { getBdRoadLines } from '../roads/RoadLines';
import { getBdDistricts, getBdDivisions, getBdMap, getBdThanas, getBdUnions } from '../terrain';

/**
 * Where-am-I readout (top right): game X / Y / Z (metres, x east, z south, y height above sea level), latitude / longitude, the road
 * under you (line 3, only within 25 m of a road centre line), then
 * union, thana, district + division (each line only when its file is loaded and the point is on Bangladesh land). F2 shows / hides it.
 * Updates 10 times a second.
 */
export class CoordHud {
  private el = document.createElement('div');
  private visible = true;
  private acc = 1;
  private ll: LatLon = { lat: 0, lon: 0 };

  constructor(parent: HTMLElement) {
    Object.assign(this.el.style, {
      position: 'fixed', right: '14px', top: '14px', margin: '0', padding: '7px 11px', zIndex: '55', pointerEvents: 'none',
      font: `13px/1.5 ${UI_FONT}, ui-monospace, monospace`, color: '#f4fff8', background: 'rgba(8,24,18,.62)', borderRadius: '9px',
      whiteSpace: 'pre', textAlign: 'right', textShadow: '0 1px 2px rgba(0,0,0,.6)',
    } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.el);
  }

  get isVisible(): boolean { return this.visible; }
  setVisible(on: boolean): void { this.visible = on; this.el.style.display = on ? 'block' : 'none'; this.acc = 1; }
  toggle(): void { this.setVisible(!this.visible); }

  /** Name of the place at (x, z): district + division, or sea / outside Bangladesh. */
  static placeName(x: number, z: number): string {
    const map = getBdMap();
    if (map && map.foreign(x, z) > 0.5) return txt.coords.foreign;
    const div = getBdDivisions()?.at(x, z) ?? null;
    if (!div) return map && map.land(x, z) < 0.5 && map.coast(x, z) > 0 ? txt.coords.sea : txt.coords.country;
    const dist = getBdDistricts()?.at(x, z) ?? null;
    return dist ? `${dist} ${txt.coords.district}, ${div} ${txt.coords.division}` : `${div} ${txt.coords.division}`;
  }

  private static readonly NOT_A_UNION = /ward|paurashava|pourashava|cantonment|city corporation/i;

  /** Union and thana lines ("Abaipur Union", "Shailkupa Thana"); empty at sea, outside Bangladesh, or while the big files are still loading. */
  static adminLines(x: number, z: number): string[] {
    const map = getBdMap();
    if (map && (map.foreign(x, z) > 0.5 || (map.land(x, z) < 0.5 && map.coast(x, z) > 0))) return []; // same sea / foreign test as placeName
    const union = getBdUnions()?.at(x, z) ?? null;
    const thana = getBdThanas()?.at(x, z) ?? null;
    const out: string[] = [];
    if (union) out.push(CoordHud.NOT_A_UNION.test(union) ? union : `${union} ${txt.coords.union}`); // city wards / paurashavas are named in the same file: no "Union" after them
    if (thana) out.push(`${thana} ${txt.coords.thana}`);
    return out;
  }

  /** Line 3 of the readout: the real road centre line within 25 m (class only: the shapefile has no road name / number), or null. */
  static roadLine(x: number, z: number): string | null {
    const r = getBdRoadLines()?.nearest(x, z, 25) ?? null;
    return r ? `${txt.coords.road}: ${r.name}` : null;
  }

  update(dt: number, pos: () => { x: number; y: number; z: number }): void {
    if (!this.visible) return;
    this.acc += dt;
    if (this.acc < 0.1) return;
    this.acc = 0;
    const p = pos();
    gameToLatLon(p.x, p.z, this.ll);
    this.el.textContent = [
      `${txt.coords.x} ${p.x.toFixed(1)}   ${txt.coords.y} ${p.y.toFixed(1)}   ${txt.coords.z} ${p.z.toFixed(1)}`,
      formatLatLon(this.ll),
      ...(CoordHud.roadLine(p.x, p.z) ? [CoordHud.roadLine(p.x, p.z) as string] : []),
      ...CoordHud.adminLines(p.x, p.z),
      CoordHud.placeName(p.x, p.z),
    ].join('\n');
  }
}
