#!/usr/bin/env python3
"""
Road CENTRE LINES from the BGD_roads shapefile (Step 2d-ROADS). Offline tool: polyline shapefile (WGS84 lon/lat) -> small json in game metres.

  python3 tools/preprocess/make_bd_roads.py <BGD_roads base path, no extension> <bd_meta.json> <out json>
  e.g. python3 tools/preprocess/make_bd_roads.py D:/gis/BGD_roads game/public/data/bd_meta.json game/public/data/bd_roads.json

Needs only numpy (reads the .shp / .dbf itself; projection = UTM 46N, same as make_bd_admin.py / geo/GameGeo.ts).
The shapefile has NO road name and NO road number: only RTT_DESCRI (Primary / Secondary / Unknown), MED_DESCRI (median) and F_CODE_DES (Road / Trail).
Output: {"classes": ["Primary Route", ...], "lines": [{"c": class index, "m": median 0 none / 1 yes / 2 unknown, "p": [x0, z0, dx1, dz1, ...]}]}
(one entry per part; integer metres, delta coded; points are NOT simplified: the layer is already coarse, 9442 points for the whole country).
"""
import json, os, struct, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_bd_admin import read_dbf, to_utm46

CLASSES = ['Primary Route', 'Secondary Route', 'Other road', 'Trail']

def read_polylines(path):
    buf = open(path, 'rb').read(); pos, out = 100, []
    while pos + 8 <= len(buf):
        _, clen = struct.unpack('>ii', buf[pos:pos + 8]); body = pos + 8; pos = body + clen * 2
        st = struct.unpack('<i', buf[body:body + 4])[0]
        if st == 0: out.append([]); continue
        if st not in (3, 13, 23): raise SystemExit(f'not a polyline shapefile (type {st})')
        npart, npt = struct.unpack('<ii', buf[body + 36:body + 44])
        parts = np.frombuffer(buf, '<i4', npart, body + 44)
        pts = np.frombuffer(buf, '<f8', npt * 2, body + 44 + 4 * npart).reshape(npt, 2)
        ends = list(parts[1:]) + [npt]
        out.append([pts[a:b] for a, b in zip(parts, ends)])
    return out

def klass(row):
    if row.get('F_CODE_DES', '') == 'Trail': return 3
    r = row.get('RTT_DESCRI', '')
    return 0 if r == 'Primary Route' else 1 if r == 'Secondary Route' else 2

def main():
    base, meta_path, out_path = sys.argv[1:4]
    e0, n0 = json.load(open(meta_path))['originUtm46N']
    recs = read_polylines(base + '.shp'); rows = read_dbf(base + '.dbf')
    assert len(recs) == len(rows)
    lines, npts, km = [], 0, [0.0] * 4
    for rec, row in zip(recs, rows):
        med = {'Without Median': 0, 'With Median': 1}.get(row.get('MED_DESCRI', ''), 2)
        c = klass(row)
        for part in rec:
            if len(part) < 2: continue
            e, n = to_utm46(part[:, 0], part[:, 1])
            gx, gz = np.round(e - e0).astype(np.int64), np.round(n0 - n).astype(np.int64)
            keep = np.ones(len(gx), bool); keep[1:] = (np.diff(gx) != 0) | (np.diff(gz) != 0)
            gx, gz = gx[keep], gz[keep]
            if len(gx) < 2: continue
            km[c] += float(np.hypot(np.diff(gx), np.diff(gz)).sum()) / 1000
            p = np.empty(len(gx) * 2, np.int64); p[0], p[1] = gx[0], gz[0]; p[2::2], p[3::2] = np.diff(gx), np.diff(gz)
            lines.append({'c': c, 'm': med, 'p': p.tolist()}); npts += len(gx)
    json.dump({'classes': CLASSES, 'lines': lines}, open(out_path, 'w'), separators=(',', ':'))
    print(f'{len(lines)} lines, {npts} points, km per class {[(CLASSES[i], round(km[i])) for i in range(4)]}, {os.path.getsize(out_path)} bytes')

if __name__ == '__main__':
    main()
