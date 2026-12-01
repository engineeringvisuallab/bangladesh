#!/usr/bin/env python3
"""
Admin-boundary names for the "where am I" readout (Step 2c-ADMIN): district / thana (upazila) / union.
Offline tool: polygon shapefile in lon/lat (WGS84) -> small json in game metres.

  python3 tools/preprocess/make_bd_admin.py <shapefile base path, no extension> <bd_meta.json> <out json> <level> <name field> [tolerance m]
  e.g. python3 tools/preprocess/make_bd_admin.py D:/gis/union game/public/data/bd_meta.json game/public/data/bd_unions.json union ADM4_EN 60

Needs only numpy (NO pyshp / pyproj / shapely: the .shp is read here, the projection is UTM 46N, Kruger series, same as geo/GameGeo.ts).
Game coordinates are the same as make_bd_terrain.py: x = E - originE, z = originN - N (UTM 46N), metres.

Output: {"level", "enc": "delta", "names": [...one per feature...], "polys": [[ [ring], ...holes ], ...parts per feature ]}
- one entry per shapefile feature (names may repeat: many unions are called the same; the lookup only needs the name at a point);
- each ring is delta coded: [x0, z0, dx1, dz1, dx2, dz2 ...] (integers, metres) - about half the size of absolute numbers;
- rings are simplified (Douglas-Peucker, default 60 m) and rounded to 1 m, so borders are good to ~100 m: fine for a name label, NOT for gameplay borders.

Self check (run with the 7th argument "check"): compares the simplified json with the ORIGINAL polygons at random points.
"""
import json, math, os, struct, sys
import numpy as np

# ---------------------------------------------------------------- shapefile reader (polygon, type 5 / 15 / 25)
def read_dbf(path):
    f = open(path, 'rb'); h = f.read(32)
    n = struct.unpack('<I', h[4:8])[0]; hl, rl = struct.unpack('<HH', h[8:12])
    fields = []
    while True:
        d = f.read(32)
        if d[0] == 0x0D: break
        fields.append((d[:11].split(b'\0')[0].decode(), d[16]))
    f.seek(hl); rows = []
    for _ in range(n):
        r = f.read(rl); o = 1; row = {}
        for nm, ln in fields:
            row[nm] = r[o:o + ln].decode('utf-8', 'replace').strip(); o += ln
        rows.append(row)
    return rows

def read_polygons(path):
    """-> list of records, each a list of rings (np.float64 array [n,2] lon,lat) in file order."""
    buf = open(path, 'rb').read()
    pos, out = 100, []
    while pos + 8 <= len(buf):
        _, clen = struct.unpack('>ii', buf[pos:pos + 8]); body = pos + 8; pos = body + clen * 2
        st = struct.unpack('<i', buf[body:body + 4])[0]
        if st == 0: out.append([]); continue
        if st not in (5, 15, 25): raise SystemExit(f'not a polygon shapefile (type {st})')
        npart, npt = struct.unpack('<ii', buf[body + 36:body + 44])
        parts = np.frombuffer(buf, '<i4', npart, body + 44)
        pts = np.frombuffer(buf, '<f8', npt * 2, body + 44 + 4 * npart).reshape(npt, 2)
        ends = list(parts[1:]) + [npt]
        out.append([pts[a:b] for a, b in zip(parts, ends)])
    return out

# ---------------------------------------------------------------- UTM 46N forward (Kruger series, 3 terms, same constants as GameGeo.ts)
A, F, K0, FALSE_E, LON0 = 6378137.0, 1 / 298.257223563, 0.9996, 500000.0, 93.0
N1 = F / (2 - F)
RECT = A / (1 + N1) * (1 + N1 ** 2 / 4 + N1 ** 4 / 64)
ALPHA = [N1 / 2 - 2 * N1 ** 2 / 3 + 5 * N1 ** 3 / 16, 13 * N1 ** 2 / 48 - 3 * N1 ** 3 / 5, 61 * N1 ** 3 / 240]
E2 = F * (2 - F)

def to_utm46(lon, lat):
    phi, dl = np.radians(lat), np.radians(lon - LON0)
    e = math.sqrt(E2)
    t = np.sinh(np.arctanh(np.sin(phi)) - e * np.arctanh(e * np.sin(phi)))
    xi0 = np.arctan2(t, np.cos(dl)); eta0 = np.arctanh(np.sin(dl) / np.sqrt(1 + t * t))
    xi, eta = xi0.copy(), eta0.copy()
    for j in (1, 2, 3):
        xi += ALPHA[j - 1] * np.sin(2 * j * xi0) * np.cosh(2 * j * eta0)
        eta += ALPHA[j - 1] * np.cos(2 * j * xi0) * np.sinh(2 * j * eta0)
    return FALSE_E + K0 * RECT * eta, K0 * RECT * xi

# ---------------------------------------------------------------- geometry helpers
def simplify(xy, tol):
    """Douglas-Peucker on a CLOSED ring (first == last). Splits at the point farthest from the start so a closed ring is handled."""
    pts = xy[:-1] if (len(xy) > 1 and xy[0, 0] == xy[-1, 0] and xy[0, 1] == xy[-1, 1]) else xy
    n = len(pts)
    if n <= 4: return np.vstack([pts, pts[:1]])
    far = int(np.argmax(np.hypot(pts[:, 0] - pts[0, 0], pts[:, 1] - pts[0, 1])))
    keep = np.zeros(n, bool); keep[0] = keep[far] = True
    stack = [(0, far), (far, n)]            # second span ends at n == index 0 again
    ext = np.vstack([pts, pts[:1]])
    while stack:
        i, j = stack.pop()
        if j - i < 2: continue
        a, b = ext[i], ext[j]; seg = ext[i + 1:j]
        dx, dy = b[0] - a[0], b[1] - a[1]; ln = math.hypot(dx, dy)
        d = np.hypot(seg[:, 0] - a[0], seg[:, 1] - a[1]) if ln == 0 else np.abs(dx * (seg[:, 1] - a[1]) - dy * (seg[:, 0] - a[0])) / ln
        k = int(np.argmax(d))
        if d[k] > tol:
            m = i + 1 + k
            if m < n: keep[m] = True
            stack += [(i, m), (m, j)]
    out = pts[keep]
    return np.vstack([out, out[:1]])

def signed_area(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * float(np.sum(x[:-1] * y[1:] - x[1:] * y[:-1]))

def in_ring(xy, px, py):
    """even-odd test for arrays of points."""
    x, y = xy[:, 0], xy[:, 1]
    inside = np.zeros(len(px), bool)
    for i in range(len(xy) - 1):
        xi, yi, xj, yj = x[i], y[i], x[i + 1], y[i + 1]
        if yi == yj: continue
        c = ((yi > py) != (yj > py)) & (px < (xj - xi) * (py - yi) / (yj - yi) + xi)
        inside ^= c
    return inside

def group_rings(rings):
    """Shapefile: outer rings are clockwise, holes counter-clockwise (in x east / y north). -> [[outer, hole, ...], ...]"""
    outers, holes = [], []
    for r in rings:
        if len(r) < 4: continue
        (outers if signed_area(r) < 0 else holes).append(r)
    if not outers and holes: outers, holes = holes, []      # wrong winding: treat as outers
    parts = [[o] for o in outers]
    for h in holes:
        px, py = h[:1, 0], h[:1, 1]
        for p in parts:
            if in_ring(p[0], px, py)[0]: p.append(h); break
    return parts

def encode_ring(r, e0, n0):
    gx = np.round(r[:, 0] - e0).astype(np.int64); gz = np.round(n0 - r[:, 1]).astype(np.int64)
    keep = np.ones(len(gx), bool); keep[1:] = (np.diff(gx) != 0) | (np.diff(gz) != 0)       # drop duplicates made by rounding
    gx, gz = gx[keep], gz[keep]
    if len(gx) < 4: return None
    out = np.empty(len(gx) * 2, np.int64); out[0], out[1] = gx[0], gz[0]
    out[2::2], out[3::2] = np.diff(gx), np.diff(gz)
    return out.tolist()

def decode_ring(flat):
    a = np.array(flat, np.int64).reshape(-1, 2); return np.cumsum(a, axis=0).astype(np.float64)

# ---------------------------------------------------------------- main
def main():
    base, meta_path, out_path, level, field = sys.argv[1:6]
    tol = float(sys.argv[6]) if len(sys.argv) > 6 and sys.argv[6] != 'check' else 60.0
    check = sys.argv[-1] == 'check'
    e0, n0 = json.load(open(meta_path))['originUtm46N']
    recs = read_polygons(base + '.shp'); rows = read_dbf(base + '.dbf')
    assert len(recs) == len(rows), 'shp / dbf record count differs'
    names, polys, exact, npts_in, npts_out, dropped = [], [], [], 0, 0, 0
    for rec, row in zip(recs, rows):
        proj = []
        for ring in rec:
            e, n = to_utm46(ring[:, 0], ring[:, 1]); proj.append(np.column_stack([e, n])); npts_in += len(ring)
        exact.append(proj)
        parts = []
        for part in group_rings(proj):
            enc = []
            for idx, r in enumerate(part):
                sm = simplify(r, tol)
                c = None if (len(sm) < 4 or abs(signed_area(sm)) < 500) else encode_ring(sm, e0, n0)   # None = sliver after simplifying
                if idx == 0 and not c: enc = []; break                                                  # outer ring gone: drop the part
                if c: enc.append(c); npts_out += len(c) // 2
            if enc: parts.append(enc)
            else: dropped += 1
        names.append(row[field]); polys.append(parts)
    json.dump({'level': level, 'enc': 'delta', 'names': names, 'polys': polys}, open(out_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'{level}: {len(names)} features, points {npts_in} -> {npts_out}, rings dropped {dropped}, {os.path.getsize(out_path)} bytes')
    if check: self_check(names, polys, exact, e0, n0, level)

def self_check(names, polys, exact, e0, n0, level, n_pts=1500, seed=7):
    """Random points inside the ORIGINAL polygons (exact even-odd test) must get the same name from the simplified file (borders within ~100 m excepted)."""
    rng = np.random.default_rng(seed)
    bb = []
    for proj in exact:
        if not proj: bb.append((1, 1, 0, 0)); continue
        al = np.vstack(proj); bb.append((al[:, 0].min(), al[:, 1].min(), al[:, 0].max(), al[:, 1].max()))
    bb = np.array(bb)
    sim = []
    for parts in polys:
        sim.append([[decode_ring(r) for r in rings] for rings in parts])
    px = rng.uniform(bb[:, 0].min(), bb[:, 2].max(), n_pts * 8); py = rng.uniform(bb[:, 1].min(), bb[:, 3].max(), n_pts * 8)
    ok = bad = miss = tried = 0
    for x, y in zip(px, py):
        cand = np.where((bb[:, 0] <= x) & (x <= bb[:, 2]) & (bb[:, 1] <= y) & (y <= bb[:, 3]))[0]
        hit = -1
        for i in cand:
            if any(in_ring(r, np.array([x]), np.array([y]))[0] for r in exact[i] if signed_area(r) < 0) and \
               not any(in_ring(r, np.array([x]), np.array([y]))[0] for r in exact[i] if signed_area(r) >= 0):
                hit = i; break
        if hit < 0: continue
        tried += 1
        gx, gz = x - e0, n0 - y; got = -1
        for i in cand:
            for rings in sim[i]:
                if in_ring(rings[0], np.array([gx]), np.array([gz]))[0] and not any(in_ring(h, np.array([gx]), np.array([gz]))[0] for h in rings[1:]):
                    got = i; break
            if got >= 0: break
        if got < 0: miss += 1
        elif names[got] == names[hit]: ok += 1
        else: bad += 1
        if tried >= n_pts: break
    print(f'self check ({level}): {tried} random points inside the original polygons: same name {ok}, no name (border gap) {miss}, other name {bad}')

if __name__ == '__main__':
    main()
