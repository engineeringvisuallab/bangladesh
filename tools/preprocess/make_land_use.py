#!/usr/bin/env python3
"""
B4  LAND USE RASTER (whole country, offline): which land is RESIDENTIAL (abasik) and which is commercial, derived from the OSM road MIX.
There is NO land-use polygon layer in the data, so this is an ESTIMATE: a neighbourhood full of `residential` / `living_street` / `service` streets is housing,
main roads (motorway .. tertiary) carry the shops, offices and banks.

Per 500 m cell (same grid as city_zone.png): road length (km per km2) in three groups, gaussian smoothed (sigma 0.7 cell):
  R = residential streets (residential, living_street, service)   G = main roads (motorway .. tertiary)   B = other roads (unclassified, road, track)
Encoded uint8 = density / 30 km per km2 x 255. The game computes  residential share = R / (R + G + 0.5 B).

  python3 tools/preprocess/make_land_use.py game/public/data
Output: roads/land_use.png (RGB, north-up like city_zone.png) + roads/land_use.json.  Needs numpy, scipy, pillow.
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

CELL = 500.0
SCALE = 30.0
GROUPS = {'residential': 0, 'living_street': 0, 'service': 0,
          'motorway': 1, 'trunk': 1, 'primary': 1, 'secondary': 1, 'tertiary': 1,
          'unclassified': 2, 'road': 2, 'track': 2}

def build(data_dir):
    meta = json.load(open(os.path.join(data_dir, 'bd_meta.json')))
    x0, z0 = meta['x0'], meta['z0']
    cols = int(round(meta['cols'] * meta['cell'] / CELL)); rows = int(round(meta['rows'] * meta['cell'] / CELL))
    dens = np.zeros((3, rows, cols), np.float64)
    idx = json.load(open(os.path.join(data_dir, 'roads', 'index.json'))); HW = idx['highway']
    grp = [GROUPS.get(h, -1) for h in HW]
    for k in idx['tiles']:
        f = os.path.join(data_dir, 'roads', f'r_{k}.json')
        if not os.path.exists(f): continue
        for L in json.load(open(f))['lines']:
            g = grp[L['h']] if 0 <= L.get('h', -1) < len(grp) else -1
            if g < 0: continue   # footways, paths, steps ... say nothing about land use
            p = np.array(L['p'], np.int64)
            x = np.cumsum(p[0::2]).astype(float); z = np.cumsum(p[1::2]).astype(float)
            if len(x) < 2: continue
            mx = (x[1:] + x[:-1]) / 2; mz = (z[1:] + z[:-1]) / 2; w = np.hypot(np.diff(x), np.diff(z))
            i = np.floor((mx - x0) / CELL).astype(int); j = np.floor((mz - z0) / CELL).astype(int)
            ok = (i >= 0) & (i < cols) & (j >= 0) & (j < rows)
            np.add.at(dens[g], (j[ok], i[ok]), w[ok])
    dens = dens / 1000.0 / (CELL * CELL / 1e6)
    sm = np.stack([gaussian_filter(dens[c], 0.7) for c in range(3)])
    img = np.clip(np.round(sm / SCALE * 255), 0, 255).astype(np.uint8)
    Image.fromarray(np.stack([img[0], img[1], img[2]], axis=2), 'RGB').save(os.path.join(data_dir, 'roads', 'land_use.png'), optimize=True)
    json.dump({'cell': CELL, 'cols': cols, 'rows': rows, 'x0': x0, 'z0': z0, 'scale': SCALE}, open(os.path.join(data_dir, 'roads', 'land_use.json'), 'w'))
    tot = sm.sum(axis=0); share = np.where(tot > 0.5, sm[0] / np.maximum(sm[0] + sm[1] + 0.5 * sm[2], 1e-9), 0)
    city = tot > 6.0
    print(f'land use: {cols} x {rows} cells; built-up (> 6 km/km2) {city.sum()} cells = {city.sum() * CELL * CELL / 1e6:.0f} km2')
    print(f'  residential share > 0.6 in {((share > 0.6) & city).sum() / max(city.sum(), 1) * 100:.0f} % of built-up cells; < 0.3 in {((share < 0.3) & city).sum() / max(city.sum(), 1) * 100:.0f} %')

if __name__ == '__main__':
    if len(sys.argv) < 2: print(__doc__); sys.exit(1)
    build(sys.argv[1])
