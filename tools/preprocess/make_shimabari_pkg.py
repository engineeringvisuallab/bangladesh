#!/usr/bin/env python3
"""
Shimabari UNION PACKAGE builder (Step SH-2b, skeleton).  Format + rules: docs/SHIMABARI_PACKAGE_BN.md

  python3 tools/preprocess/make_shimabari_pkg.py init       # write the manifest + one EMPTY file per union chunk (safe, rerunnable)
  python3 tools/preprocess/make_shimabari_pkg.py validate   # check every chunk file against the schema (same rules as game/src/world/UnionPackage.ts)
  python3 tools/preprocess/make_shimabari_pkg.py selftest   # in-memory round trip, writes nothing

Later steps (SH-3 roads, SH-4 water, SH-5 houses / trees / fields) add a `source_*` function that calls `Package.put(cat, feature)` with GAME METRES
(x east, z south, Khulna origin) and then `Package.write()`. ALL categories are written together, so new data = run the script again.
`init` NEVER deletes data that is already in a chunk file: it reads the existing files first (`Package.read_existing`).
Stdlib only.
"""
import json, os, sys, math

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
DATA = os.path.join(ROOT, 'game', 'public', 'data', 'shimabari')
PKG_DIR = os.path.join(DATA, 'pkg')
CHUNK = 500
VERSION = 1
CATS = ['r', 'w', 'b', 't', 'f']  # roads, water, buildings, trees, fields
MAX_K = {'r': 3, 'w': 2, 'b': 5, 't': 7, 'f': 6}
MIN_POINTS = {'r': 2, 't': 1, 'w': 3, 'b': 3, 'f': 3}  # a water centre line (line = 1) needs 2
COORD_LIMIT = 5000


def chunk_of(x, z):
    return math.floor(x / CHUNK), math.floor(z / CHUNK)


def point_in_ring(x, z, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]; xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            inside = not inside
        j = i
    return inside


def union_chunks():
    """Chunks that touch the union polygon (any 25 m sample inside, or a polygon vertex in the chunk)."""
    ring = json.load(open(os.path.join(DATA, 'sat_lines.json')))['union_polygon'][0]
    idx = json.load(open(os.path.join(DATA, 'sat_index.json')))
    out = []
    for cx, cz, _cov in idx['tiles']:
        ox, oz = cx * CHUNK, cz * CHUNK
        hit = any(ox <= x < ox + CHUNK and oz <= z < oz + CHUNK for x, z in ring)
        if not hit:
            hit = any(point_in_ring(ox + i * 25 + 12.5, oz + j * 25 + 12.5, ring) for i in range(20) for j in range(20))
        if hit:
            out.append((cx, cz))
    return sorted(out)


def validate_chunk(o, cx, cz):
    """Returns an error string, or None when fine. Keep in step with validatePkgChunk() in UnionPackage.ts."""
    if not isinstance(o, dict):
        return 'not an object'
    if o.get('v') != VERSION:
        return 'version %r' % o.get('v')
    if o.get('cx') != cx or o.get('cz') != cz:
        return 'chunk %r,%r in file, expected %d,%d' % (o.get('cx'), o.get('cz'), cx, cz)
    for cat in CATS:
        lst = o.get(cat)
        if lst is None:
            continue
        if not isinstance(lst, list):
            return '%s: not a list' % cat
        for n, f in enumerate(lst):
            tag = '%s[%d]' % (cat, n)
            if not isinstance(f, dict):
                return tag + ': not an object'
            k = f.get('k')
            if not isinstance(k, int) or isinstance(k, bool) or k < 0 or k > MAX_K[cat]:
                return '%s: bad k %r' % (tag, k)
            p = f.get('p')
            if not isinstance(p, list) or len(p) == 0 or len(p) % 2:
                return tag + ': p must be a non-empty list of x, z pairs'
            need = 2 if (cat == 'w' and f.get('line')) else MIN_POINTS[cat]
            if len(p) // 2 < need:
                return '%s: p needs at least %d points' % (tag, need)
            for v in p:
                if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or abs(v) > COORD_LIMIT:
                    return '%s: bad coordinate %r' % (tag, v)
    return None


class Package:
    def __init__(self):
        self.chunks = {}  # (cx, cz) -> {cat: [feature, ...]}

    def ensure(self, cx, cz):
        return self.chunks.setdefault((cx, cz), {})

    def read_existing(self):
        if not os.path.isdir(PKG_DIR):
            return
        for name in os.listdir(PKG_DIR):
            if not (name.startswith('p_') and name.endswith('.json')):
                continue
            cx, cz = [int(v) for v in name[2:-5].split('_')]
            o = json.load(open(os.path.join(PKG_DIR, name)))
            self.ensure(cx, cz).update({c: o[c] for c in CATS if o.get(c)})

    def put(self, cat, feature):
        """feature = dict with short keys (see docs), 'p' in GAME METRES [[x, z], ...] or flat [x, z, ...]. The feature goes to the chunk of its FIRST point;
        coordinates become local (chunk north-west corner = 0, 0), 0.1 m, and are NOT clipped (a feature may run past 0..500)."""
        assert cat in CATS, cat
        p = feature['p']
        if p and isinstance(p[0], (list, tuple)):
            p = [v for pt in p for v in pt]
        cx, cz = chunk_of(p[0], p[1])
        ox, oz = cx * CHUNK, cz * CHUNK
        f = dict(feature)
        f['p'] = [round(v - (ox if i % 2 == 0 else oz), 1) for i, v in enumerate(p)]
        self.ensure(cx, cz).setdefault(cat, []).append(f)

    def write(self, chunks):
        os.makedirs(PKG_DIR, exist_ok=True)
        allc = sorted(set(chunks) | set(self.chunks))
        index = []
        for cx, cz in allc:
            cats = self.chunks.get((cx, cz), {})
            o = {'v': VERSION, 'cx': cx, 'cz': cz}
            for c in CATS:
                if cats.get(c):
                    o[c] = cats[c]
            err = validate_chunk(o, cx, cz)
            if err:
                raise SystemExit('chunk %d,%d invalid: %s' % (cx, cz, err))
            with open(os.path.join(PKG_DIR, 'p_%d_%d.json' % (cx, cz)), 'w') as fh:
                json.dump(o, fh, separators=(',', ':'))
            index.append([cx, cz] + [len(o.get(c, [])) for c in CATS])
        with open(os.path.join(DATA, 'pkg_index.json'), 'w') as fh:
            json.dump({'v': VERSION, 'chunk': CHUNK, 'cats': ','.join(CATS), 'chunks': index}, fh, separators=(',', ':'))
        return len(index)


def cmd_init():
    pk = Package()
    pk.read_existing()
    n = pk.write(union_chunks())
    print('manifest + %d chunk files in %s (existing data kept)' % (n, PKG_DIR))


def cmd_validate():
    bad = 0
    total = 0
    for name in sorted(os.listdir(PKG_DIR)):
        if not (name.startswith('p_') and name.endswith('.json')):
            continue
        cx, cz = [int(v) for v in name[2:-5].split('_')]
        err = validate_chunk(json.load(open(os.path.join(PKG_DIR, name))), cx, cz)
        total += 1
        if err:
            bad += 1
            print('BAD', name, err)
    idx = json.load(open(os.path.join(DATA, 'pkg_index.json')))
    missing = [c for c in idx['chunks'] if not os.path.exists(os.path.join(PKG_DIR, 'p_%d_%d.json' % (c[0], c[1])))]
    print('%d chunk files, %d bad, %d listed in the manifest but missing' % (total, bad, len(missing)))
    sys.exit(1 if bad or missing else 0)


def cmd_selftest():
    pk = Package()
    pk.put('r', {'k': 0, 'p': [[10.04, -193000.0], [300, -192990]], 'w': 14, 'h': 1.8, 'e': 1})
    pk.put('b', {'k': 1, 'p': [[520, -192900], [530, -192900], [530, -192890], [520, -192890]], 'f': 2, 'pl': 0, 'e': 1})
    pk.put('t', {'k': 0, 'p': [[5, -192995]], 'h': 9, 'e': 1})
    pk.put('w', {'k': 2, 'p': [[-3000, -192000], [-2990, -192000], [-2990, -191990]], 'd': 2.5, 'bh': 0.4, 'e': 1})
    pk.put('f', {'k': 0, 'p': [[0, -192400], [100, -192400], [100, -192300]], 'e': 1})
    for (cx, cz), cats in sorted(pk.chunks.items()):
        o = {'v': VERSION, 'cx': cx, 'cz': cz, **cats}
        err = validate_chunk(o, cx, cz)
        assert err is None, (cx, cz, err)
        print('chunk', cx, cz, {c: len(v) for c, v in cats.items()}, 'local first points', [v[0]['p'][:2] for v in cats.values()])
    bad = {'v': VERSION, 'cx': 0, 'cz': 0, 'r': [{'k': 9, 'p': [0, 0, 1, 1]}]}
    assert validate_chunk(bad, 0, 0) is not None
    assert validate_chunk({'v': 2, 'cx': 0, 'cz': 0}, 0, 0) is not None
    print('selftest OK (good chunks pass, bad k / wrong version rejected)')


if __name__ == '__main__':
    {'init': cmd_init, 'validate': cmd_validate, 'selftest': cmd_selftest}.get(sys.argv[1] if len(sys.argv) > 1 else '', lambda: print(__doc__))()
