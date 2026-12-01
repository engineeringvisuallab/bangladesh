#!/usr/bin/env python3
"""
BUS STOPS from the HOT/OSM roads POINT shapefile (hotosm_bgd_roads_osm_shp.zip -> roads_points.shp/.dbf, highway = bus_stop). Offline tool -> small json in game metres.

  python3 tools/preprocess/make_bd_busstops.py <roads_points base path, no extension> <bd_meta.json> <out json>
  e.g. python3 tools/preprocess/make_bd_busstops.py data/busstops/roads_points game/public/data/bd_meta.json game/public/data/bd_busstops.json

Same projection and origin as roads / railways (game x = E - e0, game z = n0 - N, UTM 46N).
Output: {"names": [...], "stops": [x0, z0, n0, x1, z1, n1, ...]}  (n = index into names, -1 = no name; name = name_en, else name_latin, else name).
NOTE: these are bus STOPS (roadside). Big bus terminals (amenity=bus_station) are NOT in this file.
"""
import json, os, struct, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_bd_admin import to_utm46

def main():
    base, meta, out = sys.argv[1:4]
    e0, n0 = json.load(open(meta))['originUtm46N']
    f = open(base + '.dbf', 'rb'); h = f.read(32); n = struct.unpack('<I', h[4:8])[0]; hl, rl = struct.unpack('<HH', h[8:12])
    fl, off = {}, 1
    while True:
        b = f.read(32)
        if b[0] == 0x0D: break
        fl[b[:11].split(b'\0')[0].decode()] = (off, b[16]); off += b[16]
    f.seek(hl)
    def col(r, k): o, ln = fl[k]; return r[o:o + ln].decode('utf8', 'ignore').strip()
    shp = open(base + '.shp', 'rb').read()
    assert struct.unpack('<i', shp[32:36])[0] == 1, 'not a point shapefile'
    assert len(shp) == 100 + n * 28, 'unexpected point record size'
    xy = np.frombuffer(shp, dtype=np.dtype([('h', '>i8'), ('t', '<i4'), ('x', '<f8'), ('y', '<f8')]), count=n, offset=100)
    names, nidx, keep, nm = [], {}, [], []
    for i in range(n):
        r = f.read(rl)
        if col(r, 'highway') != 'bus_stop': continue
        s = col(r, 'name_en') or col(r, 'name_latin') or col(r, 'name')
        if s and s not in nidx: nidx[s] = len(names); names.append(s)
        keep.append(i); nm.append(nidx[s] if s else -1)
    k = np.array(keep)
    e, nn = to_utm46(xy['x'][k], xy['y'][k])
    flat = []
    for x, z, m in zip(np.round(e - e0, 1), np.round(n0 - nn, 1), nm): flat += [float(x), float(z), int(m)]
    json.dump({'names': names, 'stops': flat}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(f'{len(keep)} bus stops ({len(names)} distinct names), {os.path.getsize(out) // 1024} KB -> {out}')

if __name__ == '__main__': main()
