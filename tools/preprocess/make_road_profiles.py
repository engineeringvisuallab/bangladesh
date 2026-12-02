#!/usr/bin/env python3
"""
RD-1 / RD-2  ROAD PROFILE SOLVER (whole country, offline).  Rules: docs/ROAD_RIVER_LOGIC_BN.md sections 1-2 and the RD-2 update, table: game/public/data/road_design.json
RD-2: THREE HEIGHT ZONES, the same for every road in the country (Shimabari is not special): CITY (roads almost at ground level), OPEN LAND outside the city
(class table: highway 3-10 m ... village 0.5-2 m), HILL (the road follows the hill: small height, short smoothing window, steeper grade limit, cut + fill).
The zones blend smoothly (weights 0..1 per point). City weight: roads/city_zone.png (tools/preprocess/make_road_zones.py), hill weight: bd_b.png (hill height above the valley floor).

For every road centre line the tool computes the CROWN HEIGHT z (metres above sea level, same datum as the DEM / game ground) at every vertex:
  1. ground g(s) from the DEM every `step` m (bridge pieces: ground is interpolated between the two ends, the road does not dip into the river)
  2. smooth: moving average, window by class (a highway ignores small bumps, a village road follows more)
  3. crown z0 = smooth ground + height: open land = class height (typical: highway 4.5 m (range 3-10) > regional 3.2 > upazila 2.0 > village 1.0 (0.5-2) > kacha 0.6 > footpath 0.3; low wet land -> higher),
     city = zones.city.h (0.15-0.4 m), hill = zones.hill.h (0.2-0.8 m); windows and grade limits change with the zone too
  4. grade limit (forward + backward passes): |dz/ds| <= class grade (hill zone: zones.hill.grade; the road is partly cut, partly filled)
  5. junctions, STEP BY STEP: classes are solved from the highest to the lowest. A lower road that ends on a higher (or longer same-class) road climbs
     to the crown of THAT road (not of the highway) and comes back to its own level over a ramp L = |dz| / rampGrade.
Pieces of one road that the OSM tiles cut at a node / tile edge are first joined into chains (same class, straight through) so smoothing is continuous.

  python3 tools/preprocess/make_road_profiles.py run <data dir> --tiles -1_-39,-1_-38 [--margin 1] [--out <dir>] [--design <json>]
  python3 tools/preprocess/make_road_profiles.py selftest [<data dir>]
  python3 tools/preprocess/make_road_profiles.py all <data dir> [--block 4] [--force]      WHOLE COUNTRY, resumable (see RUN_ALL_ROAD_PROFILES.bat)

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

# ----------------------------------------------------------------------------------------------------------- zones (city / hill weights)
def smoothstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / max(b - a, 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)

class ConstZones:
    """Constant zone weights (tests, or no zone data): city / hill = 0 or 1 everywhere."""
    def __init__(self, city=0.0, hill=0.0): self.c = city; self.h = hill
    def city(self, x, z): return np.full(np.shape(x), float(self.c))
    def hill(self, x, z): return np.full(np.shape(x), float(self.h))

class FuncZones:
    """Zone weights from functions of (x, z) (tests)."""
    def __init__(self, city=None, hill=None): self.cf = city; self.hf = hill
    def city(self, x, z): return np.asarray(self.cf(x, z), float) if self.cf else np.zeros(np.shape(x))
    def hill(self, x, z): return np.asarray(self.hf(x, z), float) if self.hf else np.zeros(np.shape(x))

class Zones:
    """City weight = roads/city_zone.png (500 m cells); hill weight = smoothstep of bd_b.png R (hill height above the valley floor, 250 m cells, 5 m steps)."""
    def __init__(self, data_dir, design):
        from PIL import Image
        from scipy.ndimage import gaussian_filter
        meta = json.load(open(os.path.join(data_dir, 'bd_meta.json'))); self.x0 = meta['x0']; self.z0 = meta['z0']
        zp = os.path.join(data_dir, 'roads', 'city_zone.png')
        if os.path.exists(zp):
            self.cityR = np.array(Image.open(zp), np.float32) / 255.0; self.cityCell = 500.0
        else:
            print('WARNING: roads/city_zone.png missing (run make_road_zones.py): no city zone'); self.cityR = None; self.cityCell = 500.0
        b = np.array(Image.open(os.path.join(data_dir, 'bd_b.png')))[:, :, 0].astype(np.float32) * meta['hillStepM']
        self.hillR = gaussian_filter(b, 1.0); self.hillCell = float(meta['cell'])
        z = design['zones']['hill']; self.hFrom = float(z['from']); self.hFull = float(z['full'])
    def _bil(self, R, cell, x, z):
        from scipy.ndimage import map_coordinates
        u = (np.asarray(x, float) - self.x0) / cell - 0.5; v = (np.asarray(z, float) - self.z0) / cell - 0.5
        return map_coordinates(R, [np.ravel(v), np.ravel(u)], order=1, mode='nearest').reshape(np.shape(x))
    def city(self, x, z):
        return np.zeros(np.shape(x)) if self.cityR is None else self._bil(self.cityR, self.cityCell, x, z)
    def hill(self, x, z):
        return smoothstep(self.hFrom, self.hFull, self._bil(self.hillR, self.hillCell, x, z))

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
    """OPEN-LAND crown above the smoothed ground for class `c` at ground level gs (m above sea): the typical height, low wet land (tidal land, haor, chor) -> higher (towards hMax).
    City and hill heights are blended in by solve() (zones.city.h / zones.hill.h)."""
    low = np.clip((rule['lowM'] - gs) / max(rule['lowM'], 1e-6), 0.0, 1.0)
    return np.clip(c['h'] + (c['hMax'] - c['h']) * low, c['hMin'], c['hMax'])

def limit_grade(z, ds, grade, passes=2):
    """Forward + backward grade limit; `grade` = one number or one value per vertex (the limit of a segment = mean of its two ends)."""
    z = z.copy(); g = np.broadcast_to(np.asarray(grade, float), z.shape)
    gseg = 0.5 * (g[:-1] + g[1:])
    for _ in range(passes):
        for i in range(1, len(z)):
            m = gseg[i - 1] * ds[i - 1]; z[i] = min(max(z[i], z[i - 1] - m), z[i - 1] + m)
        for i in range(len(z) - 2, -1, -1):
            m = gseg[i] * ds[i]; z[i] = min(max(z[i], z[i + 1] - m), z[i + 1] + m)
    return z

# ----------------------------------------------------------------------------------------------------------- solver
class Chain:
    pass

def solve(lines, ground, design, stats=None, zones=None):
    """lines: [{'xy': Nx2 game metres, 'cls': 0..5, 'b': bridge flag}], ground(x, z) -> m.  Returns z per line (array per vertex, metres)."""
    D = design['classes']; step = float(design['step']); ramp_g = float(design['rampGrade']); snap = float(design['snapM'])
    zones = zones or ConstZones(); ZC = design['zones']['city']; ZH = design['zones']['hill']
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
        wc = np.clip(np.asarray(zones.city(ch.px, ch.pz), float), 0.0, 1.0); wh = np.clip(np.asarray(zones.hill(ch.px, ch.pz), float), 0.0, 1.0)
        ch.wc, ch.wh = wc, wh
        def smooth(win): return moving_mean(gm, max(1, int(round(win / 2.0 / step))))
        gs_open = smooth(c['window'])
        gs_hill = smooth(c['window'] * ZH['windowMul']) if wh.max() > 0 else gs_open
        gs_city = smooth(c['window'] * ZC['windowMul']) if wc.max() > 0 else gs_open
        gs = (1 - wc) * ((1 - wh) * gs_open + wh * gs_hill) + wc * gs_city
        ds = np.diff(ch.s) if len(ch.s) > 1 else np.array([1.0])
        h_open = crown_height(c, gs, design['terrainRule'])
        h = (1 - wc) * ((1 - wh) * h_open + wh * ZH['h'][ch.cls]) + wc * ZC['h'][ch.cls]
        grade = (1 - wh) * c['grade'] + wh * max(c['grade'], ZH['grade'][ch.cls])         # hill roads may be steeper (they follow the hill)
        zc = gs + h
        ch.z0 = limit_grade(zc, ds, grade) if len(ch.s) > 1 else zc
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

def run(data_dir, tiles, margin, out_dir, design_path, shared=None):
    """`shared` = (design, dem, zones) loaded once by the caller (run_all), otherwise loaded here."""
    design, dem, zones = shared if shared else (None, None, None)
    design = design or load_design(design_path); dem = dem or Dem(data_dir); rd = os.path.join(data_dir, 'roads'); zones = zones or Zones(data_dir, design)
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
    st = {}; zs = solve(lines, lambda x, z: dem.height(x, z), design, st, zones)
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
    return lines, owner, zs, st, dem, design, zones

def run_all(data_dir, block, design_path, force=False):
    """WHOLE COUNTRY: all road tiles in square blocks of `block` x `block` tiles (+ 1 tile margin each side), resumable (tiles that already have z_<tile>.json are skipped unless force)."""
    import time
    design = load_design(design_path); dem = Dem(data_dir); zones = Zones(data_dir, design); rd = os.path.join(data_dir, 'roads')
    idx = json.load(open(os.path.join(rd, 'index.json'))); tiles = sorted(idx['tiles'], key=lambda t: tuple(map(int, t.split('_'))))
    pd = os.path.join(rd, 'prof'); os.makedirs(pd, exist_ok=True)
    blocks = {}
    for t in tiles:
        ix, iz = map(int, t.split('_')); blocks.setdefault((ix // block, iz // block), []).append(t)
    keys = sorted(blocks); t0 = time.time(); done = 0
    for n, bk in enumerate(keys):
        want = [t for t in blocks[bk] if force or not os.path.exists(os.path.join(pd, f'z_{t}.json'))]
        if not want: continue
        run(data_dir, want, 1, None, design_path, (design, dem, zones)); done += len(want)
        print(f'block {n + 1}/{len(keys)}  tiles done {done}  elapsed {time.time() - t0:.0f} s', flush=True)
    print(f'ALL DONE: {done} tiles, {time.time() - t0:.0f} s')

def report(lines, zs, st, dem, design, zones=None):
    """Crown above the DEM ground (m) per class and per zone (city = city weight > 0.8, hill = hill weight > 0.8 outside the city, open = both < 0.05)."""
    D = design['classes']; res = {}
    zones = zones or ConstZones()
    def stats(a):
        return {'points': int(len(a)), 'median_above_ground_m': round(float(np.median(a)), 2), 'p10': round(float(np.percentile(a, 10)), 2), 'p90': round(float(np.percentile(a, 90)), 2),
                'cut_gt_0.5m_pct': round(float((a < -0.5).mean() * 100), 1), 'cut_gt_8m_pct': round(float((a < -8.0).mean() * 100), 2), 'max_cut_m': round(float(-a.min()), 2) if a.min() < 0 else 0.0}
    for c in range(len(D)):
        acc = {'all': [], 'city': [], 'hill': [], 'open': []}
        for L, z in zip(lines, zs):
            if L['cls'] != c or L['b']: continue
            x, y = L['xy'][:, 0], L['xy'][:, 1]; a = z - dem.height(x, y)
            wc = zones.city(x, y); wh = zones.hill(x, y)
            acc['all'].append(a); acc['city'].append(a[wc > 0.8]); acc['hill'].append(a[(wh > 0.8) & (wc < 0.2)]); acc['open'].append(a[(wc < 0.05) & (wh < 0.05)])
        r = {}
        for k, v in acc.items():
            v = np.concatenate(v) if v else np.zeros(0)
            if len(v) >= 20: r[k] = stats(v)
        if r: res[D[c]['name']] = r
    return res

# ----------------------------------------------------------------------------------------------------------- selftest
def selftest(data_dir=None):
    des = load_design(); ok = [0, 0]
    def check(name, cond, info=''):
        ok[0 if cond else 1] += 1; print(('  OK   ' if cond else '  FAIL ') + name + (('  ' + info) if info else ''))
    def line(pts, cls, b=0): return {'xy': np.array(pts, float), 'cls': cls, 'b': b}
    def zat(L, z, x, zz):
        d = np.hypot(L['xy'][:, 0] - x, L['xy'][:, 1] - zz); return float(z[int(np.argmin(d))])
    H = des['classes']; ZC = des['zones']['city']; ZH = des['zones']['hill']
    flat = lambda g: (lambda x, z: np.full(np.shape(x), g))
    print('1. open flat ground 10 m: highway + regional T + village T on the regional')
    hwy = line([(x, 0) for x in range(-2000, 2001, 100)], 0); reg = line([(0, zz) for zz in range(0, 1501, 10)], 1); vil = line([(xx, 1000) for xx in range(0, 1001, 10)], 3)
    zs = solve([hwy, reg, vil], flat(10.0), des)
    zh_, zr_, zv_ = 10 + H[0]['h'], 10 + H[1]['h'], 10 + H[3]['h']
    check(f'highway crown {zh_:.2f}', abs(zs[0].mean() - zh_) < 1e-6)
    check('regional meets highway', abs(zat(reg, zs[1], 0, 0) - zh_) < 0.05)
    check(f'village meets regional ({zr_:.2f}, not the highway)', abs(zat(vil, zs[2], 0, 1000) - zr_) < 0.05)
    check('order highway > regional > village', zs[0].mean() > zs[1][-1] > zs[2][-1])
    print('1b. three zones: tidal land, ordinary land, city, hill')
    for cls_, nm in ((0, 'highway'), (1, 'regional'), (3, 'village')):
        c_ = H[cls_]; out = []
        for g_, zn in ((1.0, ConstZones()), (10.0, ConstZones()), (10.0, ConstZones(city=1)), (10.0, ConstZones(hill=1))):
            zz = solve([line([(x, 0) for x in range(0, 2001, 100)], cls_)], flat(g_), des, None, zn)[0]; out.append(float(zz.mean()) - g_)
        check(f'{nm}: tidal {out[0]:.2f} > ordinary {out[1]:.2f}, inside {c_["hMin"]}..{c_["hMax"]}', out[0] > out[1] and out[0] <= c_['hMax'] + 1e-9 and abs(out[1] - c_['h']) < 1e-6)
        check(f'{nm}: CITY {out[2]:.2f} = {ZC["h"][cls_]}', abs(out[2] - ZC['h'][cls_]) < 1e-6 and out[2] < out[1])
        check(f'{nm}: HILL {out[3]:.2f} = {ZH["h"][cls_]}', abs(out[3] - ZH['h'][cls_]) < 1e-6 and out[3] < out[1])
    print('1c. blend city 0 -> 1 over 3 km: smooth')
    ramp = FuncZones(city=lambda x, z: np.clip(np.asarray(x, float) / 3000.0, 0, 1))
    zb = solve([line([(x, 0) for x in range(0, 3501, 50)], 0)], flat(10.0), des, None, ramp)[0]
    check('open end = class height, city end = city height', abs(zb[0] - 10 - H[0]['h']) < 0.01 and abs(zb[-1] - 10 - ZC['h'][0]) < 0.01, f'{zb[0] - 10:.2f} -> {zb[-1] - 10:.2f}')
    check('smooth, monotone', np.abs(np.diff(zb) / 50).max() <= H[0]['grade'] + 1e-6 and (np.diff(zb) <= 1e-9).all())
    print('2. grade limits (ground rises 5 %)')
    hl = line([(x, 0) for x in range(0, 3001, 50)], 0); g5 = lambda x, z: 10 + 0.05 * np.asarray(x, float)
    zo = solve([hl], g5, des)[0]; check('open highway grade <= 3 %', np.abs(np.diff(zo) / 50).max() <= H[0]['grade'] + 1e-6)
    zhh = solve([hl], g5, des, None, ConstZones(hill=1))[0]; check('hill highway follows the slope', np.abs(np.diff(zhh) / 50).max() <= ZH['grade'][0] + 1e-6 and zhh[-1] - zhh[0] > 140)
    print('3. bridge over an 8 m pit')
    pit = lambda x, z: 10.0 - 8.0 * ((np.asarray(x, float) > 1000) & (np.asarray(x, float) < 1050))
    zs = solve([line([(x, 0) for x in range(0, 1001, 100)], 1), line([(1000, 0), (1050, 0)], 1, 1), line([(x, 0) for x in range(1050, 2001, 100)], 1)], pit, des)
    check('deck does not dip into the river', float(zs[1].min()) > 10 + H[1]['h'] - 0.1)
    if data_dir:
        import shutil
        print('4. real data')
        tmp = os.path.join(data_dir, 'roads', '_tmp_prof'); idx = json.load(open(os.path.join(data_dir, 'roads', 'index.json')))
        for name, tiles, want in (('Open land (Shimabari area)', ['-1_-39', '-1_-38', '0_-39', '0_-38'], 'open'), ('Dhaka city', ['18_-20', '17_-20', '18_-21', '17_-21'], 'city'),
                                  ('Bandarban hills', ['54_14', '54_13', '53_14', '53_13'], 'hill')):
            if not all(t in idx['tiles'] for t in tiles): print('  skip', name); continue
            lines, owner, zs, st, dem, design, zones = run(data_dir, tiles, 1, tmp, None)
            r = report(lines, zs, st, dem, design, zones); print(json.dumps({k: {z: v[z]['median_above_ground_m'] for z in v} for k, v in r.items()}))
            check(f'{name}: all z finite', all(np.isfinite(z).all() for z in zs))
            if want == 'city': check('city highway median <= 0.8 m', r['highway']['city']['median_above_ground_m'] <= 0.8)
            if want == 'open': check('open highway 3-10 m', 3.0 <= r['highway']['open']['median_above_ground_m'] <= 10.0)
            if want == 'hill': check('hill highway follows the hill (|median| <= 3 m)', abs(r['highway']['hill']['median_above_ground_m']) <= 3.0)
            n8 = sum(v['all']['cut_gt_8m_pct'] * v['all']['points'] for v in r.values()) / sum(v['all']['points'] for v in r.values())
            check(f'{name}: cuts deeper than 8 m are rare (<= 1 %)', n8 <= 1.0, f'{n8:.2f} %')
            gap = 0.0
            for ch in st['chain_objs']:
                for end, Lr, Zn in ch.ramps: gap = max(gap, abs((ch.z[0] if end == 0 else ch.z[-1]) - Zn))
            check(f'{name}: junction ends sit on the crown they join (<= 1 cm)', gap <= 0.01, f'{gap * 100:.2f} cm')
        shutil.rmtree(tmp, ignore_errors=True)
    print(f'\n{ok[0]} OK, {ok[1]} FAIL'); return ok[1] == 0

if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] not in ('run', 'selftest', 'all'): print(__doc__); sys.exit(1)
    if a[0] == 'all':
        run_all(a[1], int(a[a.index('--block') + 1]) if '--block' in a else 4, a[a.index('--design') + 1] if '--design' in a else None, '--force' in a); sys.exit(0)
    if a[0] == 'selftest': sys.exit(0 if selftest(a[1] if len(a) > 1 else None) else 1)
    def opt(n, d=None): return a[a.index(n) + 1] if n in a else d
    data = a[1]; tiles = opt('--tiles', '').split(',') if opt('--tiles') else []
    lines, owner, zs, st, dem, design, zones = run(data, tiles, int(opt('--margin', 1)), opt('--out'), opt('--design'))
    print(json.dumps(report(lines, zs, st, dem, design, zones), indent=1))
