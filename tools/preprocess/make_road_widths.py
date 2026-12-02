#!/usr/bin/env python3
"""W1 road width engine (highways first; W2: the width_hw.json also carries the `minor` per-type table for every other road, the game uses it). Reads public/data/roads/r_*.json (OSM road tiles) + public/data/road_width.json (width database)
and writes public/data/roads/width_hw.json: one record per motorway / trunk / primary LINE (index = position in the tile file).

Record: [lineIdx, lanes, carriagewayU, shoulderU, flags, gapU]   (U = 0.1 m; flags: 1 divided, 2 lanes from data, 4 clamped by the gap to the other carriageway, 8 lane tag > 4 = uncertain,
        16 / 32 the other carriageway is on the left / right of this line (M07 median); gapU = line-to-line distance of the two carriageways)

How it decides (see road_width.json `note`):
  * DIVIDED: OSM draws a divided highway as two lines (one per carriageway). A line is 'divided' when at least minMatchFrac of its length runs parallel
    (|cos| >= minParallel) to another motorway / trunk / primary line 4..40 m away. Its `lanes` tag is then lanes PER carriageway.
  * Single line = one two-way carriageway, `lanes` tag = both directions.
  * lanes = data tag when present (source osm lanes), else lanesDefault (2) (source class default). Never 4 / 6 lanes by guess.
  * carriageway = lanes x laneW (3.65). shoulder = 1.5 each side, but on a divided line half width (carriageway / 2 + shoulder) is limited to gap / 2 - medianMin / 2,
    and if even the carriageway does not fit the carriageway is narrowed (flag 4). The game draws the ribbon symmetric about the line.
Run:   python3 tools/preprocess/make_road_widths.py run game/public/data
       python3 tools/preprocess/make_road_widths.py selftest
"""
import json, sys, glob, os, math, collections
import numpy as np

def load_db(data):
    return json.load(open(os.path.join(data, 'road_width.json')))

def decide(db, hw, lanes_tag, divided, gap):
    """-> (lanes, carriageway m, shoulder m, flags). Pure function (selftest)."""
    F = db['flags']; laneW = db['laneW']; flags = 0
    if divided: flags |= F['divided']
    if lanes_tag and lanes_tag > 0:
        lanes = int(lanes_tag); flags |= F['osmLanes']
        if lanes > db['lanesUncertainAbove']: flags |= F['lanesUncertain']
    else:
        lanes = int(db['lanesDefault'].get(hw, 2))
    cw = lanes * laneW; sh = db['shoulder']
    if divided and gap:
        room = gap - db['medianMin']           # both carriageways + shoulders must fit in `gap` minus the median
        if cw + 2 * sh > room:
            sh2 = max(0.0, (room - cw) / 2)
            if sh2 < sh: flags |= F['gapClamped']
            sh = sh2
            if cw > room:
                cw = max(laneW, room); flags |= F['gapClamped']
    return lanes, cw, sh, flags

def read_lines(data, types):
    idx = json.load(open(os.path.join(data, 'roads', 'index.json')))
    HW = idx['highway']; want = {HW.index(t) for t in types if t in HW}
    recs = []   # tile, k, hwname, lanes, pts(np array Nx2)
    for key in idx['tiles']:
        f = os.path.join(data, 'roads', 'r_%s.json' % key)
        if not os.path.exists(f): continue
        d = json.load(open(f))
        for k, l in enumerate(d['lines']):
            if l.get('h') in want:
                p = l['p']; x, z = p[0], p[1]; pts = [(x, z)]
                for i in range(2, len(p) - 1, 2):
                    x += p[i]; z += p[i + 1]; pts.append((x, z))
                recs.append((key, k, HW[l['h']], l.get('l', 0), np.array(pts, dtype=float)))
    return recs

def detect_divided(recs, dv):
    segs = []  # ax az bx bz line
    for li, r in enumerate(recs):
        P = r[4]
        for i in range(len(P) - 1):
            segs.append((P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], li))
    S = np.array(segs, dtype=float).reshape(-1, 5)
    li_of = S[:, 4].astype(int)
    mid = (S[:, :2] + S[:, 2:4]) / 2
    dv_ = S[:, 2:4] - S[:, :2]; ln = np.hypot(dv_[:, 0], dv_[:, 1]) + 1e-9; dirv = dv_ / ln[:, None]
    cell = 100.0; grid = collections.defaultdict(list)
    for i in range(len(S)): grid[(int(mid[i, 0] // cell), int(mid[i, 1] // cell))].append(i)
    matched = np.zeros(len(S), bool); gaps = np.full(len(S), np.nan); sgn = np.zeros(len(S))
    for i in range(len(S)):
        cx, cz = int(mid[i, 0] // cell), int(mid[i, 1] // cell); best = None; bsg = 0.0
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for j in grid.get((cx + a, cz + b), ()):
                    if li_of[j] == li_of[i]: continue
                    dx, dz = mid[i, 0] - mid[j, 0], mid[i, 1] - mid[j, 1]
                    if abs(dx * dirv[j, 0] + dz * dirv[j, 1]) > ln[j] / 2 + 5: continue
                    perp = abs(-dx * dirv[j, 1] + dz * dirv[j, 0])
                    if perp < dv['minGap'] or perp > dv['maxGap']: continue
                    if abs(dirv[i, 0] * dirv[j, 0] + dirv[i, 1] * dirv[j, 1]) < dv['minParallel']: continue
                    if best is None or perp < best:
                        best = perp; bsg = 1.0 if (-dx * -dirv[i, 1] + -dz * dirv[i, 0]) > 0 else -1.0  # + = the other carriageway is on the LEFT of this line (left normal = (-dz, dx), as in the game)
        if best is not None: matched[i] = True; gaps[i] = best; sgn[i] = bsg
    out = {}; sides = {}
    for li in range(len(recs)):
        m = li_of == li
        tot = ln[m].sum(); mt = ln[m & matched].sum()
        if tot >= dv['minLine'] and tot > 0 and mt / tot >= dv['minMatchFrac']:
            out[li] = float(np.median(gaps[m & matched]))
            v = float((ln[m & matched] * sgn[m & matched]).sum())
            sides[li] = 1 if v > 0 else (-1 if v < 0 else 0)
    return out, sides

def smooth_chains(recs, div, maxFill=100.0, pct=50):
    """W1b: one gap (so one shoulder / carriageway) along a whole carriageway, no jumps between neighbouring OSM lines.
    (1) a short undetected line (< maxFill m) between two divided lines is divided too; (2) connected divided lines (joined at a node where exactly two
    highway lines end) share one gap = the `pct` percentile (median) of their gaps. Returns the new divided dict."""
    def ends(r):
        P = r[4]; return (round(P[0][0]), round(P[0][1])), (round(P[-1][0]), round(P[-1][1]))
    def length(r):
        P = r[4]; return float(np.hypot(*(P[1:] - P[:-1]).T).sum())
    div = dict(div); E = [ends(r) for r in recs]; L = [length(r) for r in recs]
    for _ in range(2):
        node = collections.defaultdict(list)
        for li, (a, b) in enumerate(E): node[a].append(li); node[b].append(li)
        for li in range(len(recs)):
            if li in div or L[li] >= maxFill: continue
            nb = []
            for n in E[li]:
                o = [x for x in node[n] if x != li]
                if len(o) == 1 and o[0] in div: nb.append(o[0])
            if len(nb) == 2: div[li] = float(np.mean([div[nb[0]], div[nb[1]]]))
    node = collections.defaultdict(list)
    for li, (a, b) in enumerate(E):
        if li in div: node[a].append(li); node[b].append(li)
    par = {li: li for li in div}
    def find(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    for n, ls in node.items():
        if len(ls) == 2 and ls[0] != ls[1]: par[find(ls[0])] = find(ls[1])
    groups = collections.defaultdict(list)
    for li in div: groups[find(li)].append(li)
    out = {}
    for g in groups.values():
        gap = float(np.percentile([div[li] for li in g], pct))
        for li in g: out[li] = gap
    return out

def run(data):
    db = load_db(data); recs = read_lines(data, db['types'])
    div, sides = detect_divided(recs, db['divided'])
    n0 = len(div); div = smooth_chains(recs, div); print('divided lines %d -> %d after chain smoothing' % (n0, len(div)))
    tiles = collections.defaultdict(list); U = db['unit']
    stat = collections.Counter(); km = collections.defaultdict(float); lanes_km = collections.defaultdict(float)
    for li, (key, k, hw, lt, P) in enumerate(recs):
        divided = li in div
        lanes, cw, sh, flags = decide(db, hw, lt, divided, div.get(li))
        side = sides.get(li, 0) if divided else 0
        flags |= db['flags']['partnerLeft'] if side > 0 else (db['flags']['partnerRight'] if side < 0 else 0)
        tiles[key].append([k, lanes, int(round(cw / U)), int(math.floor(sh / U + 1e-9)), flags, int(round(div[li] / U)) if divided else 0])
        L = float(np.hypot(*(P[1:] - P[:-1]).T).sum()) / 1000
        km[(hw, 'divided' if divided else 'single')] += L
        lanes_km[(hw, lanes, 'osm' if flags & db['flags']['osmLanes'] else 'default')] += L
        for name, bit in db['flags'].items():
            if flags & bit: stat[name] += 1
    out = {'v': 2, 'u': U, 'laneW': db['laneW'], 'tiles': tiles, 'minor': db['minor'], 'maxLanesMinor': db['maxLanesMinor']}
    json.dump(out, open(os.path.join(data, 'roads', 'width_hw.json'), 'w'), separators=(',', ':'))
    print('lines', len(recs), 'tiles', len(tiles), 'file KB', os.path.getsize(os.path.join(data, 'roads', 'width_hw.json')) // 1024)
    print('flag counts (lines):', dict(stat))
    print('km by class / divided:'); [print('  %-9s %-8s %7.1f km' % (a, b, v)) for (a, b), v in sorted(km.items())]
    print('km by class / lanes / source:'); [print('  %-9s %d lanes %-7s %7.1f km' % (a, b, c, v)) for (a, b, c), v in sorted(lanes_km.items())]

def selftest():
    db = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'game', 'public', 'data', 'road_width.json')))
    ok = 0; bad = 0
    def chk(name, cond):
        nonlocal ok, bad
        if cond: ok += 1
        else: bad += 1; print('FAIL', name)
    lanes, cw, sh, fl = decide(db, 'trunk', 0, False, None)
    chk('single unknown = 2 lanes 7.3', lanes == 2 and abs(cw - 7.3) < 1e-9 and sh == 1.5 and fl == 0)
    lanes, cw, sh, fl = decide(db, 'trunk', 4, False, None)
    chk('single lanes tag 4 = 14.6', lanes == 4 and abs(cw - 14.6) < 1e-9 and fl == 2)
    lanes, cw, sh, fl = decide(db, 'motorway', 2, True, 20.0)
    chk('divided gap 20 keeps 1.5 m shoulder', abs(sh - 1.5) < 1e-9 and fl == 3)
    lanes, cw, sh, fl = decide(db, 'motorway', 2, True, 10.0)
    chk('divided gap 10 clamps shoulder', abs(sh - 0.95) < 1e-9 and fl & 4 and abs(cw + 2 * sh + 0.8 - 10.0) < 1e-9)
    lanes, cw, sh, fl = decide(db, 'trunk', 3, True, 8.0)
    chk('divided gap 8, 3 lanes: carriageway narrowed, no overlap', cw + 0.8 <= 8.0 + 1e-9 and sh == 0 and fl & 4)
    lanes, cw, sh, fl = decide(db, 'trunk', 7, False, None)
    chk('lanes 7 flagged uncertain', fl & 8)
    # detection: two parallel 300 m lines 10 m apart + one lone line + a line crossing
    recs = [('0_0', 0, 'trunk', 0, np.array([[0, 0], [300, 0]], float)), ('0_0', 1, 'trunk', 0, np.array([[0, 10], [300, 10]], float)),
            ('0_0', 2, 'trunk', 0, np.array([[0, 500], [300, 500]], float)), ('0_0', 3, 'primary', 0, np.array([[150, -200], [150, 200]], float))]
    d, sd = detect_divided(recs, db['divided'])
    chk('pair detected', 0 in d and 1 in d and abs(d[0] - 10) < 1e-6)
    chk('partner sides: line at z=0 has the other on the left (+z), line at z=10 on the right', sd[0] == 1 and sd[1] == -1)
    chk('lone line single', 2 not in d)
    chk('crossing line not divided', 3 not in d)
    # chain smoothing: three connected pieces of one carriageway (gaps 10, 14, 10) + a 40 m undetected piece in between
    A = ('0_0', 0, 'trunk', 0, np.array([[0, 0], [100, 0]], float)); B = ('0_0', 1, 'trunk', 0, np.array([[100, 0], [140, 0]], float)); C = ('0_0', 2, 'trunk', 0, np.array([[140, 0], [300, 0]], float))
    D = ('0_0', 3, 'trunk', 0, np.array([[0, 600], [300, 600]], float))
    sm = smooth_chains([A, B, C, D], {0: 10.0, 2: 14.0})
    chk('short gap line filled', 1 in sm)
    chk('one gap along the chain', len({round(sm[i], 6) for i in (0, 1, 2)}) == 1 and sm[0] <= 14.0)
    chk('unrelated line stays single', 3 not in sm)
    # W2 minor table sanity
    mn = db['minor']
    chk('minor table has the 10 OSM types of the tiles', all(t in mn for t in ['secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'road']))
    chk('minor widths ordered secondary >= tertiary >= unclassified >= residential', all(mn[a]['lanes'] * mn[a]['laneW'] >= mn[b]['lanes'] * mn[b]['laneW'] for a, b in [('secondary', 'tertiary'), ('tertiary', 'unclassified'), ('unclassified', 'residential')]))
    chk('minor carriageway below the 2 lane highway 7.3 m', all(max(v['lanes'] * v['laneW'], v['minCw']) < 7.3 + 1e-9 for v in mn.values()))
    print('selftest %d / %d OK' % (ok, ok + bad)); sys.exit(1 if bad else 0)

if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'run': run(sys.argv[2])
    elif len(sys.argv) >= 2 and sys.argv[1] == 'selftest': selftest()
    else: print(__doc__)
