#!/usr/bin/env python3
"""
RD-2  CITY ZONE RASTER (whole country, offline).  Used by make_road_profiles.py (roads in a city sit almost at ground level).

city factor 0..1 per 500 m cell = max of
  1. ROAD DENSITY: km of OSM road per km2 (all road tiles), smoothed (gaussian, sigma 1 cell), smoothstep between design zones.city.densFrom and densFull
     (calibrated: big cities 13-27 km/km2, village land up to ~6, Shimabari ~5.6 -> not a city)
  2. NAMED CITIES: a disc of radius r (km, design zones.city.discs) with a soft edge (1.3 r), a safety net where the OSM road data is thin.
The HILL factor is NOT made here: it is read straight from bd_b.png (R = hill height above the valley floor, 5 m steps) by make_road_profiles.py.

  python3 tools/preprocess/make_road_zones.py game/public/data

Output: <data dir>/roads/city_zone.png (uint8 0..255 = city factor, north-up, same origin as bd_meta.json x0 / z0, cell 500 m) + city_zone.json (cell, cols, rows, x0, z0).
Needs numpy, scipy, pillow, pyproj (pip install pyproj).  Everything here is an ESTIMATE; edit road_design.json -> zones and run again.
"""
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DESIGN = os.path.join(HERE, '..', '..', 'game', 'public', 'data', 'road_design.json')
CELL = 500.0

def smoothstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / max(b - a, 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)

def density(data_dir, meta):
    """km of road per km2 on the 500 m grid."""
    x0, z0 = meta['x0'], meta['z0']
    cols = int(round(meta['cols'] * meta['cell'] / CELL)); rows = int(round(meta['rows'] * meta['cell'] / CELL))
    dens = np.zeros((rows, cols), np.float64)
    idx = json.load(open(os.path.join(data_dir, 'roads', 'index.json')))
    for k in idx['tiles']:
        d = json.load(open(os.path.join(data_dir, 'roads', f'r_{k}.json')))
        for L in d['lines']:
            p = np.array(L['p'], np.int64)
            x = np.cumsum(p[0::2]).astype(float); z = np.cumsum(p[1::2]).astype(float)
            if len(x) < 2: continue
            mx = (x[1:] + x[:-1]) / 2; mz = (z[1:] + z[:-1]) / 2; w = np.hypot(np.diff(x), np.diff(z))
            i = np.floor((mx - x0) / CELL).astype(int); j = np.floor((mz - z0) / CELL).astype(int)
            ok = (i >= 0) & (i < cols) & (j >= 0) & (j < rows)
            np.add.at(dens, (j[ok], i[ok]), w[ok])
    return dens / 1000.0 / (CELL * CELL / 1e6), cols, rows

def discs(meta, cities, shape):
    """Named-city factor: 1 inside r km, falls to 0 at 1.3 r."""
    from pyproj import Transformer
    tr = Transformer.from_crs(4326, 32646, always_xy=True); O = meta['originUtm46N']
    rows, cols = shape
    gx = meta['x0'] + (np.arange(cols) + 0.5) * CELL; gz = meta['z0'] + (np.arange(rows) + 0.5) * CELL
    X, Z = np.meshgrid(gx, gz)
    out = np.zeros(shape)
    for c in cities:
        E, N = tr.transform(c['lon'], c['lat']); cx = E - O[0]; cz = -(N - O[1]); r = c['r'] * 1000.0
        d = np.hypot(X - cx, Z - cz)
        out = np.maximum(out, 1.0 - smoothstep(r, r * 1.3, d))
    return out

def build(data_dir, design_path=None):
    design = json.load(open(design_path or DEFAULT_DESIGN)); zc = design['zones']['city']
    meta = json.load(open(os.path.join(data_dir, 'bd_meta.json')))
    dens, cols, rows = density(data_dir, meta)
    ds = gaussian_filter(dens, 1.0)
    f_dens = smoothstep(zc['densFrom'], zc['densFull'], ds)
    f_disc = discs(meta, zc['discs'], ds.shape)
    f = np.maximum(f_dens, f_disc)
    img = np.round(f * 255).astype(np.uint8)
    Image.fromarray(img).save(os.path.join(data_dir, 'roads', 'city_zone.png'), optimize=True)
    json.dump({'cell': CELL, 'cols': cols, 'rows': rows, 'x0': meta['x0'], 'z0': meta['z0']}, open(os.path.join(data_dir, 'roads', 'city_zone.json'), 'w'))
    print(f'city zone: {cols} x {rows} cells, city (>0.5) {100 * (f > 0.5).mean():.2f} % of the map, {(f > 0.5).sum() * CELL * CELL / 1e6:.0f} km2 (density part {(f_dens > 0.5).sum() * CELL * CELL / 1e6:.0f} km2, named discs {(f_disc > 0.5).sum() * CELL * CELL / 1e6:.0f} km2)')
    return f

if __name__ == '__main__':
    if len(sys.argv) < 2: print(__doc__); sys.exit(1)
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
