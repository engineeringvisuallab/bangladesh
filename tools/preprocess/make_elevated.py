#!/usr/bin/env python3
"""RC-3a ELEVATED ROAD LIST: which road lines are a flyover / expressway / viaduct that must go UP (bridge flag in OSM), which stay on the ground.

  python3 tools/preprocess/make_elevated.py game/public/data

Reads roads/r_*.json (smooth tiles, RC-1), bd_a.png (river mask, G channel), writes roads/elevated.json + elevated_report.md next to it.
Rules (user: "expressway on the ground stays on the ground, only the elevated parts go up"):
  * only lines with the OSM bridge flag (b = 1) can be elevated; an expressway / flyover road WITHOUT the flag stays at ground level
  * b lines that touch end to end (same road) form one STRUCTURE (a chain, across tile edges)
  * structure mostly over the big river mask (> 30 % of its vertices)  -> river bridge, left to the automatic bridge (not listed)
  * name has elevated / elevatedway, or expressway with a structure >= 400 m (shorter = small bridge on a ground expressway) -> type 0 'expressway'; flyover / overpass / interchange / loop -> type 2 'flyover'
  * unnamed or other, motorway..secondary and chain >= 200 m, or any road and chain >= 500 m -> type 3 'viaduct'
  * everything else (short culvert / small canal bridge) stays on the ground
Output: {"v":1,"types":["expressway","flyover","viaduct"],"s":[{"n":name,"t":type,"hw":highway,"m":length m,"c":[x,z]}], "tiles":{"ix_iz":[[lineIdx, structureIdx], ...]}}
"""
import json, os, re, sys, collections
import numpy as np
from PIL import Image

def main():
    data = sys.argv[1]; rd = os.path.join(data, 'roads')
    meta = json.load(open(os.path.join(data, 'bd_meta.json'))); river = np.array(Image.open(os.path.join(data, 'bd_a.png')))[:, :, 1] > 127
    idx = json.load(open(os.path.join(rd, 'index.json'))); HW = idx['highway']
    recs = []   # tile, k, hw, len, name, nvert, nriver, first, last
    for t in idx['tiles']:
        d = json.load(open(os.path.join(rd, f'r_{t}.json'))); nm = d['names']
        for k, L in enumerate(d['lines']):
            if not L.get('b'): continue
            a = np.array(L['p'], float); xy = np.stack([np.cumsum(a[0::2]), np.cumsum(a[1::2])], 1)
            ln = float(np.hypot(*np.diff(xy, axis=0).T).sum())
            c = ((xy[:, 0] - meta['x0']) / meta['cell']).astype(int); r = ((xy[:, 1] - meta['z0']) / meta['cell']).astype(int)
            ok = (c >= 0) & (c < river.shape[1]) & (r >= 0) & (r < river.shape[0])
            nr = int(river[r[ok], c[ok]].sum()) if ok.any() else 0
            name = nm[L['n']] if L.get('n') is not None and 0 <= L['n'] < len(nm) else ''
            key = lambda p: (round(p[0], 1), round(p[1], 1))
            recs.append((t, k, HW[L['h']], ln, name, len(xy), nr, key(xy[0]), key(xy[-1]), xy.mean(0)))
    par = list(range(len(recs)))
    def find(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    ends = collections.defaultdict(list)
    for i, r in enumerate(recs): ends[r[7]].append(i); ends[r[8]].append(i)
    for lst in ends.values():
        for j in lst[1:]:
            a, b = find(lst[0]), find(j)
            if a != b: par[a] = b
    groups = collections.defaultdict(list)
    for i in range(len(recs)): groups[find(i)].append(i)
    S = []; tiles = collections.defaultdict(list); dropped = collections.Counter()
    for g in groups.values():
        L = sum(recs[i][3] for i in g); nv = sum(recs[i][5] for i in g); nr = sum(recs[i][6] for i in g)
        if nv and nr / nv > 0.3: dropped['river'] += 1; continue
        names = collections.Counter(recs[i][4] for i in g if recs[i][4]); name = names.most_common(1)[0][0] if names else ''
        allnames = ' '.join(names)
        order = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'road']
        hw = min((recs[i][2] for i in g), key=lambda h: order.index(h) if h in order else 99)
        major = hw in order[:4]
        if re.search(r'(?i)elevated', allnames) or (re.search(r'(?i)expressway', allnames) and L >= 400): t = 0
        elif re.search(r'(?i)flyover|overpass|interchange|loop', allnames): t = 1
        elif (major and L >= 200) or L >= 500: t = 2
        else: dropped['short'] += 1; continue
        c = np.mean([recs[i][9] for i in g], 0)
        si = len(S); S.append({'n': name, 't': t, 'hw': hw, 'm': round(L), 'c': [round(float(c[0])), round(float(c[1]))]})
        for i in g: tiles[recs[i][0]].append([recs[i][1], si])
    json.dump({'v': 1, 'types': ['expressway', 'flyover', 'viaduct'], 's': S, 'tiles': tiles}, open(os.path.join(rd, 'elevated.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    tot = collections.Counter(); cnt = collections.Counter()
    for s in S: tot[s['t']] += s['m'] / 1000; cnt[s['t']] += 1
    rep = ['# RC-3a elevated list (auto)\n', f"structures {len(S)}, dropped as river bridge {dropped['river']}, as short {dropped['short']}\n"]
    for t, nm in enumerate(['expressway', 'flyover', 'viaduct']): rep.append(f'- {nm}: {cnt[t]} structures, {tot[t]:.1f} km')
    byname = collections.defaultdict(lambda: [0, 0.0])
    for s in S: byname[(s['t'], s['n'] or '(no name)')][0] += 1; byname[(s['t'], s['n'] or '(no name)')][1] += s['m'] / 1000
    rep.append('\n## by name (type, name, pieces, km)')
    for (t, n), (c, km) in sorted(byname.items(), key=lambda x: (x[0][0], -x[1][1])): rep.append(f"- {['expressway','flyover','viaduct'][t]} | {n} | {c} | {km:.1f} km")
    open(os.path.join(rd, 'elevated_report.md'), 'w', encoding='utf-8').write('\n'.join(rep))
    print('\n'.join(rep[:6])); print('...see elevated_report.md')

if __name__ == '__main__': main()
