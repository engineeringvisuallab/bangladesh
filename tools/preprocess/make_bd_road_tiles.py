#!/usr/bin/env python3
"""
OSM roads -> TILES (the game loads only the tiles near the player, like it loads terrain chunks).

  python3 tools/preprocess/make_bd_road_tiles.py <roads_lines base path, no extension> <bd_meta.json> <out dir> [tolerance_m] [tile_m]
  e.g.  python3 tools/preprocess/make_bd_road_tiles.py D:/gis/roads_lines game/public/data/bd_meta.json game/public/data/roads 2 5000

Output: <out dir>/index.json  { "tile": 5000, "classes": [...], "highway": [...], "tiles": ["ix_iz", ...] }
        <out dir>/r_<ix>_<iz>.json  { "names": [...], "lines": [{ c, m, h, n, b, l, p }] }   (ix = floor(x / tile), iz = floor(z / tile), game metres, z south)
Same line format as make_bd_roads_osm.py. A line that crosses a tile edge is CUT at the edge (every piece belongs to exactly one tile).
Classes 0 / 1 / 2 only (motorway .. tertiary, unclassified, residential, living_street, service, road). Trails (track, path, footway ...) are left out (the game has them off).
"""
import json, math, os, struct, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_bd_admin import to_utm46
from make_bd_roads_osm import CLASSES, CLS, HW, read_dbf_fields, rdp

def split(xy, T):
    """Cut a polyline at the tile edges: list of ((ix, iz), [points])."""
    tx = np.floor(xy[:, 0] / T).astype(np.int64); tz = np.floor(xy[:, 1] / T).astype(np.int64)
    if (tx == tx[0]).all() and (tz == tz[0]).all(): return [((int(tx[0]), int(tz[0])), xy)]
    pieces, cur, tcur = [], None, None
    for i in range(len(xy) - 1):
        a, b = xy[i], xy[i + 1]; ts = [0.0, 1.0]
        for ax in (0, 1):
            lo, hi = (a[ax], b[ax]) if a[ax] <= b[ax] else (b[ax], a[ax])
            k = math.floor(lo / T) + 1
            while k * T < hi:
                ts.append((k * T - a[ax]) / (b[ax] - a[ax])); k += 1
        ts.sort()
        for u, v in zip(ts, ts[1:]):
            if v - u < 1e-9: continue
            pu, pv = a + (b - a) * u, a + (b - a) * v; m = (pu + pv) / 2
            tm = (math.floor(m[0] / T), math.floor(m[1] / T))
            if tm != tcur:
                if cur is not None and len(cur) >= 2: pieces.append((tcur, np.array(cur)))
                cur, tcur = [pu], tm
            cur.append(pv)
    if cur is not None and len(cur) >= 2: pieces.append((tcur, np.array(cur)))
    return pieces

def main():
    base, meta_path, out_dir = sys.argv[1:4]
    tol = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
    T = int(sys.argv[5]) if len(sys.argv) > 5 else 5000
    e0, n0 = json.load(open(meta_path))['originUtm46N']
    os.makedirs(out_dir, exist_ok=True)
    f = open(base + '.dbf', 'rb'); n, hl, rl, fl = read_dbf_fields(f); f.seek(hl)
    def col(r, k): o, ln = fl[k]; return r[o:o + ln].decode('utf8', 'ignore').strip()
    info = {}; idx = 0
    while idx < n:
        buf = f.read(rl * 20000)
        if not buf: break
        for i in range(0, len(buf) - rl + 1, rl):
            r = buf[i:i + rl]; h = col(r, 'highway'); bh = h[:-5] if h.endswith('_link') else h
            if CLS.get(bh, 3) <= 2:
                nm = col(r, 'name_en') or col(r, 'name_latin') or col(r, 'name')
                try: lanes = int(float(col(r, 'lanes').split(';')[0]))
                except ValueError: lanes = 0
                info[idx] = (CLS[bh], nm, 1 if col(r, 'bridge') in ('yes', 'viaduct', 'movable') else 0, min(lanes, 12), HW.index(bh))
            idx += 1
    print('selected', len(info), 'of', idx, flush=True)
    buf = open(base + '.shp', 'rb').read(); pos = 100; k = 0; tiles = {}; km = [0.0] * 3; npts = 0; seen = 0
    tmp = os.path.join(out_dir, '_tmp'); os.makedirs(tmp, exist_ok=True)
    def flush():
        # the pieces go to a temporary file per tile (keeps the memory small: the whole country is 500 k lines)
        for (ix, iz), items in tiles.items():
            with open(os.path.join(tmp, f'{ix}_{iz}.ndjson'), 'a', encoding='utf-8') as fo:
                for (c, nm, br, lanes, hi), p in items:
                    fo.write(json.dumps([c, nm, br, lanes, hi, p.tolist()], ensure_ascii=False, separators=(',', ':')) + '\n')
        tiles.clear()
    while pos + 8 <= len(buf):
        _, clen = struct.unpack('>ii', buf[pos:pos + 8]); body = pos + 8; pos = body + clen * 2
        meta = info.get(k); k += 1
        if meta is None: continue
        seen += 1
        if seen % 20000 == 0: flush(); print(seen, flush=True)
        if struct.unpack('<i', buf[body:body + 4])[0] == 0: continue
        npart, npt = struct.unpack('<ii', buf[body + 36:body + 44])
        parts = np.frombuffer(buf, '<i4', npart, body + 44)
        pts = np.frombuffer(buf, '<f8', npt * 2, body + 44 + 4 * npart).reshape(npt, 2)
        ends = list(parts[1:]) + [npt]
        for a, b in zip(parts, ends):
            if b - a < 2: continue
            e, nn = to_utm46(pts[a:b, 0], pts[a:b, 1])
            xy = np.stack([e - e0, n0 - nn], 1)
            xy = xy[rdp(xy, tol)]
            for tile, pp in split(xy, T):
                gx, gz = np.round(pp[:, 0]).astype(np.int64), np.round(pp[:, 1]).astype(np.int64)
                ok = np.ones(len(gx), bool); ok[1:] = (np.diff(gx) != 0) | (np.diff(gz) != 0); gx, gz = gx[ok], gz[ok]
                if len(gx) < 2: continue
                p = np.empty(len(gx) * 2, np.int32); p[0], p[1] = gx[0], gz[0]; p[2::2], p[3::2] = np.diff(gx), np.diff(gz)
                tiles.setdefault(tile, []).append((meta, p)); npts += len(gx)
                km[meta[0]] += float(np.hypot(np.diff(gx), np.diff(gz)).sum()) / 1000
    flush()
    total = 0; keys = []
    for fn in sorted(os.listdir(tmp)):
        ix, iz = fn[:-7].split('_')
        names, nidx, lines = [], {}, []
        for line in open(os.path.join(tmp, fn), encoding='utf-8'):
            c, nm, br, lanes, hi, p = json.loads(line)
            d = {'c': c, 'm': 0, 'h': hi, 'p': p}
            if nm:
                ni = nidx.get(nm)
                if ni is None: ni = nidx[nm] = len(names); names.append(nm)
                d['n'] = ni
            if br: d['b'] = 1
            if lanes: d['l'] = lanes
            lines.append(d)
        path = os.path.join(out_dir, f'r_{ix}_{iz}.json')
        json.dump({'names': names, 'lines': lines}, open(path, 'w'), separators=(',', ':'), ensure_ascii=False)
        total += os.path.getsize(path); keys.append(f'{ix}_{iz}'); os.remove(os.path.join(tmp, fn))
    os.rmdir(tmp)
    json.dump({'tile': T, 'classes': CLASSES, 'highway': HW, 'tiles': sorted(keys)}, open(os.path.join(out_dir, 'index.json'), 'w'), separators=(',', ':'))
    print(f'{len(keys)} tiles, {npts} points, km {[round(x) for x in km]}, {total / 1e6:.1f} MB (before gzip)')

if __name__ == '__main__':
    main()
