#!/usr/bin/env python3
"""
SH-3b: Shimabari union ROADS into the union package (category r).  Format: docs/SHIMABARI_PACKAGE_BN.md, rules: docs/SHIMABARI_REF_BN.md 2a / 2b.

  python3 tools/preprocess/make_shimabari_roads.py        # rewrites ONLY category r of every union chunk (other categories kept)

Source = the OSM road tiles the game already uses (game/public/data/roads/r_<ix>_<iz>.json, game metres, p = [x0, z0, dx1, dz1, ...]).
Kept: every road part inside the union polygon + EDGE_M m outside (the embankment fades out over that distance, same as the satellite fade).
Every line is cut so that a piece lies in ONE chunk (it also gets the first point of the next chunk, so pieces join): the game then needs only the
neighbour chunk files to know every road near a chunk. All values are ESTIMATES (e = 1): class from the OSM highway type, width from the game
road classes (Config.roadLines.surface.halfWidth), crown height from SHIMABARI_REF_BN.md 2a.
Needs numpy + cv2 (mask).
"""
import json, os, math, sys
import numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__))
from make_shimabari_pkg import Package, union_chunks, DATA, ROOT, CHUNK, chunk_of

ROADS = os.path.join(ROOT, 'game', 'public', 'data', 'roads')
EDGE_M = 160.0      # keep roads this far outside the union
FADE_M = 120.0      # the embankment height fades to 0 over this many metres outside the union (same as Config.shimabari.fadeM); stored per point as `hs` (0..1)
MAX_SEG = 60.0      # long segments are cut so the chunk split / mask test are accurate
CELL = 20.0
HALF_W = [8, 4.5, 3.5, 2]                  # = Config.roadLines.surface.halfWidth (Primary, Secondary, Other, Trail)
CROWN = [1.8, 1.0, 0.5, 0.2]               # m above the surrounding ground, per k (2a)
# OSM highway index (roads/index.json 'highway') -> k
H2K = {0: 0, 1: 0, 2: 1, 3: 1, 4: 1, 5: 2, 6: 2, 7: 2, 8: 2, 9: 2, 17: 2}


def road_k(c, h):
    if h is not None and h in H2K:
        return H2K[h]
    if h is not None:
        return 3
    return min(max(c, 0), 3)


def main():
    ring = json.load(open(os.path.join(DATA, 'sat_lines.json')))['union_polygon'][0]
    xs = [p[0] for p in ring]; zs = [p[1] for p in ring]
    x0 = min(xs) - EDGE_M - 100; z0 = min(zs) - EDGE_M - 100
    x1 = max(xs) + EDGE_M + 100; z1 = max(zs) + EDGE_M + 100
    W = int(math.ceil((x1 - x0) / CELL)) + 1; H = int(math.ceil((z1 - z0) / CELL)) + 1
    m = np.zeros((H, W), np.uint8)
    pts = np.array([[(x - x0) / CELL, (z - z0) / CELL] for x, z in ring], np.float32).round().astype(np.int32)
    cv2.fillPoly(m, [pts], 1)
    dist = cv2.distanceTransform((1 - m).astype(np.uint8), cv2.DIST_L2, 3) * CELL   # metres outside the union (0 inside)

    def outside_m(x, z):
        i = int(round((x - x0) / CELL)); j = int(round((z - z0) / CELL))
        return float(dist[j, i]) if 0 <= i < W and 0 <= j < H else 1e9

    def inside(x, z):
        return outside_m(x, z) <= EDGE_M

    def taper(x, z):
        t = min(1.0, max(0.0, outside_m(x, z) / FADE_M))
        return 1 - t * t * (3 - 2 * t)

    idx = json.load(open(os.path.join(ROADS, 'index.json')))
    T = idx['tile']
    have = set(idx['tiles'])
    pk = Package(); pk.read_existing()
    for cc in pk.chunks.values():
        cc['r'] = []  # category r is rebuilt from scratch every run; the other categories stay
    stats = {'lines': 0, 'pieces': 0, 'm': 0.0, 'k': [0, 0, 0, 0], 'bridge': 0}
    for ix in range(int(math.floor(x0 / T)), int(math.floor(x1 / T)) + 1):
        for iz in range(int(math.floor(z0 / T)), int(math.floor(z1 / T)) + 1):
            key = '%d_%d' % (ix, iz)
            if key not in have:
                continue
            tile = json.load(open(os.path.join(ROADS, 'r_%s.json' % key)))
            names = tile.get('names', [])
            for ln in tile['lines']:
                p = ln['p']
                # absolute points, long segments cut
                pl = [(p[0], p[1])]  # later (x, z, taper)
                x, z = p[0], p[1]
                for i in range(2, len(p) - 1, 2):
                    nx, nz = x + p[i], z + p[i + 1]
                    n = max(1, int(math.ceil(math.hypot(nx - x, nz - z) / MAX_SEG)))
                    for s in range(1, n + 1):
                        pl.append((x + (nx - x) * s / n, z + (nz - z) * s / n))
                    x, z = nx, nz
                c = ln.get('c', 2)
                k = road_k(c, ln.get('h'))
                pl = [(a, b, taper(a, b)) for a, b in pl]
                feat = {'k': k, 'w': round(2 * HALF_W[min(c, 3)], 1), 'h': CROWN[k], 'e': 1}
                if ln.get('b'):
                    feat['br'] = 1
                if ln.get('n', -1) is not None and ln.get('n', -1) >= 0 and ln['n'] < len(names):
                    feat['n'] = names[ln['n']]
                # runs: consecutive points inside the mask and in the same chunk (+ the first point of the next run joins the pieces)
                cur = []; cur_ch = None; got = False
                def flush():
                    nonlocal cur, got
                    if len(cur) >= 2:
                        f = dict(feat); f['p'] = [v for q in cur for v in q[:2]]
                        ts = [round(q[2], 2) for q in cur]
                        if min(ts) < 1:
                            f['hs'] = ts
                        pk.put('r', f)
                        stats['pieces'] += 1; stats['k'][k] += 1
                        stats['m'] += sum(math.hypot(cur[i + 1][0] - cur[i][0], cur[i + 1][1] - cur[i][1]) for i in range(len(cur) - 1))
                        if feat.get('br'): stats['bridge'] += 1
                        got = True
                    cur = []
                for q in pl:
                    if not inside(q[0], q[1]):
                        flush(); cur_ch = None
                        continue
                    ch = chunk_of(q[0], q[1])
                    if cur and ch != cur_ch:
                        cur.append(q); flush(); cur = [q]; cur_ch = ch   # join: the piece ends on the first point of the next chunk
                    else:
                        cur.append(q); cur_ch = ch
                flush()
                if got:
                    stats['lines'] += 1
    n = pk.write(union_chunks())
    print('roads into the package: %d lines -> %d pieces, %.1f km, per k %s, %d OSM bridge pieces; %d chunk files written' % (stats['lines'], stats['pieces'], stats['m'] / 1000, stats['k'], stats['bridge'], n))


if __name__ == '__main__':
    main()
