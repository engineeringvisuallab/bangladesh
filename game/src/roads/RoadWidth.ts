/**
 * W1 ROAD WIDTH (highways first). One record per motorway / trunk / primary line, made offline by tools/preprocess/make_road_widths.py from the width database
 * public/data/road_width.json and written to public/data/roads/width_hw.json: [lineIdx, lanes, carriageway, shoulder, flags, gap] per tile (sizes in `u` m).
 * Pure helpers, no THREE: RoadLines reads them, scripts/width-test.ts tests them.
 *
 * What a record means: `lanes` = lanes of ONE carriageway when `divided` (OSM draws a divided highway as two lines, one per carriageway), else of the whole two-way road.
 * `carriageway` = lanes x lane width, `shoulder` = paved shoulder each side (clamped on a divided road so the two carriageways never overlap).
 * The ribbon is symmetric about the line: half width = carriageway / 2 + shoulder.
 * Source / confidence are kept for every line (master prompt: width provenance): lanes from the data tag = 'osm lanes' (0.7, 0.5 when the tag is above 4), otherwise 'class default' (0.4).
 * The tiles carry no measured width, no road inventory and no RHD / LGED design type, so those sources are not used (yet).
 */
export const WF = { divided: 1, osmLanes: 2, gapClamped: 4, lanesUncertain: 8, partnerLeft: 16, partnerRight: 32 } as const;

export interface WidthSource { u: number; laneW?: number; tiles: Record<string, number[][]> }

export interface LineWidth {
  lanes: number;
  /** Carriageway width (m) and paved shoulder on each side (m). */
  cw: number;
  sh: number;
  /** Half of the whole formation drawn about the line (m). */
  hw: number;
  divided: boolean;
  /** M07: distance between the centre lines of the two carriageways (m, 0 = not known) and the side of the other carriageway (+1 on the + normal side (-dz, dx) of this line, -1 on the other side, 0 unknown). */
  gap: number;
  partner: -1 | 0 | 1;
  flags: number;
  source: 'osm lanes' | 'class default';
  confidence: number;
}

export function decodeWidth(rec: number[], u: number): LineWidth {
  const cw = rec[2] * u, sh = rec[3] * u, flags = rec[4];
  const fromData = (flags & WF.osmLanes) !== 0;
  return {
    lanes: rec[1], cw, sh, hw: cw / 2 + sh, divided: (flags & WF.divided) !== 0, gap: (rec[5] ?? 0) * u,
    partner: (flags & WF.partnerLeft) !== 0 ? 1 : (flags & WF.partnerRight) !== 0 ? -1 : 0, flags,
    source: fromData ? 'osm lanes' : 'class default',
    confidence: fromData ? ((flags & WF.lanesUncertain) !== 0 ? 0.5 : 0.7) : 0.4,
  };
}

/** Records of one tile -> map line index (position in the tile file) -> width. */
export function widthMap(recs: number[][] | undefined, u: number): Map<number, LineWidth> {
  const m = new Map<number, LineWidth>();
  if (recs) for (const r of recs) m.set(r[0], decodeWidth(r, u));
  return m;
}

/** One line of text for the debug readout / reports. */
export function describeWidth(w: LineWidth): string {
  const kind = w.divided ? `divided carriageway, ${w.lanes} lane${w.lanes === 1 ? '' : 's'}` : `two-way, ${w.lanes} lane${w.lanes === 1 ? '' : 's'}`;
  return `${kind}, carriageway ${w.cw.toFixed(1)} m + shoulders ${w.sh.toFixed(2)} m, source ${w.source} (${Math.round(w.confidence * 100)} %)${(w.flags & WF.gapClamped) ? ', narrowed to the gap' : ''}`;
}
