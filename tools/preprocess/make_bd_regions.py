#!/usr/bin/env python3
"""
Region polygons for the "where am I" readout (Step 2c-HUD). Offline tool: Division_Boundary shapefile -> small json in game metres.

  python3 tools/preprocess/make_bd_regions.py <BD_Map folder> <bd_meta.json> <out json>
  (pip install pyshp shapely)

Uses the same game coordinates as make_bd_terrain.py: x = E - originE, z = originN - N (UTM 46N), metres.
Output: {"level": "division", "names": [...], "polys": [[ [ring of x,z,x,z,...], ...holes ], ...per name... ]}
Polygons are simplified (tolerance 60 m) and rounded to 1 m, so borders are good to ~100 m: fine for a name label, NOT for gameplay borders.
Districts: the shapefiles given so far have divisions only (8). When a district shapefile arrives, run this with it (level "district").
"""
import json, sys, os
import shapefile
from shapely.geometry import shape
from shapely.ops import unary_union

bd_dir, meta_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
layer = sys.argv[4] if len(sys.argv) > 4 else 'Division_Boundary'
field = sys.argv[5] if len(sys.argv) > 5 else 'Division'
level = sys.argv[6] if len(sys.argv) > 6 else 'division'
TOL = 60.0
meta = json.load(open(meta_path))
E0, N0 = meta['originUtm46N']

r = shapefile.Reader(os.path.join(bd_dir, layer))
fi = [f[0] for f in r.fields[1:]].index(field)
by = {}
for sr in r.shapeRecords():
    by.setdefault(str(sr.record[fi]).strip(), []).append(shape(sr.shape.__geo_interface__).buffer(0))

def ring(coords):
    out = []
    for x, y in coords:
        out += [round(x - E0), round(N0 - y)]
    return out

names, polys, npts = [], [], 0
for name in sorted(by):
    g = unary_union(by[name]).simplify(TOL, preserve_topology=True)
    parts = []
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon' or p.is_empty:
            continue
        rings = [ring(p.exterior.coords)] + [ring(i.coords) for i in p.interiors]
        parts.append(rings)
        npts += sum(len(x) // 2 for x in rings)
    names.append(name); polys.append(parts)
json.dump({'level': level, 'names': names, 'polys': polys}, open(out_path, 'w'), separators=(',', ':'))
print(level, names, 'points', npts, 'bytes', os.path.getsize(out_path))
