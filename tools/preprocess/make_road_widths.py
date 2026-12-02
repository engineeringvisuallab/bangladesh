#!/usr/bin/env python3
"""W1 road width engine (highways first). Reads public/data/roads/r_*.json (OSM road tiles) + public/data/road_width.json (width database)
and writes public/data/roads/width_hw.json: one record per motorway / trunk / primary LINE (index = position in the tile file).

Record: [lineIdx, lanes, carriagewayU, shoulderU, flags]   (U = 0.1 m; flags: 1 divided, 2 lanes from data, 4 clamped by the gap to the other carriageway, 8 lane tag > 4 = uncertain)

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
    matched = np.zeros(len(S), bool); gaps = np.full(len(S), np.nan)
    for i in range(len(S)):
        cx, cz = int(mid[i, 0] // cell), int(mid[i, 1] // cell); best = None
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for j in grid.get((cx + a, cz + b), ()):
                    if li_of[j] == li_of[i]: continue
                    dx, dz = mid[i, 0] - mid[j, 0], mid[i, 1] - mid[j, 1]
                    if abs(dx * dirv[j, 0] + dz * dirv[j, 1]) > ln[j] / 2 + 5: continue
                    perp = abs(-dx * dirv[j, 1] + dz * dirv[j, 0])
                    if perp < dv['minGap'] or perp > dv['maxGap']: continue
                    if abs(dirv[i, 0] * dirv[j, 0] + dirv[i, 1] * dirv[j, 1]) < dv['minParallel']: continue
                    if best is None or perp < best: best = perp
        if best is not None: matched[i] = True; gaps[i] = best
    out = {}
    for li in range(len(recs)):
        m = li_of == li
        tot = ln[m].sum(); mt = ln[m & matched].sum()
        if tot >= dv['minLine'] and tot > 0 and mt / tot >= dv['minMatchFrac']:
            out[li] = float(np.median(gaps[m & matched]))
    return out

def run(data):
    db = load_db(data); recs = read_lines(data, db['types'])
    div = detect_divided(recs, db['divided'])
    tiles = collections.defaultdict(list); U = db['unit']
    stat = collections.Counter(); km = collections.defaultdict(float); lanes_km = collections.defaultdict(float)
    for li, (key, k, hw, lt, P) in enumerate(recs):
        divided = li in div
        lanes, cw, sh, flags = decide(db, hw, lt, divided, div.get(li))
        tiles[key].append([k, lanes, int(round(cw / U)), int(math.floor(sh / U + 1e-9)), flags])
        L = float(np.hypot(*(P[1:] - P[:-1]).T).sum()) / 1000
        km[(hw, 'divided' if divided else 'single')] += L
        lanes_km[(hw, lanes, 'osm' if flags & db['flags']['osmLanes'] else 'default')] += L
        for name, bit in db['flags'].items():
            if flags & bit: stat[name] += 1
    out = {'v': 1, 'u': U, 'laneW': db['laneW'], 'tiles': tiles}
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
    d = detect_divided(recs, db['divided'])
    chk('pair detected', 0 in d and 1 in d and abs(d[0] - 10) < 1e-6)
    chk('lone line single', 2 not in d)
    chk('crossing line not divided', 3 not in d)
    print('selftest %d / %d OK' % (ok, ok + bad)); sys.exit(1 if bad else 0)

if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'run': run(sys.argv[2])
    elif len(sys.argv) >= 2 and sys.argv[1] == 'selftest': selftest()
    else: print(__doc__)
