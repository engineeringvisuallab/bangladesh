#!/usr/bin/env python3
"""
International boundary -> game/public/data/bd_border.json   (step BORDER-WALL)

Usage:  python3 tools/preprocess/make_bd_border.py data/shapefile/BD_Map game/public/data

Needs only numpy + pillow (the .shp polyline file is read here by hand, no pyshp / pyproj needed: the layer is already UTM 46N, the same projection as the game).
Game coordinates: x = easting - originE, z = originN - northing (x east, z south, metres), origin from bd_meta.json.
Output: { version, count, lines: [[x0, z0, dx1, dz1, ...], ...] }  (delta-coded, 0.1 m). Pieces that touch end to end are joined into long lines.
Also prints how far the drawn line is from the playable edge of bd_a.png (the 250 m raster), so the user knows how close the wall is to where the game stops you.
"""
import json, os, struct, sys
import numpy as np

def read_polylines(path):
    d = open(path, 'rb').read()
    out, off = [], 100
    while off < len(d):
        _, cl = struct.unpack('>ii', d[off:off + 8]); off += 8
        st = struct.unpack('<i', d[off:off + 4])[0]
        if st in (3, 5, 13, 15, 23, 25):
            npart, npt = struct.unpack('<ii', d[off + 36:off + 44])
            parts = list(struct.unpack('<%di' % npart, d[off + 44:off + 44 + 4 * npart])) + [npt]
            p0 = off + 44 + 4 * npart
            pts = np.frombuffer(d[p0:p0 + 16 * npt], dtype='<f8').reshape(npt, 2)
            for a, b in zip(parts[:-1], parts[1:]):
                out.append(pts[a:b].copy())
        off += cl * 2
    return out

def join(lines, tol=1.0):
    """Join pieces whose end points meet (either direction)."""
    lines = [l for l in lines if len(l) > 1]
    changed = True
    while changed:
        changed = False
        for i in range(len(lines)):
            if lines[i] is None: continue
            for j in range(len(lines)):
                if i == j or lines[j] is None: continue
                a, b = lines[i], lines[j]
                if np.hypot(*(a[-1] - b[0])) < tol: lines[i] = np.vstack([a, b[1:]])
                elif np.hypot(*(a[-1] - b[-1])) < tol: lines[i] = np.vstack([a, b[::-1][1:]])
                elif np.hypot(*(a[0] - b[-1])) < tol: lines[i] = np.vstack([b, a[1:]])
                elif np.hypot(*(a[0] - b[0])) < tol: lines[i] = np.vstack([b[::-1], a[1:]])
                else: continue
                lines[j] = None; changed = True
    return [l for l in lines if l is not None]

def main():
    src, dst = sys.argv[1], sys.argv[2]
    meta = json.load(open(os.path.join(dst, 'bd_meta.json')))
    oe, on = meta['originUtm46N']
    lines = join(read_polylines(os.path.join(src, 'International_Boundary.shp')))
    enc, npts, length = [], 0, 0.0
    game = []
    for l in lines:
        x = np.round(l[:, 0] - oe, 1); z = np.round(on - l[:, 1], 1)
        game.append(np.stack([x, z], 1)); npts += len(x)
        length += float(np.hypot(np.diff(x), np.diff(z)).sum())
        p = [float(x[0]), float(z[0])]
        for k in range(1, len(x)): p += [round(float(x[k] - x[k - 1]), 1), round(float(z[k] - z[k - 1]), 1)]
        enc.append(p)
    json.dump({'version': 1, 'count': len(enc), 'lines': enc}, open(os.path.join(dst, 'bd_border.json'), 'w'), separators=(',', ':'))
    print('lines %d, points %d, length %.1f km -> %s' % (len(enc), npts, length / 1000, os.path.join(dst, 'bd_border.json')))
    # how close is the drawn line to the playable edge of the raster (sdf = 0)?
    try:
        from PIL import Image
        a = np.asarray(Image.open(os.path.join(dst, 'bd_a.png')).convert('RGBA'))[:, :, 2].astype(float)
        cell, x0, z0 = meta['cell'], meta['x0'], meta['z0']; step = meta['sdfStepM']
        pts = np.vstack(game)[::5]
        u = np.clip((pts[:, 0] - x0) / cell - 0.5, 0, meta['cols'] - 1.001); v = np.clip((pts[:, 1] - z0) / cell - 0.5, 0, meta['rows'] - 1.001)
        i, j = u.astype(int), v.astype(int); fu, fv = u - i, v - j
        s = (a[j, i] * (1 - fu) + a[j, i + 1] * fu) * (1 - fv) + (a[j + 1, i] * (1 - fu) + a[j + 1, i + 1] * fu) * fv
        sd = (s - 128) * step
        print('playable edge vs drawn line (sdf at the line, m): mean %.0f, median %.0f, p90 |.| %.0f, max |.| %.0f' % (sd.mean(), np.median(sd), np.percentile(np.abs(sd), 90), np.abs(sd).max()))
    except Exception as e:
        print('(sdf check skipped: %s)' % e)

if __name__ == '__main__':
    main()
