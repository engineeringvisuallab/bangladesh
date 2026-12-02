#!/usr/bin/env python3
"""
RD-1  ROAD PROFILE SOLVER (whole country, offline).  Rules: docs/ROAD_RIVER_LOGIC_BN.md sections 1-2, table: game/public/data/road_design.json

For every road centre line the tool computes the CROWN HEIGHT z (metres above sea level, same datum as the DEM / game ground) at every vertex:
  1. ground g(s) from the DEM every `step` m (bridge pieces: ground is interpolated between the two ends, the road does not dip into the river)
  2. smooth: moving average, window by class (a highway ignores small bumps, a village road follows more)
  3. crown z0 = smooth ground + class height (typical: highway 4.5 m (range 3-10) > regional 3.2 > upazila 2.0 > village 1.0 (0.5-2) > kacha 0.6 > footpath 0.3; low wet land -> higher, hill land -> lower)
  4. grade limit (forward + backward passes): |dz/ds| <= class grade (hill: the road is partly cut, partly filled)
  5. junctions, STEP BY STEP: classes are solved from the highest to the lowest. A lower road that ends on a higher (or longer same-class) road climbs
     to the crown of THAT road (not of the highway) and comes back to its own level over a ramp L = |dz| / rampGrade.
Pieces of one road that the OSM tiles cut at a node / tile edge are first joined into chains (same class, straight through) so smoothing is continuous.

  python3 tools/preprocess/make_road_profiles.py run <data dir> --tiles -1_-39,-1_-38 [--margin 1] [--out <dir>] [--design <json>]
  python3 tools/preprocess/make_road_profiles.py selftest [<data dir>]

Output: <data dir>/roads/prof/z_<ix>_<iz>.json  {"v":1,"u":0.1,"z":[ [z0, dz1, dz2 ...], ... ]}   one entry per line of roads/r_<ix>_<iz>.json (same order, one value per vertex),
        z = crown in units of 0.1 m, delta coded (first value absolute).  roads/prof/index.json  {"u":0.1,"tiles":[...]}
Needs numpy + scipy.  Everything here is an ESTIMATE (survey data replaces it, `e` flag stays in the package roads).
"""
import json, math, os, sys, zlib
import numpy as np
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DESIGN = os.path.join(HERE, '..', '..', 'game', 'public', 'data', 'road_design.json')

# ----------------------------------------------------------------------------------------------------------- DEM (same decoder as game/src/terrain/BdDem.ts)
class Dem:
    def __init__(self, data_dir):
        meta = json.load(open(os.path.join(data_dir, 'bd_meta.json')))
        d = meta['dem']; self.cell = d['cell']; self.cols = d['cols']; self.rows = d['rows']
        self.x0 = meta['x0']; self.z0 = meta['z0']
        raw = np.frombuffer(zlib.decompress(open(os.path.join(data_dir, d['file']), 'rb').read()), np.uint8)
        n = self.cols * self.rows
        if len(raw) != 2 * n: raise ValueError('DEM size mismatch')
        q = ((raw[:n].astype(np.uint16) << 8) | raw[n:]).reshape(self.rows, self.cols)
        e = np.cumsum(q, axis=0, dtype=np.uint16)
        q = np.cumsum(e, axis=1, dtype=np.uint16)
        self.h = (q.astype(np.float32) / d['scale'] - d['offset'])

    def height(self, x, z):
        """Catmull-Rom bicubic, metres, game coordinates (x east, z south). Same as BdDem.height."""
        x = np.asarray(x, float); z = np.asarray(z, float)
        u = (x - self.x0) / self.cell - 0.5; v = (z - self.z0) / self.cell - 0.5
        i = np.floor(u).astype(np.int64); j = np.floor(v).astype(np.int64); fu = u - i; fv = v - j
        def w(f):
            f2 = f * f; f3 = f2 * f
            return (0.5 * (-f3 + 2 * f2 - f), 0.5 * (3 * f3 - 5 * f2 + 2), 0.5 * (-3 * f3 + 4 * f2 + f), 0.5 * (f3 - f2))
        wu, wv = w(fu), w(fv); r = 0.0
        for k in range(4):
            jj = np.clip(j - 1 + k, 0, self.rows - 1); row = 0.0
            for m in range(4):
                ii = np.clip(i - 1 + m, 0, self.cols - 1); row = row + wu[m] * self.h[jj, ii]
            r = r + wv[k] * row
        return r

# ----------------------------------------------------------------------------------------------------------- road tiles
def read_tile(path, hw, design):
    d = json.load(open(path)); out = []
    for k, L in enumerate(d['lines']):
        p = np.array(L['p'], np.int64)
        xy = np.stack([np.cumsum(p[0::2]), np.cumsum(p[1::2])], 1).astype(float)
        out.append({'k': k, 'cls': design['osm'].get(hw[L['h']], 3), 'b': 1 if L.get('b') else 0, 'xy': xy})
    return out

# ----------------------------------------------------------------------------------------------------------- chains
def pair_ends(lines, turn_deg):
    """Link line ends that are the SAME road continuing: {(line, end): (line, end)}.  end 0 = first vertex, 1 = last vertex."""
    occ = {}
    for li, L in enumerate(lines):
        xy = L['xy']; n = len(xy)
        for vi in range(n):
            occ.setdefault((int(round(xy[vi, 0])), int(round(xy[vi, 1]))), []).append((li, 0 if vi == 0 else (1 if vi == n - 1 else 2)))
    link = {}
    for lst in occ.values():
        ends = [(li, w) for li, w in lst if w < 2 and len(lines[li]['xy']) >= 2]
        if len(ends) < 2: continue
        cmin = min(lines[li]['cls'] for li, w in ends)
        if any(w == 2 and lines[li]['cls'] <= cmin for li, w in lst): continue   # a road of this rank passes straight through here
        ec = [e for e in ends if lines[e[0]]['cls'] == cmin]
        if len(ec) != 2 or ec[0][0] == ec[1][0]: continue
        if len(lst) > 2:                                                          # a junction: only join when the road goes (nearly) straight on
            vs = []
            for li, w in ec:
                xy = lines[li]['xy']; vs.append(xy[1] - xy[0] if w == 0 else xy[-2] - xy[-1])
            c = float(np.dot(vs[0], vs[1]) / (np.linalg.norm(vs[0]) * np.linalg.norm(vs[1]) + 1e-9))
            if math.degrees(math.acos(max(-1.0, min(1.0, -c)))) > turn_deg: continue
        link[ec[0]] = ec[1]; link[ec[1]] = ec[0]
    return link

def build_chains(lines, link):
    seen = set(); chains = []
    for li0 in range(len(lines)):
        if li0 in seen: continue
        cur = (li0, 0); guard = 0
        while True:                                   # walk back to the beginning of the chain
            nb = link.get(cur)
            if nb is None: break
            prev = (nb[0], 1 - nb[1])
            if prev[0] == li0 or guard > len(lines): break
            cur = prev; guard += 1
        seq = []; c = cur
        while c[0] not in seen:                       # walk forward
            seen.add(c[0]); seq.append(c)
            nb = link.get((c[0], 1 - c[1]))
            if nb is None: break
            c = (nb[0], nb[1])
        chains.append(seq)
    return chains

# ----------------------------------------------------------------------------------------------------------- 1D helpers
def moving_mean(a, half):
    """Mean of a[i-half .. i+half], the window is cut at the ends (the end keeps its own local ground)."""
    n = len(a); cs = np.concatenate([[0.0], np.cumsum(a)]); i = np.arange(n)
    lo = np.maximum(0, i - half); hi = np.minimum(n - 1, i + half)
    return (cs[hi + 1] - cs[lo]) / (hi - lo + 1)

def crown_height(c, gs, rule):
    """Crown above the smoothed ground for class `c` at ground level gs (m above sea): low wet land -> higher (towards hMax), hill land -> lower (towards hMin)."""
    low = np.clip((rule['lowM'] - gs) / max(rule['lowM'], 1e-6), 0.0, 1.0)
    hill = np.clip((gs - rule['hillFromM']) / max(rule['hillFullM'] - rule['hillFromM'], 1e-6), 0.0, 1.0)
    h = c['h'] + (c['hMax'] - c['h']) * low - (c['h'] - c['hMin']) * hill
    return np.clip(h, c['hMin'], c['hMax'])

def limit_grade(z, ds, grade, passes=2):
    z = z.copy()
    for _ in range(passes):
        for i in range(1, len(z)):
            m = grade * ds[i - 1]; z[i] = min(max(z[i], z[i - 1] - m), z[i - 1] + m)
        for i in range(len(z) - 2, -1, -1):
            m = grade * ds[i]; z[i] = min(max(z[i], z[i + 1] - m), z[i + 1] + m)
    return z

# ----------------------------------------------------------------------------------------------------------- solver
class Chain:
    pass

def solve(lines, ground, design, stats=None):
    """lines: [{'xy': Nx2 game metres, 'cls': 0..5, 'b': bridge flag}], ground(x, z) -> m.  Returns z per line (array per vertex, metres)."""
    D = design['classes']; step = float(design['step']); ramp_g = float(design['rampGrade']); snap = float(design['snapM'])
    chains = []
    for seq in build_chains(lines, pair_ends(lines, design['mergeTurnDeg'])):
        ch = Chain(); ch.seq = seq; ch.cls = lines[seq[0][0]]['cls']
        pts, segb, ch.slices = [], [], []
        for li, st in seq:
            xy = lines[li]['xy']; xy = xy if st == 0 else xy[::-1]
            a = len(pts) - 1 if pts else 0                       # first vertex of this line inside the chain (shared with the previous line's last)
            ch.slices.append((li, st, a, len(xy)))
            if pts: pts.extend(list(xy[1:]))
            else: pts.extend(list(xy))
            segb.extend([lines[li]['b']] * (len(xy) - 1))
        ch.xy = np.array(pts); ch.segb = np.array(segb, bool)
        sv = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(ch.xy, axis=0).T))]); ch.sv = sv
        L = sv[-1]
        s = np.arange(0.0, L, step); s = np.concatenate([s, [L]]) if len(s) == 0 or L - s[-1] > 1e-6 else s
        ch.s = s; ch.px = np.interp(s, sv, ch.xy[:, 0]); ch.pz = np.interp(s, sv, ch.xy[:, 1])
        ch.length = float(L); chains.append(ch)
    # unanchored profile of every chain
    for ch in chains:
        c = D[ch.cls]; g = np.asarray(ground(ch.px, ch.pz), float); ch.g = g
        seg = np.clip(np.searchsorted(ch.sv, ch.s, side='right') - 1, 0, max(len(ch.segb) - 1, 0))
        ch.bridge = ch.segb[seg] if len(ch.segb) else np.zeros(len(ch.s), bool)
        gm = g.copy()
        if ch.bridge.any() and (~ch.bridge).any(): gm[ch.bridge] = np.interp(ch.s[ch.bridge], ch.s[~ch.bridge], g[~ch.bridge])
        half = max(1, int(round(c['window'] / 2.0 / step)))
        gs = moving_mean(gm, half)
        ds = np.diff(ch.s) if len(ch.s) > 1 else np.array([1.0])
        zc = gs + crown_height(c, gs, design['terrainRule'])
        ch.z0 = limit_grade(zc, ds, c['grade']) if len(ch.s) > 1 else zc
        ch.z = ch.z0.copy(); ch.ramps = []; ch.done = False
    # junctions: highest class first, longer chain first inside a class
    X = np.concatenate([np.stack([ch.px, ch.pz], 1) for ch in chains]) if chains else np.zeros((0, 2))
    cid = np.concatenate([np.full(len(ch.s), i) for i, ch in enumerate(chains)]) if chains else np.zeros(0, int)
    sid = np.concatenate([np.arange(len(ch.s)) for ch in chains]) if chains else np.zeros(0, int)
    tree = cKDTree(X) if len(X) else None
    def anchor(P, me):
        best = None
        for q in tree.query_ball_point(P, snap):
            cj = int(cid[q]); o = chains[cj]
            if cj == me or not (o.cls < chains[me].cls or (o.cls == chains[me].cls and o.done)): continue
            d = float(np.hypot(*(X[q] - P)))
            if best is None or d < best[0]: best = (d, cj, int(sid[q]))
        if best is None: return None
        _, cj, t = best; o = chains[cj]; zz = o.z; bd = None
        for a, b in ((t - 1, t), (t, t + 1)):
            if a < 0 or b >= len(o.s): continue
            A = np.array([o.px[a], o.pz[a]]); B = np.array([o.px[b], o.pz[b]]); AB = B - A
            u = float(np.clip(np.dot(P - A, AB) / (np.dot(AB, AB) + 1e-9), 0, 1)); d = float(np.hypot(*(A + AB * u - P)))
            if bd is None or d < bd[0]: bd = (d, zz[a] + (zz[b] - zz[a]) * u)
        return bd[1] if bd else float(zz[t])
    order = sorted(range(len(chains)), key=lambda i: (chains[i].cls, -chains[i].length))
    nanch = 0
    for i in order:
        ch = chains[i]; z = ch.z0.copy()
        if tree is not None and len(ch.s) > 1:
            S = float(ch.s[-1]); anc = []
            for end in (0, 1):
                P = np.array([ch.px[0], ch.pz[0]]) if end == 0 else np.array([ch.px[-1], ch.pz[-1]])
                Zn = anchor(P, i)
                anc.append(None if Zn is None else (Zn - (z[0] if end == 0 else z[-1]), Zn))
            L0 = abs(anc[0][0]) / ramp_g if anc[0] else 0.0; L1 = abs(anc[1][0]) / ramp_g if anc[1] else 0.0
            d0 = anc[0][0] if anc[0] else 0.0; d1 = anc[1][0] if anc[1] else 0.0
            a = max(0.0, 1.0 - S / L1) if L1 > 1e-6 else 0.0      # how much the end-1 ramp still lifts the start of a SHORT chain (and the other way)
            b = max(0.0, 1.0 - S / L0) if L0 > 1e-6 else 0.0
            det = 1.0 - a * b
            e0 = (d0 - a * d1) / det; e1 = (d1 - b * d0) / det    # corrected ramp heights: both ends land exactly on the crowns they join
            if anc[0]:
                z = z + e0 * (np.maximum(0.0, 1.0 - ch.s / L0) if L0 > 1e-6 else (ch.s < 1e-6)); ch.ramps.append((0, L0, anc[0][1])); nanch += 1
            if anc[1]:
                dist = S - ch.s
                z = z + e1 * (np.maximum(0.0, 1.0 - dist / L1) if L1 > 1e-6 else (dist < 1e-6)); ch.ramps.append((1, L1, anc[1][1])); nanch += 1
        ch.z = z; ch.done = True
    out = [None] * len(lines)
    for ch in chains:
        zv = np.interp(ch.sv, ch.s, ch.z)
        for li, st, a, n in ch.slices:
            seg = zv[a:a + n]; out[li] = seg if st == 0 else seg[::-1]
    if stats is not None: stats.update({'chains': len(chains), 'anchors': nanch, 'chain_objs': chains})
    return out

# ----------------------------------------------------------------------------------------------------------- run
def load_design(path=None):
    return json.load(open(path or DEFAULT_DESIGN))

def run(data_dir, tiles, margin, out_dir, design_path):
    design = load_design(design_path); dem = Dem(data_dir); rd = os.path.join(data_dir, 'roads')
    idx = json.load(open(os.path.join(rd, 'index.json'))); have = set(idx['tiles']); hw = idx['highway']
    want = []
    for t in tiles:
        if t not in have: print('no road tile', t); continue
        want.append(t)
    load = set(want)
    for t in want:
        ix, iz = map(int, t.split('_'))
        for dx in range(-margin, margin + 1):
            for dz in range(-margin, margin + 1):
                k = f'{ix + dx}_{iz + dz}'
                if k in have: load.add(k)
    lines, owner = [], []
    for t in sorted(load):
        for L in read_tile(os.path.join(rd, f'r_{t}.json'), hw, design): lines.append(L); owner.append((t, L['k']))
    print(f'{len(load)} tiles loaded, {len(lines)} lines', flush=True)
    st = {}; zs = solve(lines, lambda x, z: dem.height(x, z), design, st)
    print(f"{st['chains']} chains, {st['anchors']} junction anchors")
    pd = out_dir or os.path.join(rd, 'prof'); os.makedirs(pd, exist_ok=True)
    per = {t: {} for t in want}
    for (t, k), z in zip(owner, zs):
        if t in per: per[t][k] = z
    for t in want:
        d = json.load(open(os.path.join(rd, f'r_{t}.json'))); arr = []
        for k in range(len(d['lines'])):
            q = np.round(per[t][k] * 10).astype(np.int64); arr.append([int(q[0])] + [int(v) for v in np.diff(q)])
        json.dump({'v': 1, 'u': 0.1, 'z': arr}, open(os.path.join(pd, f'z_{t}.json'), 'w'), separators=(',', ':'))
    ip = os.path.join(pd, 'index.json'); old = json.load(open(ip))['tiles'] if os.path.exists(ip) else []
    json.dump({'u': 0.1, 'tiles': sorted(set(old) | set(want))}, open(ip, 'w'), separators=(',', ':'))
    return lines, owner, zs, st, dem, design

def report(lines, zs, st, dem, design):
    D = design['classes']; res = {}
    for c in range(len(D)):
        zz, gg = [], []
        for L, z in zip(lines, zs):
            if L['cls'] == c and not L['b']: zz.append(z); gg.append(dem.height(L['xy'][:, 0], L['xy'][:, 1]))
        if zz:
            a = np.concatenate(zz) - np.concatenate(gg)
            res[D[c]['name']] = {'points': int(len(a)), 'median_above_ground_m': round(float(np.median(a)), 2), 'p10': round(float(np.percentile(a, 10)), 2), 'p90': round(float(np.percentile(a, 90)), 2),
                                 'cut_gt_0.5m_pct': round(float((a < -0.5).mean() * 100), 1), 'max_cut_m': round(float(-a.min()), 2) if a.min() < 0 else 0.0}
    return res

# ----------------------------------------------------------------------------------------------------------- selftest
def selftest(data_dir=None):
    des = load_design(); ok = [0, 0]
    def check(name, cond, info=''):
        ok[0 if cond else 1] += 1; print(('  OK   ' if cond else '  FAIL ') + name + (('  ' + info) if info else ''))
    def line(pts, cls, b=0): return {'xy': np.array(pts, float), 'cls': cls, 'b': b}
    def zat(L, z, x, zz):                                  # z of the vertex closest to (x, zz)
        d = np.hypot(L['xy'][:, 0] - x, L['xy'][:, 1] - zz); return float(z[int(np.argmin(d))])
    H = des['classes']
    print('1. flat ground 10 m: highway (east-west) + regional T + village T on the regional')
    hwy = line([(x, 0) for x in range(-2000, 2001, 100)], 0)
    reg = line([(0, zz) for zz in range(0, 1501, 10)], 1)
    vil = line([(xx, 1000) for xx in range(0, 1001, 10)], 3)
    zs = solve([hwy, reg, vil], lambda x, z: np.full(np.shape(x), 10.0), des)
    zh_, zr_, zv_ = 10 + H[0]['h'], 10 + H[1]['h'], 10 + H[3]['h']
    check(f'highway crown {zh_:.2f} (10 + {H[0]["h"]})', abs(zs[0].mean() - zh_) < 1e-6, f'{zs[0].mean():.3f}')
    check(f'regional far end {zr_:.2f}', abs(zs[1][-1] - zr_) < 1e-6, f'{zs[1][-1]:.3f}')
    check('regional meets highway', abs(zat(reg, zs[1], 0, 0) - zh_) < 0.05, f'{zat(reg, zs[1], 0, 0):.3f}')
    check(f'village far end {zv_:.2f}', abs(zs[2][-1] - zv_) < 1e-6, f'{zs[2][-1]:.3f}')
    check(f'village meets regional ({zr_:.2f}, NOT the highway {zh_:.2f})', abs(zat(vil, zs[2], 0, 1000) - zr_) < 0.05, f'{zat(vil, zs[2], 0, 1000):.3f}')
    rl = (zh_ - zr_) / des['rampGrade']; sr = reg['xy'][:, 1]
    k = np.where(zs[1] < zr_ + 0.005)[0][0]
    check(f'regional ramp length {rl:.1f} m ({zh_ - zr_:.2f} m / 6.67 %)', abs(sr[k] - rl) <= 10.5, f'own level reached after {sr[k]:.0f} m')
    rv = (zr_ - zv_) / des['rampGrade']; sv = vil['xy'][:, 0]; kv = np.where(zs[2] < zv_ + 0.005)[0][0]
    check(f'village ramp length {rv:.1f} m ({zr_ - zv_:.2f} m / 6.67 %)', abs(sv[kv] - rv) <= 10.5, f'own level reached after {sv[kv]:.0f} m')
    check('order highway > regional > village (far ends)', zs[0].mean() > zs[1][-1] > zs[2][-1])
    print('1b. land type: same road on tidal land, ordinary land, hill land')
    for cls_, nm in ((0, 'highway'), (3, 'village')):
        c_ = H[cls_]; out = []
        for g_ in (1.0, 10.0, 60.0):
            zz = solve([line([(x, 0) for x in range(0, 2001, 100)], cls_)], lambda x, z, g_=g_: np.full(np.shape(x), g_), des)[0]
            out.append(float(zz.mean()) - g_)
        check(f'{nm}: tidal land {out[0]:.2f} > ordinary {out[1]:.2f} > hill {out[2]:.2f} m, inside {c_["hMin"]}..{c_["hMax"]} m', out[0] > out[1] > out[2] and c_['hMin'] <= out[2] and out[0] <= c_['hMax'] + 1e-9 and abs(out[1] - c_['h']) < 1e-6)
    print('2. grade limit: ground rises 5 %')
    hill = line([(x, 0) for x in range(0, 3001, 50)], 0)
    zs = solve([hill], lambda x, z: 10 + 0.05 * np.asarray(x, float), des)[0]
    g = np.abs(np.diff(zs) / np.diff(hill['xy'][:, 0])).max()
    check('highway grade <= 3 %', g <= H[0]['grade'] + 1e-6, f'max {g * 100:.2f} %')
    vh = line([(x, 0) for x in range(0, 3001, 50)], 3)
    zv = solve([vh], lambda x, z: 10 + 0.05 * np.asarray(x, float), des)[0]
    check('village road follows a 5 % hill (<= 7 %)', np.abs(np.diff(zv) / 50).max() <= H[3]['grade'] + 1e-6 and abs(zv[-1] - zv[0] - 150) < 3.5, f'rise {zv[-1] - zv[0]:.1f} m')
    print('3. bumps: ground = 0.5 m sine, wave length 60 m')
    bump = lambda x, z: 0.5 * np.sin(np.asarray(x, float) * 2 * math.pi / 60.0)
    zh = solve([line([(x, 0) for x in range(0, 3001, 20)], 0)], bump, des)[0]
    zvv = solve([line([(x, 0) for x in range(0, 3001, 20)], 3)], bump, des)[0]
    check('highway ignores bumps (ripple < 0.05 m)', float(np.ptp(zh[60:-60])) < 0.05, f'{np.ptp(zh[60:-60]):.3f} m')
    check('village road follows less strictly (ripple < 0.45 m)', float(np.ptp(zvv[40:-40])) < 0.45, f'{np.ptp(zvv[40:-40]):.3f} m')
    print('4. bridge over an 8 m deep river pit (50 m wide)')
    pit = lambda x, z: 10.0 - 8.0 * ((np.asarray(x, float) > 1000) & (np.asarray(x, float) < 1050))
    zs = solve([line([(x, 0) for x in range(0, 1001, 100)], 1), line([(1000, 0), (1050, 0)], 1, 1), line([(x, 0) for x in range(1050, 2001, 100)], 1)], pit, des)
    check(f'deck does not dip into the river (>= {10 + H[1]["h"] - 0.1:.1f} m)', float(zs[1].min()) > 10 + H[1]['h'] - 0.1, f'deck {zs[1].min():.2f}..{zs[1].max():.2f} m')
    print('5. joining: highway split at a junction node + side road, no wiggle')
    A = line([(x, 0) for x in range(0, 1001, 100)], 0); B = line([(x, 0) for x in range(1000, 2001, 100)], 0); S = line([(1000, 0), (1000, 500)], 3)
    zs = solve([A, B, S], lambda x, z: 10 + 3 * np.sin(np.asarray(x, float) / 400.0), des)
    zz = np.concatenate([zs[0][:-1], zs[1]]); gg = np.abs(np.diff(zz) / 100).max()
    check('highway continuous through the junction (grade <= 3 %)', gg <= H[0]['grade'] + 1e-6, f'max {gg * 100:.2f} %')
    check('side road joins the highway', abs(zat(S, zs[2], 1000, 0) - zat(A, zs[0], 1000, 0)) < 0.05)
    if data_dir:
        import shutil
        print('6. real data: Shimabari (flat delta) and Chattogram hills')
        tmp = os.path.join(data_dir, 'roads', '_tmp_prof'); idx = json.load(open(os.path.join(data_dir, 'roads', 'index.json')))
        for name, tiles in (('Shimabari', ['-1_-39', '-1_-38', '0_-39', '0_-38']), ('Chattogram hills', ['45_10', '46_10', '46_9', '46_11'])):
            if not all(t in idx['tiles'] for t in tiles): print('  skip', name, '(road tiles missing)'); continue
            lines, owner, zs, st, dem, design = run(data_dir, tiles, 1, tmp, None)
            r = report(lines, zs, st, dem, design); print(json.dumps(r))
            med = [r[D['name']]['median_above_ground_m'] for D in design['classes'] if D['name'] in r]
            check(f'{name}: crown above ground steps down with class', all(med[i] >= med[i + 1] - 0.05 for i in range(len(med) - 1)), str(med))
            check(f'{name}: all z finite', all(np.isfinite(z).all() for z in zs))
            gm = 0.0
            for ch in st['chain_objs']:
                if ch.cls == 0 and len(ch.s) > 2:
                    gr = np.abs(np.diff(ch.z) / np.diff(ch.s)); mask = np.ones(len(gr), bool)
                    for end, Lr, Zn in ch.ramps:
                        mask &= ~((ch.s[:-1] < Lr + 1) if end == 0 else (ch.s[1:] > ch.s[-1] - Lr - 1))
                    if mask.any(): gm = max(gm, float(gr[mask].max()))
            check(f'{name}: highway grade <= 3 % outside ramps', gm <= H[0]['grade'] + 1e-4, f'max {gm * 100:.2f} %')
            mc = max(v['max_cut_m'] for v in r.values())
            check(f'{name}: deepest cut <= 8 m', mc <= 8.0, f'{mc:.2f} m')
            gap = 0.0                                              # junction continuity: lower road end vs the road it joins
            for ch in st['chain_objs']:
                for end, Lr, Zn in ch.ramps: gap = max(gap, abs((ch.z[0] if end == 0 else ch.z[-1]) - Zn))
            check(f'{name}: every junction end sits on the crown it joins (<= 1 cm)', gap <= 0.01, f'{gap * 100:.2f} cm, {st["anchors"]} junction ends')
            if name == 'Shimabari':                                # written file decodes back to the same heights (0.1 m)
                t = tiles[0]; d = json.load(open(os.path.join(tmp, f'z_{t}.json'))); bad = 0; n = 0
                for (tt, k), z in zip(owner, zs):
                    if tt != t: continue
                    q = np.cumsum(d['z'][k]) / 10.0; n += 1
                    if np.abs(q - z).max() > 0.051: bad += 1
                check('written z_<tile>.json decodes back (0.1 m)', n > 0 and bad == 0, f'{n} lines, {bad} bad')
        shutil.rmtree(tmp, ignore_errors=True)
    print(f'\n{ok[0]} OK, {ok[1]} FAIL'); return ok[1] == 0

if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] not in ('run', 'selftest'): print(__doc__); sys.exit(1)
    if a[0] == 'selftest': sys.exit(0 if selftest(a[1] if len(a) > 1 else None) else 1)
    def opt(n, d=None): return a[a.index(n) + 1] if n in a else d
    data = a[1]; tiles = opt('--tiles', '').split(',') if opt('--tiles') else []
    lines, owner, zs, st, dem, design = run(data, tiles, int(opt('--margin', 1)), opt('--out'), opt('--design'))
    print(json.dumps(report(lines, zs, st, dem, design), indent=1))
