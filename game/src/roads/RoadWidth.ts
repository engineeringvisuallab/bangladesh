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

/** W2: width of one OSM highway type for the roads that have no per-line record (secondary ... footway). Metres. ESTIMATES (see road_width.json). */
export interface MinorType { lanes: number; laneW: number; minCw: number; shoulder: number; marked: boolean }
export interface WidthSource { u: number; laneW?: number; tiles: Record<string, number[][]>; /** W2 per highway type table (absent in a W1 file: those roads keep the class half width). */ minor?: Record<string, MinorType>; maxLanesMinor?: number }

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
  /** W2: draw edge / centre / lane lines (false for narrow lanes and streets: plain asphalt). Highway records are always marked. */
  marked: boolean;
}

export function decodeWidth(rec: number[], u: number): LineWidth {
  const cw = rec[2] * u, sh = rec[3] * u, flags = rec[4];
  const fromData = (flags & WF.osmLanes) !== 0;
  return {
    lanes: rec[1], cw, sh, hw: cw / 2 + sh, divided: (flags & WF.divided) !== 0, gap: (rec[5] ?? 0) * u,
    partner: (flags & WF.partnerLeft) !== 0 ? 1 : (flags & WF.partnerRight) !== 0 ? -1 : 0, flags,
    source: fromData ? 'osm lanes' : 'class default',
    confidence: fromData ? ((flags & WF.lanesUncertain) !== 0 ? 0.5 : 0.7) : 0.4,
    marked: true,
  };
}

/**
 * W2: the width of a line that has no highway record, from its OSM highway type and the `lanes` tag (`laneTag`, 0 / undefined = none).
 * cw = lanes x laneW (tag clamped 1..maxLanes, else the type default), never below minCw; hw = cw / 2 + paved shoulder. null = unknown type (the class half width is used).
 * Source / confidence: tag present 'osm lanes' 0.6, else 'class default' 0.3 (type table, not measured).
 */
export function minorWidth(tbl: Record<string, MinorType> | undefined, hn: string | undefined, laneTag: number | undefined, maxLanes = 6): LineWidth | null {
  const t = tbl && hn ? tbl[hn] : undefined;
  if (!t) return null;
  const tagged = laneTag !== undefined && laneTag > 0;
  const lanes = tagged ? Math.max(1, Math.min(maxLanes, Math.round(laneTag!))) : t.lanes;
  const cw = Math.max(t.minCw, lanes * t.laneW);
  return { lanes, cw, sh: t.shoulder, hw: cw / 2 + t.shoulder, divided: false, gap: 0, partner: 0, flags: tagged ? WF.osmLanes : 0, source: tagged ? 'osm lanes' : 'class default', confidence: tagged ? 0.6 : 0.3, marked: t.marked };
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
