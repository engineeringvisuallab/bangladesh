#!/usr/bin/env python3
"""
AIRPORT FROM A SATELLITE IMAGE (offline, step A1: Hazrat Shahjalal International Airport, Dhaka).
Input: one georeferenced screenshot (north-up, two pins with UTM 46N coordinates; the user's image is kept in data/sites/) + the hand-read layout below
(pixel coordinates of the ORIGINAL 8000 x 4787 image). The image itself is NOT used by the game, only the data file this tool writes.
  python3 tools/preprocess/make_airport_from_image.py data/sites/dac_airport_ref.jpg game/public/data
Output: game/public/data/sites/dac_airport.json (+ sites/index.json):
  pad       airfield polygon (game m), one flat height (median DEM inside, m) and a blend width: the terrain is levelled there
  paved     grid turned to the runway axis (cell m, origin, axis): rows of digits 0 none / 1 asphalt / 2 concrete, read from the image colours
            (grey + low colour = paved, dark = asphalt, light = concrete; labels / planes / specks cleaned)
  runway    centre line ends (thresholds), width, shoulders, overrun (m)
  buildings polygons (game m) + height + roof colour + kind (terminal, concourse, hangar, cargo, tower, tank)
Everything is an ESTIMATE read from the picture (e:1): sizes +- 5..10 m, heights guessed from the kind of building.
Needs numpy, scipy, pillow.
"""
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from make_road_profiles import Dem

# ---- georeference: pin TIPS (original pixels) + their UTM 46N labels (from the image)
PIN_A = (1302, 4645, 233344.00, 2637270.11)   # SW pin
PIN_B = (5721, 511, 237920.77, 2641372.24)    # NE pin
# ---- hand-read layout (original pixels)
AIRFIELD = [(1708, 1140), (1816, 1032), (2176, 744), (2205, 638), (2428, 636), (2788, 600), (2896, 816), (2985, 1080), (3100, 1330), (3225, 1490), (3230, 1540), (3472, 1788), (3760, 1968),
            (3904, 2112), (4150, 2250), (4480, 2616), (4624, 2832), (4696, 3120), (4700, 3500), (4560, 3560), (4408, 3822), (3940, 3858), (3904, 4200), (3724, 4200), (3631, 3940), (1760, 1380)]   # west side: about 150 m west of the runway centre line (the town of Baunia is outside)
RUNWAY = {'a': (1916, 1328), 'b': (3752, 3852), 'width': 45.0, 'shoulder': 7.5, 'overrun': 60.0, 'names': ['14', '32']}
BUILDINGS = [  # kind, height m, roof rgb, polygon (original px)
    ('terminal3', 24, (0.86, 0.84, 0.80), [(3906, 2392), (4039, 2287), (4200, 2330), (4452, 2654), (4470, 2880), (4312, 2964)]),
    ('terminal', 18, (0.88, 0.89, 0.93), [(3432, 2008), (3456, 1992), (3500, 2040), (3556, 1996), (3596, 1996), (3640, 2044), (3628, 2076), (3680, 2092), (3708, 2192), (3652, 2272), (3600, 2244), (3504, 2148)]),
    ('concourse', 12, (0.30, 0.31, 0.33), [(3412, 2002), (3432, 1990), (3672, 2330), (3652, 2344)]),
    ('hangar', 18, (0.45, 0.47, 0.52), [(2627, 780), (2681, 753), (2969, 1077), (2924, 1113)]),
    ('hangar', 20, (0.36, 0.42, 0.58), [(2924, 1221), (2978, 1194), (3077, 1320), (3023, 1356)]),
    ('cargo', 14, (0.82, 0.82, 0.80), [(3041, 1437), (3122, 1392), (3203, 1491), (3122, 1545)]),
    ('hangar', 16, (0.55, 0.57, 0.60), [(2222, 654), (2384, 654), (2384, 762), (2222, 762)]),
    ('hangar', 16, (0.55, 0.57, 0.60), [(2474, 672), (2600, 672), (2600, 771), (2474, 771)]),
]
TOWER = (3632, 1820, 48.0)          # control tower: x px, y px, height m (ESTIMATE: round building seen next to the terminal)
TANKS = [(4372 + 40 * i, 3300 + 50 * j, 9.0, 10.0) for j in range(2) for i in range(4)]   # fuel farm: x px, y px, radius m, height m
CELL = 3.0

def in_poly(poly, X, Z):
    """Even-odd ray test, vectorised over the arrays X, Z."""
    ins = np.zeros(X.shape, bool); n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]; x2, z2 = poly[(i + 1) % n]
        if z1 == z2: continue
        c = ((z1 > Z) != (z2 > Z)) & (X < x1 + (Z - z1) * (x2 - x1) / (z2 - z1)); ins ^= c
    return ins

def main(img, data):
    meta = json.load(open(os.path.join(data, 'bd_meta.json'))); O = meta['originUtm46N']
    pxA, pyA, EA, NA = PIN_A; pxB, pyB, EB, NB = PIN_B
    sx = (EB - EA) / (pxB - pxA); sy = (NA - NB) / (pyB - pyA)
    G = lambda px, py: (EA + (px - pxA) * sx - O[0], -((NA - (py - pyA) * sy) - O[1]))
    P = lambda x, z: ((x + O[0] - EA) / sx + pxA, (NA - (-z + O[1])) / sy + pyA)
    rw = RUNWAY; ax, az = G(*rw['a']); bx, bz = G(*rw['b']); L = math.hypot(bx - ax, bz - az); ux, uz = (bx - ax) / L, (bz - az) / L
    print(f'pixel size {sx:.4f} x {sy:.4f} m, runway {L:.0f} m between the thresholds, bearing {math.degrees(math.atan2(ux, -uz)) % 360:.1f} deg (true)')
    poly = [G(*p) for p in AIRFIELD]
    # grid along the runway axis: u = along (ux, uz), v = right of it (-uz, ux)
    vx, vz = -uz, ux
    us = [(x - ax) * ux + (z - az) * uz for x, z in poly]; vs = [(x - ax) * vx + (z - az) * vz for x, z in poly]
    u0, u1, v0, v1 = math.floor(min(us)), math.ceil(max(us)), math.floor(min(vs)), math.ceil(max(vs))
    cols = int((u1 - u0) / CELL) + 1; rows = int((v1 - v0) / CELL) + 1
    im = np.asarray(Image.open(img).convert('RGB')).astype(float); H, W = im.shape[:2]
    r, g, b = im[..., 0], im[..., 1], im[..., 2]; sat = im.max(2) - im.min(2); lum = 0.3 * r + 0.59 * g + 0.11 * b
    paved = (sat < 30) & (lum > 60) & (lum < 235) & ~((g > r + 6) & (g > b + 4)) & (r - b < np.where(lum < 135, 8, 20))   # neutral grey (asphalt a little blue, concrete a little warm; dirt and dry grass are browner: r - b > 20)
    # map labels (white letters with a black rim), pins and icons are not ground: those pixels are skipped and the cell takes its class from the nearest cells
    white = (lum > 215) & (sat < 30); black = lum < 45
    overlay = ndi.binary_dilation(white, iterations=3) & ndi.binary_dilation(black, iterations=3)
    overlay = ndi.binary_dilation(overlay, iterations=4)
    # sample 3 x 3 points per cell
    U, V = np.meshgrid(u0 + (np.arange(cols) + 0.5) * CELL, v0 + (np.arange(rows) + 0.5) * CELL)
    frac = np.zeros((rows, cols)); lsum = np.zeros((rows, cols)); valid = np.zeros((rows, cols))
    for du in (-1, 0, 1):
        for dv in (-1, 0, 1):
            X = ax + (U + du) * ux + (V + dv) * vx; Z = az + (U + du) * uz + (V + dv) * vz
            px, py = P(X, Z); pi = np.clip(np.round(px).astype(int), 0, W - 1); pj = np.clip(np.round(py).astype(int), 0, H - 1)
            ok_ = ~overlay[pj, pi]; valid += ok_; frac += paved[pj, pi] & ok_; lsum += lum[pj, pi] * (paved[pj, pi] & ok_)
    X = ax + U * ux + V * vx; Z = az + U * uz + V * vz
    inside = in_poly(poly, X, Z)
    pv = (frac >= np.maximum(1, valid * 5 / 9)) & (valid > 0)
    lost = valid < 3   # under a label: copy the nearest readable cell
    if lost.any():
        _, (ii, jj) = ndi.distance_transform_edt(lost, return_indices=True); pv = pv[ii, jj]; frac = np.where(lost, frac[ii, jj], frac); lsum = np.where(lost, lsum[ii, jj], lsum)
    pv &= inside
    pv = ndi.binary_closing(pv, iterations=2) & inside
    lab, n = ndi.label(~pv); sz = ndi.sum(~pv, lab, range(1, n + 1))   # holes (labels, planes) up to 900 m2 are filled
    pv |= np.isin(lab, [i + 1 for i, s in enumerate(sz) if s * CELL * CELL < 900]) & inside
    pv = ndi.binary_opening(pv, iterations=2)
    lab, n = ndi.label(pv); sz = ndi.sum(pv, lab, range(1, n + 1))     # specks under 3000 m2 go
    pv &= np.isin(lab, [i + 1 for i, s in enumerate(sz) if s * CELL * CELL >= 3000])
    ml = np.where(frac > 0, lsum / np.maximum(frac, 1), 0); ml = ndi.median_filter(ml, 5)
    cls = np.where(pv, np.where(ml < 135, 1, 2), 0).astype(np.uint8)
    # the runway strip (with shoulders and overrun) is always asphalt: labels / glare must not leave grass on it
    hwS = rw['width'] / 2 + rw['shoulder'] + CELL
    cls[(U >= -rw['overrun'] - CELL) & (U <= L + rw['overrun'] + CELL) & (np.abs(V) <= hwS) & inside] = 1
    # buildings / tanks are not paved ground (their roofs looked grey)
    def gpoly(pts): return [G(*p) for p in pts]
    blds = []
    for kind, h, col, pts in BUILDINGS:
        gp = gpoly(pts); blds.append({'kind': kind, 'h': h, 'roof': col, 'p': [[round(x, 1), round(z, 1)] for x, z in gp]})
        cls[in_poly(gp, X, Z)] = 2
    tx, tz = G(TOWER[0], TOWER[1])
    tanks = [{'x': round(G(px_, py_)[0], 1), 'z': round(G(px_, py_)[1], 1), 'r': rr, 'h': hh} for px_, py_, rr, hh in TANKS]
    dem = Dem(data); hs = dem.height(X[inside], Z[inside]); padY = float(np.median(hs))
    out = {'v': 1, 'id': 'dac_airport', 'name': 'Hazrat Shahjalal International Airport', 'e': 1,
           'source': 'user satellite screenshot (Google Earth style), georeferenced by two UTM 46N pins; layout hand-read, paved surface from colours; ESTIMATES',
           'pad': {'y': round(padY, 2), 'blend': 60.0, 'poly': [[round(x, 1), round(z, 1)] for x, z in poly]},
           'paved': {'cell': CELL, 'ax': round(ax, 2), 'az': round(az, 2), 'ux': round(ux, 6), 'uz': round(uz, 6), 'u0': u0, 'v0': v0, 'cols': cols, 'rows': rows,
                     'c': [''.join(str(int(v)) for v in row) for row in cls]},
           'runway': {'a': [round(ax, 2), round(az, 2)], 'b': [round(bx, 2), round(bz, 2)], 'width': rw['width'], 'shoulder': rw['shoulder'], 'overrun': rw['overrun'], 'names': rw['names']},
           'buildings': blds, 'tower': {'x': round(tx, 1), 'z': round(tz, 1), 'h': TOWER[2]}, 'tanks': tanks}
    os.makedirs(os.path.join(data, 'sites'), exist_ok=True)
    json.dump(out, open(os.path.join(data, 'sites', 'dac_airport.json'), 'w'), separators=(',', ':'))
    ip = os.path.join(data, 'sites', 'index.json'); idx = json.load(open(ip)) if os.path.exists(ip) else {'sites': []}
    if 'dac_airport' not in idx['sites']: idx['sites'].append('dac_airport')
    json.dump(idx, open(ip, 'w'))
    print(f'pad y {padY:.2f} m (DEM {hs.min():.1f}..{hs.max():.1f}), grid {cols} x {rows} cells of {CELL} m, paved {int((cls == 1).sum() * CELL * CELL / 1e4)} ha asphalt + {int((cls == 2).sum() * CELL * CELL / 1e4)} ha concrete, '
          f'centre x {np.mean([p[0] for p in poly]):.0f} z {np.mean([p[1] for p in poly]):.0f}, size {os.path.getsize(os.path.join(data, "sites", "dac_airport.json")) // 1024} KB')
    if os.environ.get('AIRPORT_PREVIEW'):   # preview in image space: the class colours over the picture
        x0_, y0_ = map(int, np.min([P(*q) for q in poly], 0)); x1_, y1_ = map(int, np.max([P(*q) for q in poly], 0))
        jj_, ii_ = np.mgrid[y0_:y1_:2, x0_:x1_:2]; gx, gz = G(ii_, jj_)
        uu = ((gx - ax) * ux + (gz - az) * uz - u0) / CELL; vv = ((gx - ax) * vx + (gz - az) * vz - v0) / CELL
        ci = np.clip(uu.astype(int), 0, cols - 1); ri = np.clip(vv.astype(int), 0, rows - 1); k = cls[ri, ci]
        base = im[y0_:y1_:2, x0_:x1_:2] * 0.55; base[k == 1] = (40, 40, 200); base[k == 2] = (230, 120, 230)
        Image.fromarray(base.astype(np.uint8)).resize(((x1_ - x0_) // 4, (y1_ - y0_) // 4)).save(os.environ['AIRPORT_PREVIEW'])

if __name__ == '__main__':
    if len(sys.argv) < 3: print(__doc__); sys.exit(1)
    main(sys.argv[1], sys.argv[2])
