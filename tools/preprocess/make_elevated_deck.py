#!/usr/bin/env python3
"""
RC-3b  ELEVATED DECK DESIGN (offline).  Input: roads/elevated.json (RC-3a list) + road tiles + DEM.  Table: game/public/data/elevated_design.json (ESTIMATES, e:1).
For every elevated structure of the wanted type the tool
  1. joins the OSM pieces into CARRIAGEWAY CHAINS (straight through at junctions; a slip road that merges is not joined),
  2. keeps the long chains (>= minChain m); short ones are slip roads / ramps and wait for step 3,
  3. resamples a chain every `step` m (8 m = Config.roadLines.surface.bridge.piece), reads the natural ground from the DEM (same decoder as the game),
  4. DECK PROFILE: smoothed ground (+- smoothHalfM) + deck height, never closer than `clear` m above the highest ground in a +-(curveHalfM + 32 m) window,
     two end ramps at grade `ramp` (1:25) that start at the crown of the ground road the chain meets (profile tile), a vertical curve (moving mean +- curveHalfM) on top,
  5. PIERS in the MEDIAN: where the other carriageway runs pairMinM..pairMaxM m away the pier stands in the middle with a long crosshead under both decks, else on the centre line.
6. RAMPS (step 3): a short chain (< minChain) with one end within `rampJoinM` of a main deck that is really up in the air (>= `rampMinUp` m over the ground) is a RAMP: the chain is cut where it is `hwMain + hwRamp - noseOverlapM` m from the main deck centre (so the two decks do not overlap),
   starts at the main deck height there and comes down at `ramp` (1:25) to the crown of the ground road at its other end (flat on the ground after that). Other short chains stay ground roads.
   `fixprof` repairs profile dips (a road crown far under a flat DEM ground) in the road profile tiles; `check` re-reads the baked file and checks it without the game.
Output: roads/elevated_deck.json (+ elevated_deck_report.md).  Decks are cut into pieces by the game; piers need no ground height (the game reads the terrain).
  python3 tools/preprocess/make_elevated_deck.py run <data dir> [--type 0 | 0,1 (step 5: expressways + flyovers in one file)] [--name 'Dhaka Elevated Expressway'] [--design <json>]
  python3 tools/preprocess/make_elevated_deck.py fixprof <data dir> [--type 0] [--name '<naam>'] [--dry]   (repair profile dips, run BEFORE run)
  python3 tools/preprocess/make_elevated_deck.py check <data dir>
  python3 tools/preprocess/make_elevated_deck.py selftest
"""
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from make_road_profiles import Dem, moving_mean  # same DEM decoder as the game

DESIGN = os.path.join(HERE, '..', '..', 'game', 'public', 'data', 'elevated_design.json')

def rolling_max(a, half):
    n = len(a); out = np.empty(n)
    for i in range(n): out[i] = a[max(0, i - half):min(n, i + half + 1)].max()
    return out

# ------------------------------------------------------------------------------------------------ chains
def join_chains(pieces, turn_deg=35.0):
    """pieces: list of {xy: (n,2), tag}. Returns chains: list of list of (piece, reversed). Straight through, same-tag preferred."""
    key = lambda p: (int(round(p[0])), int(round(p[1])))
    occ = {}
    for i, q in enumerate(pieces):
        occ.setdefault(key(q['xy'][0]), []).append((i, 0)); occ.setdefault(key(q['xy'][-1]), []).append((i, 1))
    def vec(i, e):   # direction pointing AWAY from the node into the piece
        xy = pieces[i]['xy']; return (xy[1] - xy[0]) if e == 0 else (xy[-2] - xy[-1])
    cand = []
    for ends in occ.values():
        for a in range(len(ends)):
            for b in range(a + 1, len(ends)):
                (i, ei), (j, ej) = ends[a], ends[b]
                if i == j: continue
                va, vb = vec(i, ei), vec(j, ej)
                c = float(np.dot(va, vb) / (np.linalg.norm(va) * np.linalg.norm(vb) + 1e-9))
                turn = math.degrees(math.acos(max(-1.0, min(1.0, -c))))
                if turn > turn_deg: continue
                cand.append((turn + (40 if pieces[i]['tag'] != pieces[j]['tag'] else 0), (i, ei), (j, ej)))
    cand.sort(key=lambda t: t[0]); link = {}
    for _, a, b in cand:
        if a in link or b in link: continue
        link[a] = b; link[b] = a
    seen = set(); chains = []
    for s in range(len(pieces)):
        if s in seen: continue
        cur = (s, 0)   # walk back to a chain start
        guard = 0
        while (cur in link) and guard < len(pieces):
            nb = link[cur]
            if nb[0] == s: break
            cur = (nb[0], 1 - nb[1]); guard += 1
        seq = []; c = cur   # c = (piece, end where we enter): entering at end 0 = forward
        while c[0] not in seen:
            seen.add(c[0]); seq.append((c[0], c[1] == 1))
            nb = link.get((c[0], 1 - c[1]))
            if nb is None: break
            c = (nb[0], nb[1])
        chains.append(seq)
    return chains

def chain_xy(pieces, seq):
    out = []
    for i, rev in seq:
        xy = pieces[i]['xy'][::-1] if rev else pieces[i]['xy']
        out.extend(xy.tolist() if not out else xy[1:].tolist())
    return np.array(out, float)

def resample(xy, step):
    d = np.hypot(*np.diff(xy, axis=0).T); s = np.concatenate([[0], np.cumsum(d)]); L = s[-1]
    n = max(2, int(math.ceil(L / step)) + 1); t = np.linspace(0, L, n)
    return np.stack([np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1])], 1), t, L

# ------------------------------------------------------------------------------------------------ profile
def deck_profile(g, step, dz, y0, y1):
    """g = natural ground per sample; returns deck top height per sample."""
    n = len(g); s = np.arange(n) * step; L = s[-1]
    half = max(1, int(dz['smoothHalfM'] / step)); ref = moving_mean(g, half)
    cur = max(1, int(dz['curveHalfM'] / step))
    target = np.maximum(ref + dz['deck'], rolling_max(g, cur + 4) + dz['clear'] + dz['thick'])   # floor plateau is wider than the vertical curve window, so the curve cannot sink below it
    y = np.minimum(target, np.minimum(y0 + dz['ramp'] * s, y1 + dz['ramp'] * (L - s)))
    y = moving_mean(y, cur)
    y[0] = y0; y[-1] = y1
    for _ in range(3):   # the curve may not make the end ramps steeper than the design grade
        y = np.minimum(y, np.minimum(y0 + dz['ramp'] * s, y1 + dz['ramp'] * (L - s))); y[0] = y0; y[-1] = y1
    return y


def ramp_profile(g, step, dz, y0, y1, ds=None):
    """RAMP: starts at y0 (main deck height at the nose), goes down at the design grade to the ground road, flat on the ground, ends at y1 (crown of the ground road).
    Returns (y, ok): ok = False when the chain is too short to come down at the design grade (then a straight line is used and the caller reports a warning)."""
    n = len(g); dd = np.full(n - 1, float(step)) if ds is None else np.asarray(ds, float); s = np.concatenate([[0.0], np.cumsum(dd)]); L = s[-1]; cur = max(1, int(dz['curveHalfM'] / step)); gd = dz['ramp'] * 0.985   # a little under the limit (baked heights are rounded to 1 cm); ds = real distance between the samples (a bend makes it shorter than `step`)
    w = np.clip((L - s) / 40.0, 0.0, 1.0)                                            # last 40 m: blend to the ground road crown
    floor = moving_mean(g, max(1, int(40 / step))) + 0.4
    floor = floor * w + y1 * (1 - w)
    reach = (y0 - y1) / max(L, 1e-6) <= gd
    y = np.maximum(y0 - gd * s, floor) if reach else y0 + (y1 - y0) * s / max(L, 1e-6)
    y[0] = y0; y[-1] = y1; y = moving_mean(y, cur); y[0] = y0; y[-1] = y1
    for _ in range(4):                                                               # grade clamp (forward + backward), ends fixed
        for i in range(1, n): y[i] = min(max(y[i], y[i - 1] - gd * dd[i - 1]), y[i - 1] + gd * dd[i - 1])
        y[-1] = y1
        for i in range(n - 2, -1, -1): y[i] = min(max(y[i], y[i + 1] - gd * dd[i]), y[i + 1] + gd * dd[i])
        y[0] = y0
    return y, reach

def densify(xy, y, d=1.0):
    """Main deck centre line every d m (x, z, y)."""
    dd = np.hypot(*np.diff(xy, axis=0).T); s = np.concatenate([[0], np.cumsum(dd)]); t = np.arange(0, s[-1] + 1e-9, d)
    return np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1]), np.interp(t, s, y)

def crown_fixed(c, x, z, g, flat):
    """Profile crown of a ground road; a crown far under a flat DEM ground (profile dip) is replaced by DEM + 0.4 (report only; `fixprof` repairs the profile tiles)."""
    if c is None: return g + 0.4, 'no profile'
    if flat and c < g - 2.0: return g + 0.4, f'profile crown {c:.1f} m is {g - c:.1f} m under the flat DEM ground'
    if c > g + 10.5: return g + 0.4, f'profile crown {c:.1f} m is {c - g:.1f} m over the DEM ground (design never goes over 10 m)'
    return c, ''

def flat_at(x, z, r=100.0, tol=0.5):
    h = [float(dem.height(x + r * math.cos(a), z + r * math.sin(a))) for a in np.linspace(0, 2 * math.pi, 8, endpoint=False)]
    return max(h) - min(h) < tol

def prof_crown(rd, tile, k, end):
    p = os.path.join(rd, 'prof', f'z_{tile}.json')
    if not os.path.exists(p): return None
    d = json.load(open(p)); z = d['z'][k]; u = d['u']
    return (z[0] if end == 0 else sum(z)) * u

# ------------------------------------------------------------------------------------------------ run
def run(data, typ, design_path=DESIGN, name=None):
    global dem
    D = json.load(open(design_path)); typs = [typ] if isinstance(typ, int) else list(typ); DZ = {}
    for t_ in typs:   # RC-3b step 5: several types in ONE file (0 expressway + 1 flyover ...); every deck / pier uses the design of its own type
        dz = dict(D['types'][str(t_)]); dz.update({k: D[k] for k in ('step', 'smoothHalfM', 'curveHalfM', 'pairMaxM', 'pairMinM')})
        for k, v in (('rampJoinM', 15.0), ('rampMinUp', 2.5), ('noseOverlapM', 0.5), ('rampMinLen', 40.0)): dz[k] = D.get(k, v)
        for k, v in (('minPair', 1200.0), ('minChainName', {})): dz[k] = D.get(k, v)
        dz['t'] = t_; DZ[t_] = dz
    dz = DZ[typs[0]]
    key_n = lambda s: ' '.join(s.lower().replace('-', ' ').split())   # 'Moghbazar-Mouchak Flyover' = 'Moghbazar Mouchak Flyover' for pairing
    same_n = lambda a, b: key_n(a) == key_n(b) or not a or not b   # step 7: a carriageway without a name pairs with a named one (OSM often names only one side)
    meta = json.load(open(os.path.join(data, 'bd_meta.json'))); river = np.array(Image.open(os.path.join(data, 'bd_a.png')))[:, :, 1] > 127
    def in_river(x, z):
        c = int((x - meta['x0']) / meta['cell']); r = int((z - meta['z0']) / meta['cell']); return bool(river[r, c]) if 0 <= r < river.shape[0] and 0 <= c < river.shape[1] else False
    rd = os.path.join(data, 'roads'); el = json.load(open(os.path.join(rd, 'elevated.json'))); dem = Dem(data)
    step = dz['step']; rep = [f"# RC-3b elevated deck report (types {', '.join(f'{t_} = ' + DZ[t_]['name'] for t_ in typs)}, ESTIMATES e:1)\n"]
    decks = []; used = {}; piers = []; shorts = []; notes = []; allch = []
    for si, S in enumerate(el['s']):
        if S['t'] not in DZ or (name and S['n'] != name): continue
        pieces = []
        for tile, lst in el['tiles'].items():
            ls = [li for li, s in lst if s == si]
            if not ls: continue
            f = json.load(open(os.path.join(rd, f'r_{tile}.json')))
            for li in ls:
                p = np.array(f['lines'][li]['p'], float); xy = np.stack([np.cumsum(p[0::2]), np.cumsum(p[1::2])], 1)
                pieces.append({'tile': tile, 'k': li, 'xy': xy, 'tag': f['lines'][li].get('l', 0)})
        for seq in join_chains(pieces):
            xy = chain_xy(pieces, seq); allch.append((si, S['n'], seq, xy, float(np.hypot(*np.diff(xy, axis=0).T).sum()), pieces))
    # a chain is a MAIN deck when it is long (minChain), or it has a parallel partner of the same name 4..40 m away and is >= minPair, or its name has its own limit (minChainName)
    def has_partner(c):
        pts = resample(c[3], 20.0)[0]; best = 0.0
        for c2 in allch:
            if c2 is c or not same_n(c2[1], c[1]): continue
            d_, _ = cKDTree(resample(c2[3], 5.0)[0]).query(pts); best = max(best, float(((d_ >= 4.0) & (d_ <= 40.0)).mean()))
        return best >= 0.7
    mine = []
    for c in allch:
        si, nm, seq, xy, ln, pieces = c; part = has_partner(c); dz = DZ[el['s'][si]['t']]
        if ln >= dz['minChain'] or (part and ln >= dz['minPair']) or ln >= dz['minChainName'].get(nm, 1e18): mine.append((si, nm, seq, xy, ln, pieces, part))
        else: shorts.append(c)
    # step 6 (viaducts, type 2): a type 2 chain over water (big river mask) is a RIVER BRIDGE: it stays a ground road line and the game's automatic water bridge builds it (RC-3a rule), as before
    wetskip = [c for c in mine if el['s'][c[0]]['t'] == 2 and any(in_river(x_, z_) for x_, z_ in resample(c[3], 20.0)[0])]
    mine = [c for c in mine if not any(c is w_ for w_ in wetskip)]
    # a long 'bridge' on a minor road (tertiary / village / service) is an OSM tag doubt (a 6.9 km village road bridge does not exist): stays a ground road
    MINOR = {'tertiary', 'unclassified', 'residential', 'service', 'road', 'track', 'living_street'}
    doubt = [c for c in mine if el['s'][c[0]]['t'] == 2 and el['s'][c[0]].get('hw') in MINOR and c[4] > D.get('minorMaxM', 1000.0)]
    mine = [c for c in mine if not any(c is w_ for w_ in doubt)]
    for c in doubt: notes.append(f"viaduct {c[1] or '(no name)'} ({el['s'][c[0]].get('hw')}) {c[4]:.0f} m at x {c[3][0][0]:.0f} z {c[3][0][1]:.0f}: a minor road 'bridge' longer than {D.get('minorMaxM', 1000.0):.0f} m = OSM tag doubt, stays a ground road")
    shorts = [c for c in shorts if not (el['s'][c[0]]['t'] == 2 and any(in_river(x_, z_) for x_, z_ in resample(c[3], 20.0)[0]))]
    if wetskip: notes.append(f"{len(wetskip)} type 2 chains ({sum(c[4] for c in wetskip)/1000:.1f} km) cross water: river bridges, left to the automatic water bridge of the game")
    # step 5: long / main structures first (type, then length), so a chain that ends ON an earlier deck in the air (flyover branch / loop) starts at that deck's height (mid-air junction)
    mine.sort(key=lambda c: (el['s'][c[0]]['t'], -c[4]))
    LW = 3.65   # carriageway width: lanes x 3.65 (width database lane width) + shoulder each side
    def setw(d): d['cw'] = d['lanes'] * LW; d['hw'] = d['cw'] / 2 + d['dz']['shoulder']
    floors = {}   # step 5: mine index -> [(sample index, least deck top)]: a deck that CROSSES over another deck (not a same-level junction) is raised so the lower deck has `clear` m under it
    n_notes = len(notes); drop = set()
    for it in range(7):
        decks = []; used = {}; del notes[n_notes:]
        built = []   # (dense xy, dense y, dense ground, deck index) of the decks made so far; a junction = a chain end that lies ON such a deck (within its half width), where it is >= rampMinUp in the air
        def deck_at(pt):
            best = None
            for bx, by, bg, bi in built:
                if abs(bx[0, 0] - pt[0]) > 60000 or abs(bx[0, 1] - pt[1]) > 60000: continue   # far away (decks are < 15 km)
                dd = np.hypot(bx[:, 0] - pt[0], bx[:, 1] - pt[1]); k = int(dd.argmin())
                if dd[k] <= min(dz['rampJoinM'], decks[bi]['hw'] + 0.5) and by[k] - bg[k] >= dz['rampMinUp'] and (best is None or dd[k] < best[0]): best = (float(dd[k]), float(by[k]), bi)
            return best
        for mi, (si, nm, seq, xy, ln, pieces, part) in enumerate(mine):
            dz = DZ[el['s'][si]['t']]
            if mi in drop: continue
            q, t, L = resample(xy, step); g = np.array([float(dem.height(x, z)) for x, z in q])
            f0, fl = seq[0], seq[-1]; a, b = pieces[f0[0]], pieces[fl[0]]
            c0 = prof_crown(rd, a['tile'], a['k'], 1 if f0[1] else 0); c1 = prof_crown(rd, b['tile'], b['k'], 0 if fl[1] else 1)
            j0 = deck_at(q[0]); j1 = deck_at(q[-1]); w0 = w1 = ''
            if j0 is None: c0, w0 = crown_fixed(c0, q[0][0], q[0][1], g[0], flat_at(*q[0]))
            else: c0 = j0[1] - 0.06; notes.append(f"{nm} chain {L/1000:.2f} km start: mid-air junction on {decks[j0[2]]['n']} ({j0[0]:.1f} m away), starts at its height {j0[1]:.2f} m")
            if j1 is None: c1, w1 = crown_fixed(c1, q[-1][0], q[-1][1], g[-1], flat_at(*q[-1]))
            else: c1 = j1[1] - 0.06; notes.append(f"{nm} chain {L/1000:.2f} km end: mid-air junction on {decks[j1[2]]['n']} ({j1[0]:.1f} m away), ends at its height {j1[1]:.2f} m")
            for w, e in ((w0, 'start'), (w1, 'end')):
                if w: notes.append(f"{nm} chain {L/1000:.2f} km {e}: {w}; used DEM + 0.4 m")
            y0 = c0 + 0.06; y1 = c1 + 0.06
            if abs(y1 - y0) > dz['ramp'] * 0.985 * L:   # the two ends are too far apart in height for the design grade (hill road): not a deck, stays a ground road
                notes.append(f"{nm or '(no name)'} chain {L/1000:.2f} km at x {q[0][0]:.0f} z {q[0][1]:.0f}: ends {y0:.1f} / {y1:.1f} m, steeper than 1:{1/dz['ramp']:.0f} end to end (hill road), stays a ground road"); continue
            sp_ = L / max(1, len(q) - 1); y = deck_profile(g, sp_, dz, y0, y1)   # real sample spacing (a short chain has < step m): the grade limit holds on the real distance
            if floors.get(mi):   # raise over a crossing deck: a cone at a little under the design grade around every crossing point
                sP = np.arange(len(q)) * (L / max(1, len(q) - 1)); cone = np.full(len(q), -1e9)
                for k_, req in floors[mi]: cone = np.maximum(cone, req - dz['ramp'] * 0.97 * np.abs(sP - sP[k_]))
                if cone[0] > y0 + 0.05 or cone[-1] > y1 + 0.05: notes.append(f"WARNING {nm} chain {L/1000:.2f} km: too short to climb over the crossing deck at 1:{1/dz['ramp']:.0f}, NOT raised (decks touch there)")
                else: y = np.maximum(y, cone)
            dn_ = densify(q, y, 2.0); built.append((np.stack([dn_[0], dn_[1]], 1), dn_[2], np.array([float(dem.height(x_, z_)) for x_, z_ in zip(dn_[0], dn_[1])]), len(decks)))
            dch = np.maximum(np.hypot(*np.diff(q, axis=0).T), 1e-6); gd_ = dz['ramp'] * 0.985   # (a little under the limit: heights are rounded to 1 cm) on a curve (loop) the chord is shorter than the arc: clamp the grade on the real chord too (ends fixed)
            for _ in range(4):
                for i_ in range(1, len(y)): y[i_] = min(max(y[i_], y[i_ - 1] - gd_ * dch[i_ - 1]), y[i_ - 1] + gd_ * dch[i_ - 1])
                y[-1] = y1
                for i_ in range(len(y) - 2, -1, -1): y[i_] = min(max(y[i_], y[i_ + 1] - gd_ * dch[i_]), y[i_ + 1] + gd_ * dch[i_])
                y[0] = y0
            gr = np.abs(np.diff(y)) / dch
            for dd_, e_ in ((y0 - g[0], 'start'), (y1 - g[-1], 'end')):
                if dd_ < -1.0: notes.append(f"{nm} chain {L/1000:.2f} km {e_}: the ground road crown is {-dd_:.1f} m under the DEM ground (ground road in a cutting; the profile is not changed because the ground is not flat there)")
            for i, rev in seq: used.setdefault(pieces[i]['tile'], set()).add(pieces[i]['k'])
            tags = [pieces[i]['tag'] for i, _ in seq if pieces[i]['tag']] or [2]
            lanes = max(1, int(np.median(tags))) if part else max(tags)   # a line without a partner is one two-way deck: the widest tag
            wet = np.array([in_river(x, z) for x, z in q]); clr = (y - dz['thick'] - g)[wet] if wet.any() else np.array([])
            decks.append({'s': si, 'n': nm, 'xy': q, 'y': y, 'g': g, 'len': L, 'grade': float(gr.max()), 'ramp': False, 'lanes': lanes, 'single': not part,
                          'river': float(wet.mean()), 'clr': float(clr.min()) if len(clr) else None, 'dz': dz})
            setw(decks[-1]); decks[-1]['mi'] = mi; decks[-1]['jn'] = [q[i_] for i_, j_ in ((0, j0), (-1, j1)) if j_ is not None]; decks[-1]['j'] = [int(j0 is not None), int(j1 is not None)]
        # crossings: two main decks whose centre lines cross (angle > ~32 deg) at different heights (|dy| > 1 m, else a same-level junction in the air) closer than clear + slab
        add = 0; crossings = []
        dn2 = []
        for d in decks:
            n_ = len(d['xy']); sP = np.arange(n_) * (d['len'] / max(1, n_ - 1)); t2 = np.arange(0, sP[-1] + 1e-9, 2.0)
            X = np.interp(t2, sP, d['xy'][:, 0]); Z = np.interp(t2, sP, d['xy'][:, 1]); Y = np.interp(t2, sP, d['y'])
            tx_ = np.gradient(X); tz_ = np.gradient(Z); nn = np.hypot(tx_, tz_) + 1e-9
            dn2.append((np.stack([X, Z], 1), Y, np.stack([tx_ / nn, tz_ / nn], 1), np.clip(np.round(t2 / max(1e-6, d['len'] / max(1, n_ - 1))).astype(int), 0, n_ - 1), cKDTree(np.stack([X, Z], 1))))
        for i_ in range(len(decks)):
            for j_ in range(i_ + 1, len(decks)):
                A, B = decks[i_], decks[j_]; pa, ya, ta, ka, _ = dn2[i_]; pb, yb, tb, kb, tb_ = dn2[j_]
                mg_ = A['hw'] + B['hw']
                if pa[:, 0].min() > pb[:, 0].max() + mg_ or pb[:, 0].min() > pa[:, 0].max() + mg_ or pa[:, 1].min() > pb[:, 1].max() + mg_ or pb[:, 1].min() > pa[:, 1].max() + mg_: continue   # bbox apart
                dd, k = tb_.query(pa, distance_upper_bound=A['hw'] + B['hw'])
                m = np.where(np.isfinite(dd))[0]
                if not len(m): continue
                kk_ = k[m]; dy = ya[m] - yb[kk_]; cs = np.abs((ta[m] * tb[kk_]).sum(1))
                jpts = A['jn'] + B['jn']
                for r_ in np.where((cs < 0.85) & (np.abs(dy) > 1.0))[0]:   # |dy| <= 1 m = a same-level junction in the air (OSM lines meet there), left as it is
                    if any(math.hypot(pa[m[r_]][0] - jx, pa[m[r_]][1] - jz) < 80.0 for jx, jz in jpts): continue   # a branch leaving / joining at a mid-air junction is not a crossing
                    first = dy[r_] > 0
                    up, lo, iu, il = (A, B, ka[m[r_]], kb[kk_[r_]]) if first else (B, A, kb[kk_[r_]], ka[m[r_]])
                    def can_climb(dd_, i_, req):   # the cone around the crossing must not lift a fixed end of the deck
                        n_ = len(dd_['xy']); sp = dd_['len'] / max(1, n_ - 1); gd = dd_['dz']['ramp'] * 0.97
                        return req - gd * i_ * sp <= dd_['y'][0] + 0.05 and req - gd * (n_ - 1 - i_) * sp <= dd_['y'][-1] + 0.05
                    need = lo['y'][il] + up['dz']['clear'] + up['dz']['thick'] + 0.1
                    if up['y'][iu] < need - 0.05 and not can_climb(up, iu, need):   # the upper one is too short to climb: the other one goes over it instead
                        need2 = up['y'][iu] + lo['dz']['clear'] + lo['dz']['thick'] + 0.1
                        if can_climb(lo, il, need2): up, lo, iu, il, need = lo, up, il, iu, need2
                    if up['y'][iu] < need - 0.05:
                        floors.setdefault(up['mi'], []).append((int(iu), float(need))); add += 1
                        crossings.append((up['n'], lo['n'], float(up['xy'][iu][0]), float(up['xy'][iu][1]), float(abs(dy[r_])), float(need - lo['y'][il]), up, lo))
        if not add: break
        if it >= 3:   # still crossing after 4 passes (both decks too short to climb, or they keep pushing each other): a viaduct (type 2) piece of the pair is dropped, it stays a ground road under the other deck
            for c in crossings:
                cand = [d_ for d_ in (c[6], c[7]) if d_['dz']['t'] == 2]
                if cand:
                    dd_ = max(cand, key=lambda d_: d_['mi']); drop.add(dd_['mi'])
        allcross = crossings + (allcross if it else [])
    else: notes.append('WARNING crossings still too close after 7 passes (see the check)')
    for mi in sorted(drop): notes.append(f"viaduct chain {mine[mi][1] or '(no name)'} {mine[mi][4]:.0f} m at x {mine[mi][3][0][0]:.0f} z {mine[mi][3][0][1]:.0f}: crosses another deck too close and cannot climb over it, stays a ground road")
    if it: allcross_ = {}
    for c in (allcross if it else []):
        k_ = (c[0], c[1], round(c[2], -2), round(c[3], -2)); allcross_.setdefault(k_, c)
    for c in (allcross_.values() if it else []): notes.append(f"{c[0]} raised over {c[1]} near x {c[2]:.0f} z {c[3]:.0f} (gap was {c[4]:.1f} m, needs {c[5]:.1f} m: clear + slab)")
    # step 7: two carriageways of one road must not overlap: a wider deck whose partner runs closer than the two half widths gets the partner's lane count (OSM lane tags of the whole road on one side)
    for d in decks:
        if d.get('single') or d['ramp']: continue
        for d2 in decks:
            if d2 is d or d2['ramp'] or d2.get('single') or not same_n(d2['n'], d['n']) or d2['lanes'] >= d['lanes']: continue
            dd_ = cKDTree(d2['xy']).query(d['xy'])[0]; near = dd_[dd_ <= 40.0]
            if len(near) > 0.5 * len(dd_) and float(np.median(near)) < d['hw'] + d2['hw'] + 0.5:
                notes.append(f"{d['n'] or '(no name)'} {d['len']/1000:.2f} km: {d['lanes']} lanes would overlap its partner carriageway ({np.median(near):.1f} m apart), now {d2['lanes']} lanes")
                d['lanes'] = d2['lanes']; setw(d)
    # ---- RC-3b step 3: ramps (short chains with one end on an elevated main deck)
    ground_chains = []
    if decks:
        dense = [densify(d['xy'], d['y'], 1.0) for d in decks]
        allp = np.concatenate([np.stack([a_, b_], 1) for a_, b_, _ in dense]); owner = np.concatenate([np.full(len(a_), i) for i, (a_, _, _) in enumerate(dense)]); yy = np.concatenate([c_ for _, _, c_ in dense])
        gp = np.array([float(dem.height(x, z)) for x, z in allp]); tree = cKDTree(allp); mainN = len(decks)
        for si, nm, seq, xy, ln, pcs in shorts:
            dz = DZ[el['s'][si]['t']]; best = None
            for end in (0, 1):
                pt = xy[0] if end == 0 else xy[-1]; dist, k = tree.query(pt)
                if dist <= dz['rampJoinM'] and yy[k] - gp[k] >= dz['rampMinUp'] and (best is None or dist < best[0]): best = (dist, end)
            if best is None: ground_chains.append((nm, round(ln))); continue
            if best[1] == 1: xy = xy[::-1].copy(); seq = [(i, not r) for i, r in reversed(seq)]
            lanes = max(1, int(np.median([pcs[i]['tag'] for i, _ in seq if pcs[i]['tag']] or [1])))
            hwR = lanes * LW / 2 + dz['shoulder']
            dn = resample(xy, 1.0)[0]; dist_, kk = tree.query(dn); thr = np.array([decks[owner[k]]['hw'] for k in kk]) + hwR - dz['noseOverlapM']
            okp = dist_ >= thr; cut = None
            for i in range(len(dn)):
                if okp[i] and okp[i:i + 30].all(): cut = i; break
            if cut is None: notes.append(f"{nm} short chain {ln:.0f} m: never leaves the main deck (lateral gap too small), stays a ground road"); ground_chains.append((nm, round(ln))); continue
            xy2 = dn[cut:]; k0 = kk[cut]; dk = decks[owner[k0]]; y0 = float(yy[k0])
            q, t, L = resample(xy2, step)
            if L < dz['rampMinLen']: notes.append(f"{nm} short chain {ln:.0f} m: only {L:.0f} m left after the nose, stays a ground road"); ground_chains.append((nm, round(ln))); continue
            g = np.array([float(dem.height(x, z)) for x, z in q]); fl = seq[-1]; b = pcs[fl[0]]
            c1 = prof_crown(rd, b['tile'], b['k'], 0 if fl[1] else 1); c1, w1 = crown_fixed(c1, q[-1][0], q[-1][1], g[-1], flat_at(*q[-1]))
            if w1: notes.append(f"{nm} ramp {ln:.0f} m ground end: {w1}; used DEM + 0.4 m")
            y1 = c1 + 0.06; dsr = np.hypot(*np.diff(q, axis=0).T); y, reach = ramp_profile(g, step, dz, y0, y1, dsr); gr = np.abs(np.diff(y)) / dsr
            if not reach:   # step 5: too short to come down. Its other end ON another deck in the air = a CONNECTOR between the two decks (straight grade), else it stays a ground road
                j1 = deck_at(q[-1]); sL = np.concatenate([[0.0], np.cumsum(dsr)])
                if j1 is not None and abs(j1[1] - y0) / max(L, 1e-6) <= dz['ramp'] * 1.02:
                    y = y0 + (j1[1] - y0) * sL / max(L, 1e-6); gr = np.abs(np.diff(y)) / dsr; reach = True
                    notes.append(f"{nm} short chain {ln:.0f} m: connector from {dk['n']} ({y0:.2f} m) to {decks[j1[2]]['n']} ({j1[1]:.2f} m), grade {gr.max()*100:.2f} %")
                else:
                    notes.append(f"{nm} short chain {ln:.0f} m: too short to come down at 1:{1/dz['ramp']:.0f} ({(y0-y1):.1f} m in {L:.0f} m) and its other end is on no deck, stays a ground road"); ground_chains.append((nm, round(ln))); continue
            for i, rv in seq: used.setdefault(pcs[i]['tile'], set()).add(pcs[i]['k'])
            d = {'s': si, 'n': nm + ' (ramp)', 'xy': q, 'y': y, 'g': g, 'len': L, 'grade': float(gr.max()), 'ramp': True, 'lanes': lanes, 'on': owner[k0], 'y0': y0, 'reach': reach, 'nose': float(dist_[cut]), 'cutM': float(cut), 'chain': ln, 'dz': dz}
            setw(d); decks.append(d)
    # piers
    trees = [cKDTree(d['xy']) for d in decks]; placed = []   # placed: (x, z, kind) kind 1 = median pier, 0 = single main deck, 2 = ramp
    for di, d in enumerate(decks):
        dz = d['dz']; pstep = dz['pierStep']
        n = len(d['xy']); every = max(1, int(round(pstep / step)))
        for i in range(every // 2, n - 1, every):
            x, z = d['xy'][i]; yy_ = d['y'][i] - dz['thick']
            if yy_ - d['g'][i] < 1.5: continue    # low ramp on fill: no pier
            tx, tz = d['xy'][i + 1] - d['xy'][i - 1 if i > 0 else i]
            nrm = math.hypot(tx, tz) or 1.0; tx /= nrm; tz /= nrm
            best = None
            if not d['ramp']:
                for dj, d2 in enumerate(decks):
                    if dj == di or d2['ramp'] or not same_n(d2['n'], d['n']): continue
                    dist, j = trees[dj].query([x, z])
                    if dz['pairMinM'] <= dist <= dz['pairMaxM'] and (best is None or dist < best[0]): best = (dist, dj, j)
            kind = 2 if d['ramp'] else 0
            if best is None:
                if any(math.hypot(x - px, z - pz) < pstep * 0.6 for px, pz, m in placed if m == kind): continue
                piers.append([round(x, 2), round(z, 2), round(math.atan2(tx, tz), 4), round(yy_, 2), round(2 * (d['hw'] - 0.2), 2), 0]); placed.append((x, z, kind))
            else:
                dist, dj, j = best; x2, z2 = decks[dj]['xy'][j]; mx, mz = (x + x2) / 2, (z + z2) / 2
                if any(math.hypot(mx - px, mz - pz) < pstep * 0.6 for px, pz, m in placed if m == 1): continue
                ya = min(yy_, decks[dj]['y'][j] - decks[dj]['dz']['thick']); lat = dist + d['hw'] + decks[dj]['hw'] - 0.4
                if ya - float(dem.height(mx, mz)) < 1.5: continue    # low ramp on fill: no pier
                piers.append([round(mx, 2), round(mz, 2), round(math.atan2(tx, tz), 4), round(ya, 2), round(lat, 2), 1]); placed.append((mx, mz, 1))
    # output
    def enc(a, u): q = np.round(np.asarray(a) / u).astype(np.int64); return [int(q[0])] + [int(v) for v in np.diff(q)]
    dz = DZ[typs[0]]
    out = {'v': 1, 'u': 0.01, 'types': [DZ[t_]['name'] for t_ in typs], 'e': 1, 'design': {k: dz[k] for k in ('deck', 'thick', 'ramp', 'clear', 'pierStep', 'shoulder')},
           'designs': {str(t_): {k: DZ[t_][k] for k in ('deck', 'thick', 'ramp', 'clear', 'pierStep', 'shoulder')} for t_ in typs},
           'decks': [{'s': d['s'], 'n': d['n'], 't': d['dz']['t'], 'th': d['dz']['thick'], 'hw': round(d['hw'], 2), 'cw': round(d['cw'], 2), 'div': 0 if d.get('single') else 1, 'r': 1 if d['ramp'] else 0, 'j': d.get('j', [0, 0]),
                      'x': enc(d['xy'][:, 0], 0.01), 'z': enc(d['xy'][:, 1], 0.01), 'y': enc(d['y'], 0.01)} for d in decks],
           'piers': piers, 'lines': {t: sorted(v) for t, v in used.items()}}
    path = os.path.join(rd, 'elevated_deck.json'); json.dump(out, open(path, 'w'), separators=(',', ':'))
    def clr_txt(d): return '' if d['clr'] is None else ', least gap under the deck over the river %.1f m' % d['clr']
    for d in decks:
        if d['ramp']:
            rep.append(f"- {d['n']}: original chain {d['chain']:.0f} m, cut {d['cutM']:.0f} m at the nose (lateral gap there {d['nose']:.1f} m), ramp {d['len']:.0f} m, lanes {d['lanes']}, hw {d['hw']:.2f} m, starts on {decks[d['on']]['n']} at y {d['y0']:.2f} m, ends y {d['y'][-1]:.2f} m (ground {d['g'][-1]:.1f} m), max grade {d['grade']*100:.2f} % (limit {d['dz']['ramp']*100:.1f} %)")
            continue
        rep.append(f"- {d['n']} chain {d['len']/1000:.2f} km, lanes {d['lanes']}, hw {d['hw']:.2f} m, max grade {d['grade']*100:.2f} % (limit {d['dz']['ramp']*100:.1f} %){' WARNING: over the limit, check the chain' if d['grade'] > d['dz']['ramp'] * 1.05 else ''}, deck {d['y'].min():.1f}..{d['y'].max():.1f} m, ground {d['g'].min():.1f}..{d['g'].max():.1f} m, max height over DEM ground {np.max(d['y']-d['g']):.1f} m, river {d['river']*100:.0f} %{clr_txt(d)}{', single two-way line' if d.get('single') else ''}")
    rep.append(f"\npiers {len(piers)} (median {sum(1 for p in piers if p[5])}, single {sum(1 for p in piers if not p[5])})")
    rep.append(f"ramps {sum(1 for d in decks if d['ramp'])} = {sum(d['len'] for d in decks if d['ramp']):.0f} m; short chains left on the ground (no end on an elevated deck): {len(ground_chains)} = {sum(l for _, l in ground_chains)} m")
    for nm, l in ground_chains: rep.append(f"  - ground chain {nm} {l} m")
    for n_ in notes: rep.append(f"- NOTE {n_}")
    open(os.path.join(rd, 'elevated_deck_report.md'), 'w').write('\n'.join(rep) + '\n'); print('\n'.join(rep)); print('size', os.path.getsize(path))

# ------------------------------------------------------------------------------------------------ fixprof
def fixprof(data, name, apply=True, radius=150.0, typ=0):
    """Repairs PROFILE DIPS at the chain ends of the structure `name`. Background: the road profile (RD-1) gives an OSM bridge-flag piece a straight line between its two end crowns, and a ground road that
    meets such an end follows it. At the south end of the Dhaka Elevated Expressway that end crown is 7.6 m on a flat DEM ground of 12.3 m, so the game cut a 4.6 m deep hole.
    A vertex within `radius` m of a chain end whose crown is more than 2 m under a flat DEM ground gets crown = DEM + 0.3 m. Nothing else is touched."""
    global dem
    rd = os.path.join(data, 'roads'); el = json.load(open(os.path.join(rd, 'elevated.json'))); dem = Dem(data)
    ids = [i for i, S in enumerate(el['s']) if S['t'] in ([typ] if isinstance(typ, int) else typ) and (not name or S['n'] == name)]; ends = []
    for si in ids:
        pieces = []
        for tile, lst in el['tiles'].items():
            for li, s_ in lst:
                if s_ != si: continue
                f = json.load(open(os.path.join(rd, f'r_{tile}.json'))); p = np.array(f['lines'][li]['p'], float)
                pieces.append({'tile': tile, 'k': li, 'xy': np.stack([np.cumsum(p[0::2]), np.cumsum(p[1::2])], 1), 'tag': f['lines'][li].get('l', 0)})
        for seq in join_chains(pieces):
            xy = chain_xy(pieces, seq); ends.append(xy[0]); ends.append(xy[-1])
    ends = np.array(ends); et = cKDTree(ends)
    tiles = sorted({t for t, lst in el['tiles'].items() if any(s_ in ids for _, s_ in lst)}); tot = 0; rep = []
    for t in tiles:
        pf = os.path.join(rd, 'prof', f'z_{t}.json'); f = json.load(open(os.path.join(rd, f'r_{t}.json'))); pr = json.load(open(pf)); u = pr['u']; changed = 0
        for k, L in enumerate(f['lines']):
            p = np.array(L['p'], float); xy = np.stack([np.cumsum(p[0::2]), np.cumsum(p[1::2])], 1)
            near = et.query(xy)[0] <= radius
            if not near.any(): continue
            z = np.cumsum(pr['z'][k]) * u; g = np.array([float(dem.height(x, y)) for x, y in xy])
            bad = [i for i in np.where((z < g - 2.0) & near)[0] if flat_at(*xy[i])]
            if not bad: continue
            z2 = z.copy()
            for i in bad: z2[i] = g[i] + 0.3
            q = np.round(z2 / u).astype(np.int64); pr['z'][k] = [int(q[0])] + [int(v) for v in np.diff(q)]
            ds = np.maximum(np.hypot(*np.diff(xy, axis=0).T), 1e-6); gr = np.abs(np.diff(z2)) / ds
            sel = near[:-1] | near[1:]; gmax = gr[sel].max() if sel.any() else 0
            rep.append(f"tile {t} line {k} (c {L.get('c')}, b {L.get('b')}): {len(bad)} vertex fixed, crown {z[bad].min():.1f}..{z[bad].max():.1f} -> DEM + 0.3, steepest grade near the chain end now {gmax*100:.1f} %"); changed += len(bad)
        if changed and apply: json.dump(pr, open(pf, 'w'), separators=(',', ':'))
        tot += changed
    print('\n'.join(rep)); print(f'fixprof: {tot} vertex in {len(tiles)} tiles {"fixed" if apply else "found (not written)"}')

# ------------------------------------------------------------------------------------------------ check
def check(data):
    """Reads the baked roads/elevated_deck.json again and checks it (same rules as scripts/elevated-test.ts, no game needed)."""
    global dem
    rd = os.path.join(data, 'roads'); F = json.load(open(os.path.join(rd, 'elevated_deck.json'))); dem = Dem(data); u = F['u']; Dg = F['design']; fails = []
    ok = lambda c, m: print('OK  ' if c else 'FAIL', m) or (c or fails.append(m))
    dk = []
    for d in F['decks']:
        dk.append({'n': d['n'], 'j': d.get('j', [0, 0]), 'r': d.get('r', 0), 'hw': d['hw'], 'D': F.get('designs', {}).get(str(d.get('t', 0)), Dg), 'x': np.cumsum(d['x']) * u, 'z': np.cumsum(d['z']) * u, 'y': np.cumsum(d['y']) * u})
    main = [d for d in dk if not d['r']]; ramps = [d for d in dk if d['r']]
    dn = [densify(np.stack([d['x'], d['z']], 1), d['y'], 1.0) for d in main]
    allp = np.concatenate([np.stack([a, b], 1) for a, b, _ in dn]); ally = np.concatenate([c for _, _, c in dn]); allo = np.concatenate([np.full(len(a), i) for i, (a, _, _) in enumerate(dn)]); tree = cKDTree(allp)
    for d in dk:
        s = np.hypot(np.diff(d['x']), np.diff(d['z'])); gr = np.abs(np.diff(d['y'])) / s
        ok(gr.max() <= d['D']['ramp'] * 1.02, f"{d['n']}: steepest {gr.max()*100:.2f} % (<= {d['D']['ramp']*100:.0f} %)")
        g0 = float(dem.height(d['x'][0], d['z'][0])); g1 = float(dem.height(d['x'][-1], d['z'][-1]))
        if not d['r']: ok((d['j'][0] or abs(d['y'][0] - g0) < 10.6) and (d['j'][1] or abs(d['y'][-1] - g1) < 10.6), f"{d['n']}: both ends near the ground or on a mid-air junction ({d['y'][0]-g0:.1f} / {d['y'][-1]-g1:.1f} m over DEM, junction {d['j']})")
    for d in ramps:
        dist, k = tree.query([d['x'][0], d['z'][0]]); mh = main[allo[k]]['hw']
        ok(abs(d['y'][0] - ally[k]) < 0.05, f"{d['n']}: no height jump at the junction ({d['y'][0]:.2f} m ramp, {ally[k]:.2f} m main deck, {dist:.1f} m apart)")
        ok(dist >= mh + d['hw'] - 1.0, f"{d['n']}: the two decks do not overlap (centres {dist:.1f} m apart, half widths {mh:.2f} + {d['hw']:.2f})")
        g1 = float(dem.height(d['x'][-1], d['z'][-1])); ok(-0.2 <= d['y'][-1] - g1 <= 10.6, f"{d['n']}: the other end meets the ground road ({d['y'][-1]-g1:.2f} m over DEM)")
        # the ramp never goes under the DEM ground
        gg = np.array([float(dem.height(a, b)) for a, b in zip(d['x'], d['z'])]); ok((d['y'] - gg).min() > -0.3, f"{d['n']}: deck never under the DEM ground (lowest {(d['y']-gg).min():.2f} m)")
    for d in main:
        g0 = float(dem.height(d['x'][0], d['z'][0])); g1 = float(dem.height(d['x'][-1], d['z'][-1]))
        lo_ = min(d['y'][0] - g0, d['y'][-1] - g1)
        if -3.5 < lo_ <= -2.5: print('WARN', f"{d['n']}: a deck end {lo_:.1f} m under the DEM ground = it meets a ground road in a cutting (NOTE in the report), not a profile dip")
        else: ok(lo_ > -2.5, f"{d['n']}: no deck end deep under the DEM ground (> -2.5 m; between -1 and -2.5 m see NOTE in the report) ({d['y'][0]-g0:.1f} / {d['y'][-1]-g1:.1f} m)")
    meta = json.load(open(os.path.join(data, 'bd_meta.json'))); river = np.array(Image.open(os.path.join(data, 'bd_a.png')))[:, :, 1] > 127
    for d in main:   # clear height under the deck over the big river mask (deck top - slab - DEM ground)
        wet = [(d['y'][i] - d['D']['thick'] - float(dem.height(d['x'][i], d['z'][i]))) for i in range(len(d['x']))
               if 0 <= int((d['z'][i] - meta['z0']) / meta['cell']) < river.shape[0] and 0 <= int((d['x'][i] - meta['x0']) / meta['cell']) < river.shape[1] and river[int((d['z'][i] - meta['z0']) / meta['cell']), int((d['x'][i] - meta['x0']) / meta['cell'])]]
        if wet: ok(min(wet) >= d['D']['clear'] - 0.1, f"{d['n']}: least gap under the deck over the river {min(wet):.1f} m (>= {d['D']['clear']} m)")
    names = sorted({d['n'].replace(' (ramp)', '') for d in dk})
    print('structures:', ', '.join(f"{n} ({sum(1 for d in main if d['n'] == n)} main + {sum(1 for d in ramps if d['n'] == n + ' (ramp)')} ramp)" for n in names))
    print('check', 'FAILED %d' % len(fails) if fails else 'ALL OK'); sys.exit(1 if fails else 0)

def selftest():
    dz = {'deck': 9.0, 'thick': 1.6, 'ramp': 0.04, 'clear': 5.5, 'smoothHalfM': 200, 'curveHalfM': 40}
    n = 1001; g = np.full(n, 3.0); y = deck_profile(g, 8.0, dz, 3.4, 3.4); gr = np.abs(np.diff(y)) / 8.0
    ok = lambda c, m: print('OK ' if c else 'FAIL', m) or c
    r = [ok(abs(y[0] - 3.4) < 1e-6 and abs(y[-1] - 3.4) < 1e-6, 'ends at the ground road crown'), ok(gr.max() <= 0.0401, f'grade <= 4 % ({gr.max()*100:.2f})'),
         ok(abs(y[n // 2] - 12.0) < 0.05, f'mid deck = ground + 9 ({y[n//2]:.2f})'), ok(y[n // 2] - 1.6 - 3.0 >= 5.5, 'clearance >= 5.5 m')]
    g2 = np.full(n, 3.0); g2[500] = 8.0; y2 = deck_profile(g2, 8.0, dz, 3.4, 3.4); r.append(ok(y2[500] - 1.6 - 8.0 >= 5.4, 'clearance over a 5 m ground bump'))
    xy = np.array([[0, 0], [100, 0]], float); p = [{'xy': xy, 'tag': 2}, {'xy': np.array([[100, 0], [200, 10]], float), 'tag': 2}, {'xy': np.array([[100, 0], [100, 90]], float), 'tag': 1}]
    ch = join_chains(p); r.append(ok(sorted(len(c) for c in ch) == [1, 2], 'straight-through join, merging slip road kept apart'))
    g3 = np.full(201, 12.3); y3, reach = ramp_profile(g3, 8.0, dz, 21.2, 12.7); gr3 = np.abs(np.diff(y3)) / 8.0
    r += [ok(reach and abs(y3[0] - 21.2) < 1e-6 and abs(y3[-1] - 12.7) < 1e-6, 'ramp: starts at the main deck height, ends at the ground road crown'), ok(gr3.max() <= 0.04, f'ramp: grade <= 4 % ({gr3.max()*100:.2f})'), ok(y3[100] - 12.3 < 1.0, 'ramp: flat on the ground after it came down')]
    y4, reach4 = ramp_profile(np.full(11, 12.3), 8.0, dz, 21.2, 12.7); r.append(ok(not reach4, 'ramp: too short to come down -> warned'))
    print('selftest', sum(r), '/', len(r)); sys.exit(0 if all(r) else 1)

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'selftest': selftest()
    elif len(sys.argv) > 2 and sys.argv[1] == 'fixprof': fixprof(sys.argv[2], sys.argv[sys.argv.index('--name') + 1] if '--name' in sys.argv else '', '--dry' not in sys.argv, typ=[int(v) for v in sys.argv[sys.argv.index('--type') + 1].split(',')] if '--type' in sys.argv else [0])
    elif len(sys.argv) > 2 and sys.argv[1] == 'check': check(sys.argv[2])
    elif len(sys.argv) > 2 and sys.argv[1] == 'run':
        typ = [int(v) for v in sys.argv[sys.argv.index('--type') + 1].split(',')] if '--type' in sys.argv else [0]   # step 5: --type 0,1 = expressways + flyovers in one file
        dp = sys.argv[sys.argv.index('--design') + 1] if '--design' in sys.argv else DESIGN
        nm = sys.argv[sys.argv.index('--name') + 1] if '--name' in sys.argv else 'Dhaka Elevated Expressway'   # step 1 = this one structure; --name '' = every structure of the type
        run(sys.argv[2], typ, dp, nm or None)
    else: print(__doc__)
