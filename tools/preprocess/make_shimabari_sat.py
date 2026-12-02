#!/usr/bin/env python3
"""
SH-1: Shimabari_UP.pdf (116 page georeferenced satellite atlas, UTM 45N)
      -> one mosaic (0.5 m / pixel, UTM 45N, north up)
      -> game chunk tiles (500 m x 500 m, 1000 x 1000 px JPEG, game grid: x east, z south, UTM 46N + Khulna origin)
      -> union boundary (cyan vector line of the atlas) in game metres
      -> index json + preview.

Run (needs pymupdf, numpy, opencv-python, pyproj, shapely):
  python3 tools/preprocess/make_shimabari_sat.py mosaic  Shimabari_UP.pdf work/
  python3 tools/preprocess/make_shimabari_sat.py tiles   work/ game/public/data/shimabari/ game/public/data/bd_meta.json
  python3 tools/preprocess/make_shimabari_sat.py lines   Shimabari_UP.pdf game/public/data/shimabari/ game/public/data/bd_meta.json
  python3 tools/preprocess/make_shimabari_sat.py preview work/ game/public/data/shimabari/ docs/shimabari_sat_preview.jpg

Notes
- The PDF imagery is stored as 6800 px wide strips (300 ppi, ~0.1 m / px), but the real detail is about 0.5 m, so the mosaic is 0.5 m / px.
- The page frame (28.797, 26.161) .. (1660.644, 1105.733) pt (PyMuPDF, y down) is the map; GPTS (lat, lon) in the PDF give its 4 corners.
- Pages overlap by about 33 m; overlaps are blended with a linear feather.
- The atlas lines (union boundary etc.) are vector and are NOT in the imagery, so the mosaic is clean.
"""
import sys, os, re, json, math, warnings
warnings.filterwarnings('ignore')
import numpy as np
import cv2

RES = 0.5            # m / pixel of the mosaic and of the tiles
CHUNK = 500.0        # game chunk size (Config.world.chunkSize)
TILE = int(CHUNK / RES)
FRAME = (28.79729, 26.1612, 1660.6436, 1105.7328)   # x0, y0(top), x1, y1(bottom) in PyMuPDF pt (y down)
STRIP_PPI = 300.0


def load_pdf(path):
    import fitz
    return fitz.open(path)


def page_geo(doc):
    """Per page: E0, E1, N0, N1 in UTM 45N (axis aligned rectangle of the map frame)."""
    from pyproj import Transformer
    t = Transformer.from_crs(4326, 32645, always_xy=True)
    pages = []
    for pg in doc:
        s = doc.xref_object(pg.xref)
        m = re.search(r'/Measure (\d+) 0 R', s)
        ms = doc.xref_object(int(m.group(1)))
        g = [float(v) for v in re.search(r'/GPTS \[([^\]]+)\]', ms).group(1).split()]
        pts = [t.transform(g[k + 1], g[k]) for k in range(0, 8, 2)]   # SW, NW, NE, SE
        sw, nw, ne, se = pts
        pages.append(dict(E0=(sw[0] + nw[0]) / 2, E1=(se[0] + ne[0]) / 2, N0=(sw[1] + se[1]) / 2, N1=(nw[1] + ne[1]) / 2))
    return pages


def page_image(doc, pn):
    """Stack the strips of one page by position -> clean imagery (H x W x 3, RGB)."""
    import fitz
    pg = doc[pn]
    infos = sorted(pg.get_image_info(xrefs=True), key=lambda i: i['bbox'][1])
    hpx = int(round((FRAME[3] - FRAME[1]) * STRIP_PPI / 72.0))
    wpx = int(round((FRAME[2] - FRAME[0]) * STRIP_PPI / 72.0))
    out = np.zeros((hpx, wpx, 3), np.uint8)
    for i in infos:
        pix = fitz.Pixmap(doc, i['xref'])
        if pix.n - pix.alpha > 3:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        a = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3]
        y0 = int(round((i['bbox'][1] - FRAME[1]) * STRIP_PPI / 72.0))
        y1 = min(hpx, y0 + a.shape[0])
        w = min(wpx, a.shape[1])
        if y0 < hpx:
            out[y0:y1, :w] = a[:y1 - y0, :w]
    return out


def stage_mosaic(pdf, work):
    os.makedirs(work, exist_ok=True)
    doc = load_pdf(pdf)
    pages = page_geo(doc)
    Emin = math.floor(min(p['E0'] for p in pages)) - 1.0
    Emax = max(p['E1'] for p in pages)
    Nmin = min(p['N0'] for p in pages)
    Nmax = math.ceil(max(p['N1'] for p in pages)) + 1.0
    W = int(math.ceil((Emax - Emin) / RES))
    H = int(math.ceil((Nmax - Nmin) / RES))
    print('mosaic', W, 'x', H, 'px', 'E', Emin, Emax, 'N', Nmin, Nmax)
    prog_f = os.path.join(work, 'progress.txt')
    start = int(open(prog_f).read()) if os.path.exists(prog_f) and os.path.exists(os.path.join(work, 'mosaic.npy')) else 0
    mode = 'r+' if start > 0 else 'w+'
    mos = np.lib.format.open_memmap(os.path.join(work, 'mosaic.npy'), mode=mode, dtype=np.uint8, shape=(H, W, 3))
    fil = np.lib.format.open_memmap(os.path.join(work, 'filled.npy'), mode=mode, dtype=np.uint8, shape=(H, W))
    ramp = 66.0
    for k, p in enumerate(pages):
        if k < start:
            continue
        im = page_image(doc, k)
        w = int(round((p['E1'] - p['E0']) / RES))
        h = int(round((p['N1'] - p['N0']) / RES))
        im = cv2.resize(im, (w, h), interpolation=cv2.INTER_AREA)
        px = int(round((p['E0'] - Emin) / RES))
        py = int(round((Nmax - p['N1']) / RES))
        reg = mos[py:py + h, px:px + w]
        f = fil[py:py + h, px:px + w] > 0
        yy, xx = np.mgrid[0:h, 0:w]
        d = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype(np.float32)
        a = np.clip((d + 0.5) / ramp, 0, 1)[:, :, None]
        blended = reg.astype(np.float32) * (1 - a) + im.astype(np.float32) * a
        reg[:] = np.where(f[:, :, None], blended, im.astype(np.float32)).astype(np.uint8)
        fil[py:py + h, px:px + w] = 1
        mos.flush(); fil.flush()
        open(prog_f, 'w').write(str(k + 1))
        if k % 10 == 0:
            print('page', k + 1, '/', len(pages), flush=True)
    mos.flush(); fil.flush()
    mean = [float(v) for v in np.array(mos[::50, ::50])[np.array(fil[::50, ::50]) > 0].mean(axis=0)]
    meta = dict(res=RES, W=W, H=H, Emin=Emin, Nmax=Nmax, Emax=Emax, Nmin=Nmin, crs='EPSG:32645 (WGS84 / UTM 45N)', meanRGB=mean,
                pages=len(pages), source='Shimabari_UP.pdf (Esri World Imagery atlas; frame, 6800 px strips, 300 ppi)')
    json.dump(meta, open(os.path.join(work, 'mosaic_meta.json'), 'w'), indent=1)
    print('done', meta)


def game_affine(meta_bd):
    """Fit game metres (x, z) -> UTM 45N (E, N) with an affine map; return coefficients and the max residual."""
    from pyproj import Transformer
    oE, oN = meta_bd['originUtm46N']
    t = Transformer.from_crs(32646, 32645, always_xy=True)
    xs, zs = np.meshgrid(np.linspace(-5000, 5000, 21), np.linspace(-196000, -187000, 19))
    xs = xs.ravel(); zs = zs.ravel()
    E, N = t.transform(xs + oE, oN - zs)
    A = np.c_[np.ones_like(xs), xs, zs]
    cE, *_ = np.linalg.lstsq(A, E, rcond=None)
    cN, *_ = np.linalg.lstsq(A, N, rcond=None)
    res = max(np.abs(A @ cE - E).max(), np.abs(A @ cN - N).max())
    return cE, cN, float(res)


def stage_tiles(work, outdir, bdmeta_path):
    meta = json.load(open(os.path.join(work, 'mosaic_meta.json')))
    bd = json.load(open(bdmeta_path))
    mos = np.load(os.path.join(work, 'mosaic.npy'), mmap_mode='r')
    fil = np.load(os.path.join(work, 'filled.npy'), mmap_mode='r')
    H, W = mos.shape[:2]
    cE, cN, resid = game_affine(bd)
    print('affine residual (m):', resid)
    assert resid < 0.5, 'affine fit too coarse'
    fill = np.array(meta['meanRGB'][::-1], np.float32)   # BGR for cv2
    sat = os.path.join(outdir, 'sat')
    os.makedirs(sat, exist_ok=True)
    # game bbox of the mosaic (4 corners)
    from pyproj import Transformer
    t = Transformer.from_crs(32645, 32646, always_xy=True)
    oE, oN = bd['originUtm46N']
    cs = [t.transform(e, n) for e in (meta['Emin'], meta['Emax']) for n in (meta['Nmin'], meta['Nmax'])]
    gx = [c[0] - oE for c in cs]; gz = [-(c[1] - oN) for c in cs]
    cx0, cx1 = int(math.floor(min(gx) / CHUNK)), int(math.floor(max(gx) / CHUNK))
    cz0, cz1 = int(math.floor(min(gz) / CHUNK)), int(math.floor(max(gz) / CHUNK))
    tiles = []
    for cz in range(cz0, cz1 + 1):
        for cx in range(cx0, cx1 + 1):
            def src(j, i):
                x = cx * CHUNK + (j + 0.5) * RES
                z = cz * CHUNK + (i + 0.5) * RES
                E = cE[0] + cE[1] * x + cE[2] * z
                N = cN[0] + cN[1] * x + cN[2] * z
                return (E - meta['Emin']) / RES - 0.5, (meta['Nmax'] - N) / RES - 0.5
            c00 = src(0, 0); c10 = src(1, 0); c01 = src(0, 1)
            M = np.array([[c10[0] - c00[0], c01[0] - c00[0], c00[0]], [c10[1] - c00[1], c01[1] - c00[1], c00[1]]], np.float64)
            corners = [src(0, 0), src(TILE, 0), src(0, TILE), src(TILE, TILE)]
            sx0 = int(math.floor(min(c[0] for c in corners))) - 4
            sx1 = int(math.ceil(max(c[0] for c in corners))) + 4
            sy0 = int(math.floor(min(c[1] for c in corners))) - 4
            sy1 = int(math.ceil(max(c[1] for c in corners))) + 4
            if sx1 <= 0 or sy1 <= 0 or sx0 >= W or sy0 >= H:
                continue
            x0, x1, y0, y1 = max(sx0, 0), min(sx1, W), max(sy0, 0), min(sy1, H)
            sub = np.ascontiguousarray(mos[y0:y1, x0:x1][:, :, ::-1])           # BGR
            msk = np.ascontiguousarray(fil[y0:y1, x0:x1]).astype(np.float32)
            M2 = M.copy(); M2[0, 2] -= x0; M2[1, 2] -= y0
            img = cv2.warpAffine(sub, M2, (TILE, TILE), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
            m = cv2.warpAffine(msk, M2, (TILE, TILE), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
            cov = float((m > 0.999).mean())
            if cov < 0.005:
                continue
            a = np.clip((m - 0.5) * 2.0, 0, 1)[:, :, None]            # soft edge at the atlas border
            out = img.astype(np.float32) * a + fill[None, None, :] * (1 - a)
            out = np.clip(out, 0, 255).astype(np.uint8)
            fn = os.path.join(sat, 's_%d_%d.jpg' % (cx, cz))
            cv2.imwrite(fn, out, [cv2.IMWRITE_JPEG_QUALITY, 80])
            tiles.append([cx, cz, round(cov, 3)])
    idx = dict(version=1, kind='shimabari-satellite', chunk=CHUNK, tilePx=TILE, res=RES, jpegQuality=80,
               file='sat/s_<cx>_<cz>.jpg', note='tile (cx, cz) covers game x in [cx*500, cx*500+500), z in [cz*500, cz*500+500); pixel (0,0) = north-west corner; coverage = share of the tile that has atlas imagery (rest is filled with the mean colour)',
               sourceCrs=meta['crs'], gameCrs='UTM 46N, origin %s, x east, z south' % (bd['originUtm46N'],),
               affineGameToUtm45=dict(E=[float(v) for v in cE], N=[float(v) for v in cN], maxResidualM=resid),
               mosaic=dict(W=W, H=H, Emin=meta['Emin'], Nmax=meta['Nmax']), tiles=tiles)
    json.dump(idx, open(os.path.join(outdir, 'sat_index.json'), 'w'), separators=(',', ':'))
    tot = sum(os.path.getsize(os.path.join(sat, f)) for f in os.listdir(sat))
    print('tiles', len(tiles), 'full(>0.99)', sum(1 for t_ in tiles if t_[2] > 0.99), 'MB', round(tot / 1e6, 1))


def stage_lines(pdf, outdir, bdmeta_path):
    """Red and cyan vector lines of the atlas -> game metres (merged)."""
    from pyproj import Transformer
    from shapely.geometry import LineString
    from shapely.ops import unary_union, linemerge
    doc = load_pdf(pdf)
    pages = page_geo(doc)
    bd = json.load(open(bdmeta_path))
    oE, oN = bd['originUtm46N']
    t = Transformer.from_crs(32645, 32646, always_xy=True)
    segs = {'red': [], 'cyan': []}
    for k, pg in enumerate(doc):
        p = pages[k]
        def conv(pt):
            fx = (pt.x - FRAME[0]) / (FRAME[2] - FRAME[0]); fy = (pt.y - FRAME[1]) / (FRAME[3] - FRAME[1])
            return (p['E0'] + fx * (p['E1'] - p['E0']), p['N1'] - fy * (p['N1'] - p['N0']))
        for d in pg.get_drawings():
            col = tuple(round(v, 2) for v in (d.get('color') or ()))
            name = 'red' if col == (1.0, 0.0, 0.0) else 'cyan' if col == (0.0, 1.0, 1.0) else None
            if not name or d.get('fill'):
                continue
            sub = []       # sub-paths of this drawing (list of point lists, PyMuPDF pt)
            cur = []
            for it in d['items']:
                if it[0] in ('l', 'c'):
                    a_pt, b_pt = it[1], (it[2] if it[0] == 'l' else it[4])
                    if not cur or abs(cur[-1][0] - a_pt.x) > 1e-3 or abs(cur[-1][1] - a_pt.y) > 1e-3:
                        if len(cur) > 1:
                            sub.append(cur)
                        cur = [(a_pt.x, a_pt.y)]
                    cur.append((b_pt.x, b_pt.y))
            if len(cur) > 1:
                sub.append(cur)
            for sp in sub:
                segs[name].append([conv(type('P', (), {'x': q[0], 'y': q[1]})) for q in sp])
    # cyan = union boundary; red = the atlas page index grid (not exported)
    import shapely
    out = {}
    lines = []
    for sp in segs['cyan']:
        xs = [q[0] for q in sp]; ys = [q[1] for q in sp]
        if sp[0] == sp[-1] and len(sp) <= 6 and 600 < max(xs) - min(xs) < 760 and 380 < max(ys) - min(ys) < 520:
            continue            # a page frame rectangle, not the boundary
        lines.append(LineString(sp))
    # convert to game metres, draw on a 1 m canvas, close small gaps, flood fill the outside, take the outer contour
    glines = []
    for g in lines:
        xs, ys = zip(*g.coords)
        E46, N46 = t.transform(np.array(xs), np.array(ys))
        glines.append([[float(e - oE), float(-(n - oN))] for e, n in zip(E46, N46)])
    allp = np.array([q for ln in glines for q in ln])
    x0, z0 = np.floor(allp.min(0)) - 20; x1, z1 = np.ceil(allp.max(0)) + 20
    Wc, Hc = int(x1 - x0), int(z1 - z0)
    cvs = np.zeros((Hc, Wc), np.uint8)
    for ln in glines:
        a_ = np.array([((x - x0), (z - z0)) for x, z in ln], np.float32)
        cv2.polylines(cvs, [np.round(a_).astype(np.int32)], False, 1, 3)
    cvs = cv2.morphologyEx(cvs, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    ff = cvs.copy(); mk = np.zeros((Hc + 2, Wc + 2), np.uint8)
    cv2.floodFill(ff, mk, (0, 0), 2)
    inside = cv2.erode((ff != 2).astype(np.uint8), np.ones((3, 3), np.uint8))   # remove the half line width
    cnts, _ = cv2.findContours(inside, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cnts = sorted(cnts, key=lambda c: -cv2.contourArea(c))
    rings = []
    for c in cnts:
        if cv2.contourArea(c) < 20000:      # < 0.02 km2: noise
            continue
        ap = cv2.approxPolyDP(c, 1.0, True)[:, 0, :]
        rings.append([[round(float(x + x0), 1), round(float(z + z0), 1)] for x, z in ap])
    area = [round(cv2.contourArea(c) / 1e6, 3) for c in cnts[:len(rings)]]
    print('union polygon rings', len(rings), 'points', [len(r) for r in rings], 'area km2', area)
    out = dict(union_polygon=rings, area_km2=area)
    out['note'] = ('game metres (x east, z south). union_polygon = outline of the cyan vector line of the atlas (Shimabari union boundary, from Shimabari_UP.pdf), '
                   'rasterised at 1 m, gaps closed, outer contour (about +-1.5 m accuracy). The red lines of the atlas are only its page index grid and are not exported.')
    json.dump(out, open(os.path.join(outdir, 'sat_lines.json'), 'w'), separators=(',', ':'))


def stage_preview(work, outdir, out_jpg):
    meta = json.load(open(os.path.join(work, 'mosaic_meta.json')))
    idx = json.load(open(os.path.join(outdir, 'sat_index.json')))
    lines = json.load(open(os.path.join(outdir, 'sat_lines.json')))
    bd = None
    mos = np.load(os.path.join(work, 'mosaic.npy'), mmap_mode='r')
    f = 4
    H, W = mos.shape[:2]
    small = np.zeros((H // f, W // f, 3), np.uint8)
    for y in range(0, (H // f) * f, 400):
        blk = np.array(mos[y:y + 400])
        h = (blk.shape[0] // f) * f
        small[y // f:y // f + h // f] = cv2.resize(blk[:h], (W // f, h // f), interpolation=cv2.INTER_AREA)
    small = np.ascontiguousarray(small[:, :, ::-1])
    cE, cN = idx['affineGameToUtm45']['E'], idx['affineGameToUtm45']['N']
    def px(x, z):
        E = cE[0] + cE[1] * x + cE[2] * z; N = cN[0] + cN[1] * x + cN[2] * z
        return int(round(((E - meta['Emin']) / RES - 0.5) / f)), int(round(((meta['Nmax'] - N) / RES - 0.5) / f))
    for cx, cz, cov in idx['tiles']:
        pts = np.array([px(cx * 500, cz * 500), px(cx * 500 + 500, cz * 500), px(cx * 500 + 500, cz * 500 + 500), px(cx * 500, cz * 500 + 500)], np.int32)
        cv2.polylines(small, [pts], True, (255, 255, 255), 1, cv2.LINE_AA)
        cv2.putText(small, '%d,%d' % (cx, cz), (int(pts[0][0]) + 4, int(pts[0][1]) + 14), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 0), 1, cv2.LINE_AA)
    # lines: game -> pixel by inverse affine
    A = np.array([[cE[1], cE[2]], [cN[1], cN[2]]]); Ai = np.linalg.inv(A)
    def gpx(x, z):
        return px(x, z)
    for ln in lines.get('union_polygon', []):
        pts = np.array([gpx(x, z) for x, z in ln], np.int32)
        cv2.polylines(small, [pts], True, (0, 255, 255), 2, cv2.LINE_AA)
    cv2.imwrite(out_jpg, small, [cv2.IMWRITE_JPEG_QUALITY, 80])
    print('preview', small.shape)


if __name__ == '__main__':
    st = sys.argv[1]
    if st == 'mosaic':
        stage_mosaic(sys.argv[2], sys.argv[3])
    elif st == 'tiles':
        stage_tiles(sys.argv[2], sys.argv[3], sys.argv[4])
    elif st == 'lines':
        stage_lines(sys.argv[2], sys.argv[3], sys.argv[4])
    elif st == 'preview':
        stage_preview(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
