#!/usr/bin/env python3
"""
Place list for the "0 key" travel box (Step 2e-GOTO): Division > District > Thana > Union, each with a CENTRE point in game metres.
Offline tool, numpy only. Reads the simplified polygons the game already ships (bd_regions / bd_districts / bd_thanas / bd_unions .json).

  python3 tools/preprocess/make_bd_places.py game/public/data game/public/data/bd_places.json

Centre = area centroid of the biggest part; if that point is not inside the polygon (bent shape, hole) the middle of the longest inside stretch
of the horizontal line through the centroid. Parent = the parent polygon that holds the child's centre (the shapefile codes are not shipped).
Output: {"divisions": [[name, x, z]], "districts": [[name, parent, x, z]], "thanas": [...], "unions": [...]}  (parent = index one list up).
"""
import json, os, sys
import numpy as np

def rings_of(f, parts):
    out = []
    for rings in parts:
        rs = []
        for r in rings:
            a = np.array(r, float)
            if f.get('enc') == 'delta':
                a[0::2] = np.cumsum(a[0::2]); a[1::2] = np.cumsum(a[1::2])
            rs.append(a.reshape(-1, 2))
        out.append(rs)
    return out

def area(r):
    x, y = r[:, 0], r[:, 1]
    return float((x * np.roll(y, -1) - np.roll(x, -1) * y).sum() / 2)

def centroid(r):
    x, y = r[:, 0], r[:, 1]; x2, y2 = np.roll(x, -1), np.roll(y, -1); cr = x * y2 - x2 * y; a = cr.sum() / 2
    if abs(a) < 1e-9: return float(x.mean()), float(y.mean())
    return float(((x + x2) * cr).sum() / (6 * a)), float(((y + y2) * cr).sum() / (6 * a))

def in_ring(r, px, py):
    x, y = r[:, 0], r[:, 1]; x2, y2 = np.roll(x, -1), np.roll(y, -1)
    m = (y > py) != (y2 > py)
    if not m.any(): return False
    xc = (x2[m] - x[m]) * (py - y[m]) / (y2[m] - y[m]) + x[m]
    return int((px < xc).sum()) % 2 == 1

def inside(part, px, py):
    return in_ring(part[0], px, py) and not any(in_ring(h, px, py) for h in part[1:])

def centre_of(parts):
    part = max(parts, key=lambda p: abs(area(p[0])))
    cx, cy = centroid(part[0])
    if inside(part, cx, cy): return cx, cy
    xs = []
    for r in part:
        a, b = r, np.roll(r, -1, axis=0)
        m = (a[:, 1] > cy) != (b[:, 1] > cy)
        t = (cy - a[m, 1]) / (b[m, 1] - a[m, 1]); xs += list(a[m, 0] + t * (b[m, 0] - a[m, 0]))
    xs.sort(); best = (-1.0, cx)
    for i in range(0, len(xs) - 1, 2):
        if xs[i + 1] - xs[i] > best[0]: best = (xs[i + 1] - xs[i], (xs[i] + xs[i + 1]) / 2)
    return best[1], cy

def load(path):
    f = json.load(open(path, encoding='utf-8'))
    return f['names'], [rings_of(f, p) for p in f['polys']]

def holder(parents, x, z):
    """index of the parent polygon holding (x, z); the nearest centre-wise fallback if it lies in a gap."""
    for i, parts in enumerate(parents):
        for part in parts:
            ex = part[0]
            if x < ex[:, 0].min() or x > ex[:, 0].max() or z < ex[:, 1].min() or z > ex[:, 1].max(): continue
            if inside(part, x, z): return i
    return None

def main():
    folder, out_path = sys.argv[1:3]
    lv = [load(os.path.join(folder, f)) for f in ('bd_regions.json', 'bd_districts.json', 'bd_thanas.json', 'bd_unions.json')]
    # a few tiny regions have no polygon left after simplification: they cannot be placed, so they are left out of the list
    keep = [[i for i, p in enumerate(polys) if p] for _, polys in lv]
    lv = [([names[i] for i in k], [polys[i] for i in k]) for (names, polys), k in zip(lv, keep)]
    centres = [[centre_of(p) for p in polys] for _, polys in lv]
    res = {'divisions': [[lv[0][0][i], int(round(x)), int(round(z))] for i, (x, z) in enumerate(centres[0])]}
    for k, key in ((1, 'districts'), (2, 'thanas'), (3, 'unions')):
        rows, miss = [], 0
        for i, (x, z) in enumerate(centres[k]):
            par = holder(lv[k - 1][1], x, z)
            if par is None:   # centre in a gap between simplified borders: take the parent with the nearest centre
                miss += 1
                d = [(x - px) ** 2 + (z - pz) ** 2 for px, pz in centres[k - 1]]; par = int(np.argmin(d))
            rows.append([lv[k][0][i], par, int(round(x)), int(round(z))])
        res[key] = rows
        print(key, len(rows), 'parent by nearest centre:', miss)
    json.dump(res, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('written', out_path, os.path.getsize(out_path), 'bytes')

if __name__ == '__main__':
    main()
