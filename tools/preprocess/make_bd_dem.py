#!/usr/bin/env python3
"""
Real elevation (Copernicus GLO-90 GeoTIFF, WGS84 lon/lat) -> game rasters.  Step DEM (v0.23)

  python3 tools/preprocess/make_bd_dem.py <dem.tif> <game/public/data>

Needs numpy, scipy, pillow, tifffile (NO pyproj / gdal: the UTM 46N maths is done here, Kruger series, mm accurate).
Reads  <out>/bd_meta.json (grid + origin) and <out>/bd_a.png, <out>/bd_b.png (kept, only the R channel of bd_b.png is replaced).
Writes <out>/bd_dem.bin   zlib stream, cell = meta.cell / 2 (125 m), same top-left corner as bd_a.png. Heights q = round((h + 20) * 10) as uint16 (0.1 m steps, -20 .. 6513 m),
                          coded as 2D differences (d = q[j,i] - q[j,i-1] - q[j-1,i] + q[j-1,i-1], int16 wrap), stored as two byte planes (all high bytes, then all low bytes) and zlib compressed.
                          The browser reads it with DecompressionStream('deflate') (BdDem.ts).
       <out>/bd_b.png     R = hill height (m / 5) = DEM minus the local valley floor (replaces the old approximate hill zones; G, B unchanged)
       <out>/bd_meta.json adds  "dem": {file, cell, offset, scale, filter}   and a new note.
Filter (the Copernicus DEM is a DSM: it includes trees and buildings):
  1. grey opening 3x3 (removes features narrower than ~270 m: single trees, houses) + gaussian sigma 0.8 px
  2. flat country (local relief < ~3 m in a ~900 m window) is smoothed more (sigma 3 px = 375 m): the 90 m DSM noise of +-1 m has no meaning there; hills keep full detail
  3. more than 6 km outside the playable area (foreign mountains nobody can walk to, no chunk is built there) the height is smoothed (sigma 6 px), ramped in over 6..10 km: keeps the file small
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import tifffile

Image.MAX_IMAGE_PIXELS = None
A, F = 6378137.0, 1 / 298.257223563
K0, E0F, LON0 = 0.9996, 500000.0, np.radians(93.0)
n = F / (2 - F)
AA = A / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
BETA = [n / 2 - 2 * n**2 / 3 + 37 * n**3 / 96 - n**4 / 360, n**2 / 48 + n**3 / 15 - 437 * n**4 / 1440, 17 * n**3 / 480 - 37 * n**4 / 840, 4397 * n**4 / 161280]
DELTA = [2 * n - 2 * n**2 / 3 - 2 * n**3 + 116 * n**4 / 45, 7 * n**2 / 3 - 8 * n**3 / 5 - 227 * n**4 / 45, 56 * n**3 / 15 - 136 * n**4 / 35, 4279 * n**4 / 630]
ALPHA = [n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16 + 41 * n**4 / 180, 13 * n**2 / 48 - 3 * n**3 / 5 + 557 * n**4 / 1440, 61 * n**3 / 240 - 103 * n**4 / 140, 49561 * n**4 / 161280]

def utm_inv(E, N):
    """UTM 46N (E, N in m) -> (lon, lat) in degrees."""
    xi, eta = N / (K0 * AA), (E - E0F) / (K0 * AA)
    xi2, eta2 = xi.copy(), eta.copy()
    for j, b in enumerate(BETA, 1):
        xi2 -= b * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
        eta2 -= b * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    chi = np.arcsin(np.sin(xi2) / np.cosh(eta2))
    phi = chi.copy()
    for j, d in enumerate(DELTA, 1): phi += d * np.sin(2 * j * chi)
    lam = LON0 + np.arctan2(np.sinh(eta2), np.cos(xi2))
    return np.degrees(lam), np.degrees(phi)

def utm_fwd(lon, lat):
    lam, phi = np.radians(lon) - LON0, np.radians(lat)
    q = 2 * np.sqrt(n) / (1 + n)
    t = np.sinh(np.arctanh(np.sin(phi)) - q * np.arctanh(q * np.sin(phi)))
    xi, eta = np.arctan2(t, np.cos(lam)), np.arctanh(np.sin(lam) / np.sqrt(1 + t * t))
    E, N = eta.copy(), xi.copy()
    for j, a in enumerate(ALPHA, 1):
        E += a * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
        N += a * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
    return E0F + K0 * AA * E, K0 * AA * N

def main():
    tif, out = sys.argv[1], sys.argv[2]
    meta = json.load(open(os.path.join(out, 'bd_meta.json')))
    oe, on = meta['originUtm46N']
    # self test of the projection
    lo, la = utm_inv(np.array([oe]), np.array([on])); print('game origin = lon %.5f lat %.5f (documented: about 89.542 E, 22.836 N)' % (lo[0], la[0]))
    e2, n2 = utm_fwd(np.array([89.0]), np.array([23.5])); l2, a2 = utm_inv(e2, n2); print('round trip error: %.2e deg' % max(abs(l2[0] - 89.0), abs(a2[0] - 23.5)))

    tf = tifffile.TiffFile(tif); pg = tf.pages[0]
    sx, sy = pg.tags[33550].value[:2]; tp = pg.tags[33922].value
    pt = pg.tags[34735].value; keys = {pt[i]: pt[i + 3] for i in range(4, len(pt), 4)}
    point = keys.get(1025, 1) == 2  # RasterPixelIsPoint: the tie point is the CENTRE of pixel (0, 0)
    lon0 = tp[3] + (0 if point else sx / 2); lat0 = tp[4] - (0 if point else sy / 2)
    img = Image.open(tif); dem = np.asarray(img, dtype=np.float32); rows, cols = dem.shape
    print('DEM %dx%d, pixel %.6f deg, first pixel centre lon %.5f lat %.5f, PixelIsPoint=%s' % (cols, rows, sx, lon0, lat0, point))
    print('DEM lon %.3f..%.3f lat %.3f..%.3f, height %.1f..%.1f' % (lon0, lon0 + (cols - 1) * sx, lat0 - (rows - 1) * sy, lat0, dem.min(), dem.max()))

    # DSM clean-up: single trees / houses
    dem = ndi.grey_opening(dem, size=3)
    dem = ndi.gaussian_filter(dem, 0.8)

    cell = meta['cell'] / 2.0
    gc, gr = meta['cols'] * 2, meta['rows'] * 2
    x0, z0 = meta['x0'], meta['z0']
    h = np.zeros((gr, gc), np.float32)
    xs = x0 + (np.arange(gc) + 0.5) * cell
    outside = 0
    for r0 in range(0, gr, 200):
        r1 = min(gr, r0 + 200)
        zs = z0 + (np.arange(r0, r1) + 0.5) * cell
        X, Z = np.meshgrid(xs, zs)
        lon, lat = utm_inv(oe + X, on - Z)
        u = (lon - lon0) / sx; v = (lat0 - lat) / sy
        outside += int(((u < 0) | (u > cols - 1) | (v < 0) | (v > rows - 1)).sum())
        h[r0:r1] = ndi.map_coordinates(dem, [v, u], order=1, mode='nearest').astype(np.float32)
    print('game grid %dx%d @ %.0f m, cells outside the DEM: %d' % (gc, gr, cell, outside))

    a = np.asarray(Image.open(os.path.join(out, 'bd_a.png')).convert('RGBA')).astype(np.float32)
    b = np.asarray(Image.open(os.path.join(out, 'bd_b.png')).convert('RGBA')).copy()  # only its R channel is replaced below; G (coast distance) and B (foreign land) are kept
    sm = lambda lo, hi, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - lo) / (hi - lo), 0, 1))
    # 2. flat country: smoother
    rel = ndi.maximum_filter1d(ndi.maximum_filter1d(h, 7, axis=0), 7, axis=1) - ndi.minimum_filter1d(ndi.minimum_filter1d(h, 7, axis=0), 7, axis=1)
    w_hill = sm(3.0, 15.0, ndi.gaussian_filter(rel, 2)); del rel
    hs = ndi.gaussian_filter(h, 3.0)
    h = hs + (h - hs) * w_hill; del hs, w_hill
    # 3. far outside the playable area: smooth
    playable = a[:, :, 2] > 128
    dist = ndi.distance_transform_edt(~playable) * meta['cell']
    dist = np.repeat(np.repeat(dist.astype(np.float32), 2, axis=0), 2, axis=1)
    wf = sm(6000.0, 10000.0, dist); del dist
    h = h + (ndi.gaussian_filter(h, 6.0) - h) * wf; del wf
    print('filters done')

    # --- alignment check: DEM sea (0 m) against the shapefile coast (bd_a.png R = Bangladesh land)
    h250 = h.reshape(meta['rows'], 2, meta['cols'], 2).mean(axis=(1, 3))
    land = a[:, :, 0] > 127
    seaish = (b[:, :, 1] > 128) & ~land & (b[:, :, 2] < 76)  # open sea on the map (not foreign land)
    print('Bangladesh land cells: DEM height percentiles 1/5/25/50/75/95/99: %s' % np.round(np.percentile(h250[land], [1, 5, 25, 50, 75, 95, 99]), 2))
    print('share of BD land with DEM < 0.9 m: %.1f %%, < 0.3 m: %.1f %%' % (100 * (h250[land] < 0.9).mean(), 100 * (h250[land] < 0.3).mean()))
    print('open sea on the map with DEM > 2 m: %.2f %%' % (100 * (h250[seaish] > 2).mean()))
    for dx in (-2, -1, 0, 1, 2):
        for dz in (-2, -1, 0, 1, 2):
            s = np.roll(np.roll(h250 > 0.5, dx, 1), dz, 0)
            if (dx, dz) == (0, 0) or abs(dx) + abs(dz) == 1: print('  shift (%+d,%+d) cells: land/sea disagreement %.3f %%' % (dx, dz, 100 * (s[(land | seaish)] != land[(land | seaish)]).mean()))

    # --- hill height = DEM above the local valley floor (replaces the approximate zones)
    base = ndi.grey_erosion(h250, size=49)           # ~12 km window
    base = ndi.gaussian_filter(base, 10)
    hill = np.clip(h250 - base - 6.0, 0, None)       # the first 6 m above the valley floor are plain, not hill (Madhupur / Barind tracts stay hill-free)
    hill *= 1.0 - np.clip(a[:, :, 1] / 255.0 * 1.5, 0, 1)   # no hill on rivers (as before)
    hill = ndi.gaussian_filter(hill, 0.7)
    print('hill: max %.0f m; BD land with hill > 30 m: %.2f %%' % (hill.max(), 100 * (hill[land] > 30).mean()))
    b[:, :, 0] = np.clip(np.round(hill / 5.0), 0, 255).astype(np.uint8)
    Image.fromarray(b, 'RGBA').save(os.path.join(out, 'bd_b.png'), optimize=True)

    # --- bd_dem.bin
    import zlib
    OFF, SC = 20.0, 10.0
    q = np.clip(np.round((h + OFF) * SC), 0, 65534).astype(np.int32)
    d = np.diff(q, axis=1, prepend=0)
    d = np.diff(d, axis=0, prepend=0).astype(np.int16)
    hi = ((d >> 8) & 255).astype(np.uint8); lo = (d & 255).astype(np.uint8)
    blob = zlib.compress(np.concatenate([hi.ravel(), lo.ravel()]).tobytes(), 9)
    open(os.path.join(out, 'bd_dem.bin'), 'wb').write(blob)
    if os.path.exists(os.path.join(out, 'bd_dem.png')): os.remove(os.path.join(out, 'bd_dem.png'))
    print('bd_dem.bin %.1f MB, bd_b.png %.2f MB' % (len(blob) / 1e6, os.path.getsize(os.path.join(out, 'bd_b.png')) / 1e6))
    meta['dem'] = {'file': 'bd_dem.bin', 'cell': cell, 'cols': gc, 'rows': gr, 'offset': OFF, 'scale': SC, 'format': 'zlib(2 byte planes hi,lo of int16 2D differences)', 'source': 'Copernicus GLO-90 (DSM), filtered, see make_bd_dem.py'}
    meta['note'] = 'Heights: Copernicus GLO-90 DEM (bd_dem.bin, 125 m). Hill = DEM above the local valley floor (bd_b.png R). Rivers from Major_River only.'
    json.dump(meta, open(os.path.join(out, 'bd_meta.json'), 'w'), indent=1)

if __name__ == '__main__':
    main()
