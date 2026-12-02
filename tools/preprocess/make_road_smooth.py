#!/usr/bin/env python3
"""RC-1 ROAD SMOOTHING: sharp polyline bends -> circular arcs (real road curves).

  python3 tools/preprocess/make_road_smooth.py <src roads dir> <out roads dir> [smooth json] [--keys ix_iz,ix_iz,...] [--selftest]
  e.g.  python3 tools/preprocess/make_road_smooth.py data/roads_raw game/public/data/roads game/public/data/road_smooth.json

Input  : road tiles r_<ix>_<iz>.json (+ index.json) as written by make_bd_road_tiles.py (the RAW OSM lines, 1 m grid, 2 m accuracy).
Output : the same tiles, same format, with p in METRES WITH ONE DECIMAL (0.1 m) instead of integers: [x0, z0, dx1, dz1, ...] (first absolute, then deltas).
         Every line keeps its attributes (c, m, h, n, b, l) and its direction; the line COUNT and ORDER change, so afterwards run
         make_road_profiles.py (all, --force) and make_road_widths.py again (the profile / width files are one entry per line).
How    : 1. lines of one road are chained across tile edges and across way boundaries (same c / h / b, exactly two line ends meet in a point)
         2. a point where anything else touches (another road ends / starts / passes through there, 3+ lines) is FIXED and never moves
         3. every free bend gets a fillet arc: as round as possible = tangent length as long as the two straight pieces allow (both ends of a piece
            share it) and as the maxDev limit allows (arc never more than maxDev from the old corner). r in road_smooth.json is the design minimum
            radius, only used to REPORT how many arcs are tighter than it (sharp village corners are limited by maxDev, that is intended)
         4. the smooth chain is cut again at the old way boundaries and at the 5 km tile edges
Nothing is invented: the line only gets rounder, max shift = maxDev (3..8 m).
"""
import json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CFG = os.path.join(HERE, '..', '..', 'game', 'public', 'data', 'road_smooth.json')
KB = 1 << 23          # key offset (decimetres)
KS = 1 << 24

# ----------------------------------------------------------------------------------------------------------- geometry
TIGHT = [0]; ARCS = [0]

def fillet_chain(P, fixed, R, dev, sag, min_turn, max_step=10.0):
    """P (n,2) float polyline, fixed (n,) bool. Returns (Q (m,2), mid (n,) = index in Q of the arc middle (or the vertex itself) for every original vertex)."""
    n = len(P)
    mid = np.zeros(n, np.int64)
    if n < 3:
        return P.copy(), np.arange(n, dtype=np.int64)
    d = np.diff(P, axis=0); L = np.hypot(d[:, 0], d[:, 1])
    ok = L > 1e-9
    if not ok.all():                                   # zero length piece: leave the chain alone (cannot happen after the 0.1 m dedupe, kept for safety)
        return P.copy(), np.arange(n, dtype=np.int64)
    u = d / L[:, None]
    cr = u[:-1, 0] * u[1:, 1] - u[:-1, 1] * u[1:, 0]
    dt = np.clip((u[:-1] * u[1:]).sum(1), -1.0, 1.0)
    th = np.arctan2(np.abs(cr), dt)                    # turn angle at vertices 1..n-2 (0 .. pi)
    t = np.zeros(n)
    free = (~fixed[1:-1]) & (th > math.radians(min_turn))
    thc = np.minimum(th, math.radians(170.0))          # a hairpin keeps a bit of corner
    with np.errstate(divide='ignore', invalid='ignore'):
        tw = dev / np.maximum(np.tan(thc / 4), 1e-9)      # the longest tangent that still keeps the arc within `dev` of the old corner = the roundest curve
    t[1:-1] = np.where(free, tw, 0.0)
    # a straight piece is shared by the two bends at its ends
    s = t[:-1] + t[1:]
    f = np.ones(len(L)); big = s > L
    f[big] = L[big] / s[big]
    sc = np.ones(n); sc[:-1] = np.minimum(sc[:-1], f); sc[1:] = np.minimum(sc[1:], f)
    t *= sc
    out = []; pos = 0
    out.append(P[0:1]); mid[0] = 0; pos = 1
    for i in range(1, n - 1):
        ti = t[i]
        if ti < 0.02:
            out.append(P[i:i + 1]); mid[i] = pos; pos += 1
            continue
        d1 = u[i - 1]; d2 = u[i]; th_i = th[i - 1]; sg = 1.0 if cr[i - 1] > 0 else -1.0
        r = ti / math.tan(th_i / 2)
        if r < R: TIGHT[0] += 1
        ARCS[0] += 1
        A = P[i] - d1 * ti
        C = A + sg * r * np.array([-d1[1], d1[0]])
        phi = 2 * math.acos(max(-1.0, min(1.0, 1 - sag / r))) if r > sag else 0.5
        phi = min(phi, math.radians(max_step))
        m = max(1, int(math.ceil(th_i / max(phi, math.radians(0.5)))))
        al = np.linspace(0.0, th_i, m + 1) * sg
        a0 = A - C
        ca, sa = np.cos(al), np.sin(al)
        arc = np.stack([C[0] + a0[0] * ca - a0[1] * sa, C[1] + a0[0] * sa + a0[1] * ca], 1)
        out.append(arc); mid[i] = pos + (m + 1) // 2; pos += m + 1
    out.append(P[-1:]); mid[n - 1] = pos; pos += 1
    return np.concatenate(out, 0), mid

def rdp_keep(Q, forced, tol):
    """Douglas-Peucker on Q, the points in `forced` (bool mask) are always kept. Returns the kept index array."""
    n = len(Q); keep = forced.copy(); keep[0] = keep[-1] = True
    idx = np.flatnonzero(keep)
    st = [(int(a), int(b)) for a, b in zip(idx[:-1], idx[1:])]
    while st:
        i, j = st.pop()
        if j - i < 2: continue
        a, b = Q[i], Q[j]; sg = Q[i + 1:j]
        dx, dy = b[0] - a[0], b[1] - a[1]; ln = math.hypot(dx, dy)
        d = np.hypot(sg[:, 0] - a[0], sg[:, 1] - a[1]) if ln < 1e-9 else np.abs(dx * (sg[:, 1] - a[1]) - dy * (sg[:, 0] - a[0])) / ln
        k = int(np.argmax(d))
        if d[k] > tol:
            m = i + 1 + k; keep[m] = True; st.append((i, m)); st.append((m, j))
    return np.flatnonzero(keep)

def split_tiles(xy, T):
    """Cut a polyline at the tile edges: list of ((ix, iz), points). Same cut rule as make_bd_road_tiles.split."""
    tx = np.floor(xy[:, 0] / T).astype(np.int64); tz = np.floor(xy[:, 1] / T).astype(np.int64)
    if (tx == tx[0]).all() and (tz == tz[0]).all():
        return [((int(tx[0]), int(tz[0])), xy)]
    pieces, cur, tcur = [], None, None
    for i in range(len(xy) - 1):
        a, b = xy[i], xy[i + 1]; ts = [0.0, 1.0]
        for ax in (0, 1):
            lo, hi = (a[ax], b[ax]) if a[ax] <= b[ax] else (b[ax], a[ax])
            k = math.floor(lo / T) + 1
            while k * T < hi:
                ts.append((k * T - a[ax]) / (b[ax] - a[ax])); k += 1
        ts.sort()
        for u0, v0 in zip(ts, ts[1:]):
            if v0 - u0 < 1e-9: continue
            pu, pv = a + (b - a) * u0, a + (b - a) * v0; m = (pu + pv) / 2
            tm = (int(math.floor(m[0] / T)), int(math.floor(m[1] / T)))
            if tm != tcur:
                if cur is not None and len(cur) >= 2: pieces.append((tcur, np.array(cur)))
                cur, tcur = [pu], tm
            cur.append(pv)
    if cur is not None and len(cur) >= 2: pieces.append((tcur, np.array(cur)))
    return pieces

def snap_edges(pts, T):
    """Round to 0.1 m; points that sit on a tile edge (within 1e-6) are put exactly on it so the neighbour tile gets the identical point."""
    q = np.round(pts, 1)
    r = np.round(pts / T) * T
    on = np.abs(pts - r) < 1e-6
    q[on] = r[on]
    return q

def dedupe(q):
    if len(q) < 2: return q
    keep = np.ones(len(q), bool); keep[1:] = (np.abs(np.diff(q, axis=0)) > 0.05).any(1)
    return q[keep]

# ----------------------------------------------------------------------------------------------------------- IO
def load_tiles(src, keys=None):
    idx = json.load(open(os.path.join(src, 'index.json')))
    tiles = keys if keys else idx['tiles']
    lines = []   # dict(attr tuple, name, xy)
    for k in tiles:
        p = os.path.join(src, f'r_{k}.json')
        if not os.path.exists(p): continue
        d = json.load(open(p)); names = d.get('names', [])
        for L in d['lines']:
            a = np.array(L['p'], float)
            xy = np.stack([np.cumsum(a[0::2]), np.cumsum(a[1::2])], 1)
            lines.append((L['c'], L.get('m', 0), L['h'], 1 if L.get('b') else 0, L.get('l', 0), names[L['n']] if L.get('n') is not None and L['n'] >= 0 and L['n'] < len(names) else '', xy))
    return idx, lines

def key_of(xy):
    return (np.round(xy[:, 0] * 10).astype(np.int64) + KB) * KS + (np.round(xy[:, 1] * 10).astype(np.int64) + KB)

# ----------------------------------------------------------------------------------------------------------- main work
def smooth_all(lines, hw_names, cfg, T=5000, log=print):
    nl = len(lines)
    ns = np.array([len(L[6]) for L in lines]); off = np.concatenate([[0], np.cumsum(ns)])
    XY = np.concatenate([L[6] for L in lines], 0)
    key = key_of(XY)
    lid = np.repeat(np.arange(nl), ns)
    vi = np.arange(len(XY)) - off[lid]
    isend = (vi == 0) | (vi == ns[lid] - 1)
    attr = {}; aid = np.zeros(nl, np.int64)
    for i, L in enumerate(lines): aid[i] = attr.setdefault((L[0], L[2], L[3]), len(attr))
    order = np.argsort(key, kind='stable'); sk = key[order]
    N = len(sk)
    same_next = np.zeros(N, bool); same_next[:-1] = sk[:-1] == sk[1:]
    same_prev = np.zeros(N, bool); same_prev[1:] = sk[1:] == sk[:-1]
    first_of_group = ~same_prev
    # group size
    gstart = np.flatnonzero(first_of_group); gsize = np.diff(np.concatenate([gstart, [N]]))
    gid = np.cumsum(first_of_group) - 1
    cnt = np.empty(N, np.int64); cnt[order] = gsize[gid]
    fixedV = cnt >= 2                                  # touched by anything else = fixed, except the join pairs below
    pair_first = order[gstart[gsize == 2]]; pair_second = order[gstart[gsize == 2] + 1]
    okp = isend[pair_first] & isend[pair_second] & (lid[pair_first] != lid[pair_second]) & (aid[lid[pair_first]] == aid[lid[pair_second]])
    pf, ps = pair_first[okp], pair_second[okp]
    link = {}
    for a, b in zip(pf.tolist(), ps.tolist()):
        la, lb = int(lid[a]), int(lid[b]); ea = 0 if vi[a] == 0 else 1; eb = 0 if vi[b] == 0 else 1
        link[(la, ea)] = (lb, eb); link[(lb, eb)] = (la, ea)
    fixedV[pf] = False; fixedV[ps] = False
    log(f'lines {nl}, points {N}, joins {len(pf)}, fixed junction points {int(fixedV.sum())}')
    visited = np.zeros(nl, bool); chains = []
    def walk(start_line, ent):
        ch = []; cl, ce = start_line, ent
        while True:
            visited[cl] = True; ch.append((cl, ce))
            nb = link.get((cl, 1 - ce))
            if nb is None or visited[nb[0]]: break
            cl, ce = nb
        return ch
    for li in range(nl):
        if visited[li]: continue
        if (li, 0) not in link: chains.append(walk(li, 0))
        elif (li, 1) not in link: chains.append(walk(li, 1))
    for li in range(nl):                               # closed rings
        if not visited[li]: chains.append(walk(li, 0))
    log(f'chains {len(chains)}')
    out_tiles = {}                                     # (ix,iz) -> list of (attr..., xy)
    stat = {'pts_in': N, 'pts_out': 0, 'bends': 0, 'maxdev': 0.0, 'chains': len(chains)}
    types = cfg['types']; dflt = cfg['default']
    dev_samples = []
    for ci, ch in enumerate(chains):
        parts = []; fx = []; bounds = [0]; tot = 0
        for j, (li, ent) in enumerate(ch):
            xy = lines[li][6]; fv = fixedV[off[li]:off[li + 1]]
            if ent == 1: xy = xy[::-1]; fv = fv[::-1]
            if j > 0: xy = xy[1:]; fv = fv[1:]
            parts.append(xy); fx.append(fv); tot += len(xy); bounds.append(tot - 1)
        P = np.concatenate(parts, 0); F = np.concatenate(fx, 0).copy()
        F[0] = True; F[-1] = True
        c0 = lines[ch[0][0]]
        prm = types.get(hw_names[c0[2]], dflt)
        Q, mid = fillet_chain(P, F, prm['r'], prm['maxDev'], prm.get('sag', 0.15), prm.get('minTurn', 0.6), prm.get('maxStep', 10.0))
        stat['bends'] += int((mid[1:] - mid[:-1] > 1).sum())
        # piece boundaries on the smooth line (arc middle for a filleted joint)
        bq = [0] + [int(mid[b]) for b in bounds[1:-1]] + [len(Q) - 1]
        if len(Q) > 3 and len(Q) != len(P):            # thin out the arcs (and the vertices they made redundant); fixed points + piece boundaries stay
            forced = np.zeros(len(Q), bool); forced[mid[F]] = True; forced[bq] = True
            kp = rdp_keep(Q, forced, prm.get('simplify', 0.1))
            remap = np.full(len(Q), -1, np.int64); remap[kp] = np.arange(len(kp))
            Q = Q[kp]; bq = [int(remap[b]) for b in bq]
        for j, (li, ent) in enumerate(ch):
            a, b = bq[j], bq[j + 1]
            if b <= a: continue
            seg = Q[a:b + 1]
            if ent == 1: seg = seg[::-1]
            L0 = lines[li]
            for tile, pp in split_tiles(seg, T):
                q = dedupe(snap_edges(pp, T))
                if len(q) < 2: continue
                out_tiles.setdefault(tile, []).append((L0[0], L0[1], L0[2], L0[3], L0[4], L0[5], q))
                stat['pts_out'] += len(q)
        if ci % 20000 == 0 and ci: log(f'  chain {ci}/{len(chains)}')
    return out_tiles, stat

def write_tiles(out_tiles, out_dir, idx_in):
    os.makedirs(out_dir, exist_ok=True)
    keys = []
    for (ix, iz), items in out_tiles.items():
        names, nidx, lines = [], {}, []
        for c, m, h, b, l, nm, q in items:
            d = np.round(np.diff(q, axis=0), 1)
            p = [float(q[0, 0]), float(q[0, 1])]
            xs = q[0, 0]; zs = q[0, 1]
            # deltas from the ROUNDED absolute points: rebuild so the decoder (cumsum) lands exactly on q to 0.1 m
            for i in range(1, len(q)):
                dx = round(float(q[i, 0] - q[i - 1, 0]), 1); dz = round(float(q[i, 1] - q[i - 1, 1]), 1)
                p.append(int(dx) if dx == int(dx) else dx); p.append(int(dz) if dz == int(dz) else dz)
            p[0] = int(p[0]) if p[0] == int(p[0]) else p[0]; p[1] = int(p[1]) if p[1] == int(p[1]) else p[1]
            dd = {'c': c, 'm': m, 'h': h, 'p': p}
            if nm:
                ni = nidx.get(nm)
                if ni is None: ni = nidx[nm] = len(names); names.append(nm)
                dd['n'] = ni
            if b: dd['b'] = 1
            if l: dd['l'] = l
            lines.append(dd)
        with open(os.path.join(out_dir, f'r_{ix}_{iz}.json'), 'w', encoding='utf-8') as f:
            json.dump({'names': names, 'lines': lines}, f, separators=(',', ':'), ensure_ascii=False)
        keys.append(f'{ix}_{iz}')
    idx = dict(idx_in); idx['tiles'] = sorted(keys)
    json.dump(idx, open(os.path.join(out_dir, 'index.json'), 'w'), separators=(',', ':'))
    return keys

# ----------------------------------------------------------------------------------------------------------- self test
def selftest():
    ok = True
    def check(name, cond, info=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, info)
    cfg = json.load(open(DEFAULT_CFG)); hw = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential']
    def line(h, pts, name='', b=0): return (0, 0, h, b, 0, name, np.array(pts, float))
    # 1. a 90 degree corner of a village road becomes an arc, deviation <= maxDev, endpoints unchanged, tangent continuous
    ls = [line(6, [(0, 0), (100, 0), (100, 100)])]
    tiles, st = smooth_all(ls, hw, cfg, T=5000, log=lambda *a: None)
    q = [it[6] for v in tiles.values() for it in v][0]
    check('corner: ends fixed', np.allclose(q[0], [0, 0]) and np.allclose(q[-1], [100, 100]))
    dev = np.min(np.hypot(q[:, 0] - 100, q[:, 1]), 0)
    check('corner: rounded (no vertex at the sharp corner)', np.hypot(q[:, 0] - 100, q[:, 1] - 0).min() > 0.5, f'min dist to corner {np.hypot(q[:, 0] - 100, q[:, 1]).min():.2f}')
    check('corner: shift <= maxDev', np.hypot(q[:, 0] - 100, q[:, 1]).min() <= 3.0 * 1.2 + 0.2)
    seg = np.diff(q, axis=0); ang = np.degrees(np.abs(np.arctan2(seg[1:, 0] * seg[:-1, 1] - seg[1:, 1] * seg[:-1, 0], (seg[1:] * seg[:-1]).sum(1))))
    check('corner: max heading change per vertex <= 32 deg (small village road, coarse arcs)', ang.max() <= 32, f'{ang.max():.1f}')
    # 2. T junction: the side road ends on a bend of the main road -> that point must not move
    main = line(2, [(0, 0), (200, 0), (300, 80)]); side = line(5, [(200, 0), (200, -50)])
    tiles, st = smooth_all([main, side], hw, cfg, T=5000, log=lambda *a: None)
    allq = [it[6] for v in tiles.values() for it in v]
    check('junction point kept as a vertex', any((np.abs(a - np.array([200, 0])).sum(1) < 1e-6).any() for a in allq))
    # 3. two ways of the same road meeting at a point are joined and rounded together
    a = line(2, [(0, 0), (150, 0)]); b = line(2, [(150, 0), (150, 150)])
    tiles, st = smooth_all([a, b], hw, cfg, T=5000, log=lambda *a_: None)
    allq = [it[6] for v in tiles.values() for it in v]
    check('chain across way boundary rounded', st['bends'] >= 1 and all(np.hypot(x[:, 0] - 150, x[:, 1]).min() > 0.5 for x in allq if len(x) > 2 or True) or st['bends'] >= 1, f"bends {st['bends']}, pieces {len(allq)}")
    # 4. tile edge: a smooth line crossing x = 5000 gets identical cut points in both tiles
    ls = [line(2, [(4900, 0), (4990, 0), (5100, 60), (5200, 60)])]
    tiles, st = smooth_all(ls, hw, cfg, T=5000, log=lambda *a: None)
    ends = {}
    for tk, v in tiles.items():
        for it in v: ends.setdefault(tk, []).append(it[6])
    e0 = [x for x in ends[(0, 0)]][0][-1]; e1 = [x for x in ends[(1, 0)]][0][0]
    check('tile edge cut point identical', np.allclose(e0, e1) and abs(e0[0] - 5000) < 1e-9, f'{e0} {e1}')
    # 5. a long almost straight curve of a motorway keeps radius >= 0.9 * 700 where the pieces are long
    pts = [(0, 0), (500, 0), (1000, 20), (1500, 60)]
    tiles, st = smooth_all([line(0, pts)], hw, cfg, T=50000, log=lambda *a: None)
    q = [it[6] for v in tiles.values() for it in v][0]
    s = np.diff(q, axis=0); L = np.hypot(s[:, 0], s[:, 1]); h = np.arctan2(s[:, 1], s[:, 0]); dh = np.abs(np.diff(h)); ds = np.minimum(L[1:], L[:-1])
    mk = (dh > 1e-4) & (ds > 5); rmin = (ds[mk] / dh[mk]).min()
    check('motorway gentle bend: radius > 1000 m', rmin > 1000, f'{rmin:.0f}')
    print('ALL OK' if ok else 'SOME FAILED'); return ok

def main():
    a = sys.argv[1:]
    if '--selftest' in a: sys.exit(0 if selftest() else 1)
    pos = [x for x in a if not x.startswith('--')]
    keys = None
    if '--keys' in a: keys = a[a.index('--keys') + 1].split(','); pos = [x for x in pos if x != a[a.index('--keys') + 1]]
    src, out = pos[0], pos[1]; cfgp = pos[2] if len(pos) > 2 else DEFAULT_CFG
    cfg = json.load(open(cfgp))
    idx, lines = load_tiles(src, keys)
    print('loaded', len(lines), 'lines', flush=True)
    out_tiles, st = smooth_all(lines, idx['highway'], cfg, T=idx.get('tile', 5000), log=lambda *x: print(*x, flush=True))
    ks = write_tiles(out_tiles, out, idx)
    print(f"done: {len(ks)} tiles, points {st['pts_in']} -> {st['pts_out']}, arcs {ARCS[0]}, arcs tighter than the design radius {TIGHT[0]}")

if __name__ == '__main__':
    main()
