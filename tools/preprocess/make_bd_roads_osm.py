#!/usr/bin/env python3
"""
Road CENTRE LINES + NAMES from the HOT/OSM roads shapefile (hotosm_bgd_roads_osm_shp, roads_lines.shp/.dbf). Offline tool -> small json in game metres.

  python3 tools/preprocess/make_bd_roads_osm.py <roads_lines base path, no extension> <bd_meta.json> <out json> [level] [tolerance_m]
  level: main (default) = motorway, trunk, primary, secondary, tertiary (+ _link)   |   all = also residential, unclassified, service, track, path ...
  e.g.  python3 tools/preprocess/make_bd_roads_osm.py D:/gis/roads_lines game/public/data/bd_meta.json game/public/data/bd_roads.json main 2

Game classes (same 4 as before): 0 Primary Route (motorway, trunk, primary)  1 Secondary Route (secondary, tertiary)  2 Other road (unclassified, residential, living_street, service, road)  3 Trail (track, path, footway, cycleway, steps ...)
Output: {"classes": [...], "names": ["Dhaka-Sylhet Highway", ...], "lines": [{"c": class, "m": 0, "n": name index (-1 none), "b": 1 if OSM bridge, "l": lanes (0 unknown), "h": OSM highway type index, "p": [x0, z0, dx1, dz1, ...]}]}
Needs only numpy (reads .shp / .dbf itself, streaming: the dbf is 1.4 GB). Name = name_en, else name_latin, else name (Bangla).
"""
import json, os, struct, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_bd_admin import to_utm46

CLASSES = ['Primary Route', 'Secondary Route', 'Other road', 'Trail']
HW = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'road', 'track', 'path', 'footway', 'cycleway', 'steps', 'pedestrian', 'bridleway', 'construction']
CLS = {'motorway': 0, 'trunk': 0, 'primary': 0, 'secondary': 1, 'tertiary': 1, 'unclassified': 2, 'residential': 2, 'living_street': 2, 'service': 2, 'road': 2,
       'track': 3, 'path': 3, 'footway': 3, 'cycleway': 3, 'steps': 3, 'pedestrian': 3, 'bridleway': 3}
MAIN = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary'}

def read_dbf_fields(f):
    h = f.read(32); n = struct.unpack('<I', h[4:8])[0]; hl, rl = struct.unpack('<HH', h[8:12])
    fields, off = {}, 1
    while True:
        b = f.read(32)
        if b[0] == 0x0D: break
        fields[b[:11].split(b'\0')[0].decode()] = (off, b[16]); off += b[16]
    return n, hl, rl, fields

def rdp(p, tol):
    n = len(p)
    if n <= 2: return np.arange(n)
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True
    st = [(0, n - 1)]
    while st:
        i, j = st.pop()
        if j - i < 2: continue
        a, b = p[i], p[j]; s = p[i + 1:j]
        dx, dy = b[0] - a[0], b[1] - a[1]; ln = np.hypot(dx, dy)
        d = np.hypot(s[:, 0] - a[0], s[:, 1] - a[1]) if ln < 1e-9 else np.abs(dx * (s[:, 1] - a[1]) - dy * (s[:, 0] - a[0])) / ln
        k = int(np.argmax(d))
        if d[k] > tol: m = i + 1 + k; keep[m] = True; st.append((i, m)); st.append((m, j))
    return np.nonzero(keep)[0]

def main():
    base, meta_path, out_path = sys.argv[1:4]
    level = sys.argv[4] if len(sys.argv) > 4 else 'main'
    tol = float(sys.argv[5]) if len(sys.argv) > 5 else 2.0
    e0, n0 = json.load(open(meta_path))['originUtm46N']
    # pass 1: the dbf (streaming) -> which records, class, name, lanes, bridge
    f = open(base + '.dbf', 'rb'); n, hl, rl, fl = read_dbf_fields(f); f.seek(hl)
    def col(r, k): o, ln = fl[k]; return r[o:o + ln].decode('utf8', 'ignore').strip()
    info = {}; names, nidx = [], {}
    idx = 0
    while idx < n:
        buf = f.read(rl * 20000)
        if not buf: break
        for i in range(0, len(buf) - rl + 1, rl):
            r = buf[i:i + rl]
            h = col(r, 'highway'); base_h = h[:-5] if h.endswith('_link') else h
            if base_h in CLS and (level == 'all' or base_h in MAIN):
                nm = col(r, 'name_en') or col(r, 'name_latin') or col(r, 'name')
                ni = -1
                if nm:
                    ni = nidx.get(nm)
                    if ni is None: ni = nidx[nm] = len(names); names.append(nm)
                try: lanes = int(float(col(r, 'lanes').split(';')[0]))
                except ValueError: lanes = 0
                br = col(r, 'bridge'); bridge = 1 if br in ('yes', 'viaduct', 'movable') else 0
                info[idx] = (CLS[base_h], ni, bridge, min(lanes, 12), HW.index(base_h))
            idx += 1
    print('selected', len(info), 'of', idx, 'names', len(names))
    # pass 2: the shp
    buf = open(base + '.shp', 'rb').read(); pos = 100; k = 0; lines = []; npts = 0; km = [0.0] * 4
    while pos + 8 <= len(buf):
        _, clen = struct.unpack('>ii', buf[pos:pos + 8]); body = pos + 8; pos = body + clen * 2
        meta = info.get(k); k += 1
        if meta is None: continue
        st = struct.unpack('<i', buf[body:body + 4])[0]
        if st == 0: continue
        npart, npt = struct.unpack('<ii', buf[body + 36:body + 44])
        parts = np.frombuffer(buf, '<i4', npart, body + 44)
        pts = np.frombuffer(buf, '<f8', npt * 2, body + 44 + 4 * npart).reshape(npt, 2)
        ends = list(parts[1:]) + [npt]
        for a, b in zip(parts, ends):
            part = pts[a:b]
            if len(part) < 2: continue
            e, nn = to_utm46(part[:, 0], part[:, 1])
            xy = np.stack([e - e0, n0 - nn], 1)
            keep = rdp(xy, tol); gx, gz = np.round(xy[keep, 0]).astype(np.int64), np.round(xy[keep, 1]).astype(np.int64)
            ok = np.ones(len(gx), bool); ok[1:] = (np.diff(gx) != 0) | (np.diff(gz) != 0); gx, gz = gx[ok], gz[ok]
            if len(gx) < 2: continue
            c, ni, br, lanes, hi = meta
            km[c] += float(np.hypot(np.diff(gx), np.diff(gz)).sum()) / 1000
            p = np.empty(len(gx) * 2, np.int64); p[0], p[1] = gx[0], gz[0]; p[2::2], p[3::2] = np.diff(gx), np.diff(gz)
            d = {'c': c, 'm': 0, 'h': hi, 'p': p.tolist()}
            if ni >= 0: d['n'] = ni
            if br: d['b'] = 1
            if lanes: d['l'] = lanes
            lines.append(d); npts += len(gx)
    json.dump({'classes': CLASSES, 'highway': HW, 'names': names, 'lines': lines}, open(out_path, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(f'{len(lines)} lines, {npts} points, km per class {[(CLASSES[i], round(km[i])) for i in range(4)]}, {os.path.getsize(out_path)/1e6:.1f} MB')

if __name__ == '__main__':
    main()
