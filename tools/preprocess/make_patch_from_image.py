#!/usr/bin/env python3
"""
PATCH FROM A SATELLITE IMAGE (offline). One georeferenced screenshot (north-up, two pins with UTM 46N coordinates) -> a small DATA file for the game. The image itself is NOT used by the game.
  python3 tools/preprocess/make_patch_from_image.py <image.jpg> <patch-id> <pxA,pyA,E_A,N_A> <pxB,pyB,E_B,N_B> game/public/data
  e.g.  s.jpg uttara_1 67,63,232784.68,2643496.71 1797,1537,235015.00,2641612.00 game/public/data
Output: patches/<id>.json  (10 m cells, game metres) with per-cell rows of digit strings:
  c  class   0 other / unknown   1 built-up land   2 water   3 trees / park / open green
  d  built density 0..9 (share of the cell covered by roofs, x10 %, roads removed)
  h  storeys 0..9, a = 10 (0 = none). ESTIMATE from the shadow share of the roofs: LOW confidence, calibrated to the common Uttara range (about 3 to 10 storeys).
Everything here is an ESTIMATE read from colours (water = dark smooth areas, green = trees, dark thin areas = shadows). Roads come from the game road tiles.
Needs numpy, scipy, pillow.
"""
import json, os, sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi

CELL = 10.0

def main(img, pid, A, B, data):
    meta = json.load(open(os.path.join(data, 'bd_meta.json'))); O = meta['originUtm46N']
    pxA, pyA, EA, NA = A; pxB, pyB, EB, NB = B
    sx = (EB - EA) / (pxB - pxA); sy = (NA - NB) / (pyB - pyA)           # m per pixel (x, y)
    to_game = lambda px, py: (EA + (px - pxA) * sx - O[0], -((NA - (py - pyA) * sy) - O[1]))
    to_px = lambda x, z: ((x + O[0] - EA) / sx + pxA, (NA - (-z + O[1])) / sy + pyA)
    im = np.asarray(Image.open(img).convert('RGB')).astype(float); H, W = im.shape[:2]
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    lum = 0.3 * r + 0.59 * g + 0.11 * b
    overlay = ((r > 170) & (g < 70) & (b < 70)) | ((r > 190) & (g > 180) & (b < 130)) | ((r > 225) & (g > 225) & (b > 225))   # red labels, yellow road highlight, white text
    overlay = ndi.binary_dilation(overlay, iterations=2)
    def lstd(a, k):
        m = ndi.uniform_filter(a, k); return np.sqrt(np.maximum(ndi.uniform_filter(a * a, k) - m * m, 0))
    sd = lstd(lum, 9); exg = 2 * g - r - b
    w0 = ndi.binary_opening((lum < 105) & (sd < 7) & ~overlay & (exg < 25), structure=np.ones((5, 5)))
    lab, n = ndi.label(w0); sz = ndi.sum(w0, lab, range(1, n + 1))
    water = ndi.binary_closing(np.isin(lab, [i + 1 for i, s in enumerate(sz) if s > 2500]), iterations=3)
    veg = ndi.binary_opening((exg > 8) & (lum < 150) & ~water & ~overlay, iterations=1)
    shadow = (lum < 70) & ~water & ~veg & ~overlay
    # cell grid in game metres
    x0, z0 = to_game(0, 0); x1, z1 = to_game(W, H)
    x0 = np.floor(x0 / CELL) * CELL; z0 = np.floor(z0 / CELL) * CELL
    cols = int((x1 - x0) // CELL) + 1; rows = int((z1 - z0) // CELL) + 1
    # roads (game tiles) -> mask on the cell grid
    road = np.zeros((rows, cols), bool)
    idx = json.load(open(os.path.join(data, 'roads', 'index.json')))
    for k in idx['tiles']:
        f = os.path.join(data, 'roads', f'r_{k}.json')
        if not os.path.exists(f): continue
        for L in json.load(open(f))['lines']:
            hn = idx['highway'][L['h']] if 0 <= L.get('h', -1) < len(idx['highway']) else ''
            if hn in ('footway', 'path', 'steps', 'cycleway', 'pedestrian', 'bridleway'): continue
            p = np.array(L['p'], np.int64); x = np.cumsum(p[0::2]).astype(float); z = np.cumsum(p[1::2]).astype(float)
            if x.max() < x0 or x.min() > x0 + cols * CELL or z.max() < z0 or z.min() > z0 + rows * CELL: continue
            hw = {'motorway': 9, 'trunk': 9, 'primary': 7, 'secondary': 6, 'tertiary': 5}.get(hn, 3.2)
            for i in range(len(x) - 1):
                n_ = max(2, int(np.hypot(x[i + 1] - x[i], z[i + 1] - z[i]) / 3))
                for t in np.linspace(0, 1, n_):
                    cx = x[i] + (x[i + 1] - x[i]) * t; cz = z[i] + (z[i + 1] - z[i]) * t
                    c0 = int((cx - hw - x0) // CELL); c1 = int((cx + hw - x0) // CELL); r0 = int((cz - hw - z0) // CELL); r1 = int((cz + hw - z0) // CELL)
                    road[max(0, r0):max(0, r1 + 1), max(0, c0):max(0, c1 + 1)] = True
    # sample the masks at 4x4 sub-points per cell
    def frac(mask):
        acc = np.zeros((rows, cols))
        for a in range(4):
            for bb in range(4):
                gx = x0 + (np.arange(cols) + (a + 0.5) / 4) * CELL; gz = z0 + (np.arange(rows) + (bb + 0.5) / 4) * CELL
                GX, GZ = np.meshgrid(gx, gz); PX, PY = to_px(GX, GZ)
                ok = (PX >= 0) & (PX < W - 1) & (PY >= 0) & (PY < H - 1)
                v = np.zeros((rows, cols)); v[ok] = mask[PY[ok].astype(int), PX[ok].astype(int)]
                acc += v / 16
        return acc
    fw, fv, fs, fo = frac(water), frac(veg), frac(shadow), frac(overlay)
    inside = frac(np.ones((H, W), bool)) > 0.99
    # roof share = what is neither water, trees, road nor overlay
    free = np.clip(1 - fw - fv - fo, 0, 1)
    roof = np.where(road, np.clip(free - 0.55, 0, 1) * 0.6, free)
    dens = ndi.gaussian_filter(roof, 0.8)
    cls = np.zeros((rows, cols), np.uint8)
    cls[(dens > 0.18)] = 1
    cls[fv > 0.5] = 3
    cls[fw > 0.45] = 2
    cls[~inside] = 0
    # storeys from the shadow share around the built cells (low confidence)
    sh = ndi.gaussian_filter(fs, 1.5)
    built = (cls == 1) & (dens > 0.25)
    q = np.percentile(sh[built], [5, 25, 50, 75, 95]) if built.any() else [0, 0, 0, 0, 1]
    xs = [0] + list(q) + [q[-1] * 1.25 + 1e-6]
    ys = [2, 3, 4.5, 6, 8, 10, 10]
    st = np.interp(sh, xs, ys)
    st = np.where(cls == 1, np.round(st), 0)
    # villa/low-rise belts: very sparse roofs stay low
    st = np.where((cls == 1) & (dens < 0.35), np.minimum(st, 3), st)
    D = np.clip(np.round(dens * 10), 0, 9).astype(int); D[cls != 1] = 0
    ch = lambda v: '0123456789a'[int(v)]
    out = {'id': pid, 'cell': CELL, 'cols': cols, 'rows': rows, 'x0': float(x0), 'z0': float(z0),
           'source': 'screenshot (Google Earth style satellite view), georeferenced by two UTM 46N pins', 'confidence': 'low: colours + shadows, estimate',
           'c': [''.join(str(int(v)) for v in row) for row in cls], 'd': [''.join(str(int(v)) for v in row) for row in D], 'h': [''.join(ch(v) for v in row) for row in st]}
    os.makedirs(os.path.join(data, 'patches'), exist_ok=True)
    json.dump(out, open(os.path.join(data, 'patches', pid + '.json'), 'w'), separators=(',', ':'))
    tot = inside.sum()
    print(f'{pid}: {cols} x {rows} cells of {CELL:.0f} m, game x {x0:.0f}..{x0 + cols * CELL:.0f}, z {z0:.0f}..{z0 + rows * CELL:.0f}')
    print(f'  built {100 * (cls == 1).sum() / tot:.0f} %  water {100 * (cls == 2).sum() / tot:.0f} %  trees/park {100 * (cls == 3).sum() / tot:.0f} %  mean roof share (built) {dens[cls == 1].mean():.2f}')
    print('  storeys histogram (built):', {k: int((st == k).sum()) for k in range(2, 11)})
    return cls, D, st

if __name__ == '__main__':
    if len(sys.argv) < 6: print(__doc__); sys.exit(1)
    A = [float(v) for v in sys.argv[3].split(',')]; B = [float(v) for v in sys.argv[4].split(',')]
    main(sys.argv[1], sys.argv[2], A, B, sys.argv[5])
