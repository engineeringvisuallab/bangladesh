#!/usr/bin/env python3
"""
RAILWAYS + STATIONS from the HOT/OSM railways GeoJSON (hotosm_bgd_railways_osm_geojson.zip -> railways.geojson). Offline tool -> small json in game metres.

  python3 tools/preprocess/make_bd_railways.py <railways.geojson> <bd_meta.json> <out json> [gauge_rules.json] [tolerance_m]
  e.g. python3 tools/preprocess/make_bd_railways.py data/railways/railways.geojson game/public/data/bd_meta.json game/public/data/bd_railways.json data/railways/gauge_rules.json 1.5

Same projection and origin as the roads (game x = E - e0, game z = n0 - N, UTM 46N, see make_bd_admin.to_utm46).
Output: {"gauges": [{"name","mm","tracks"}], "names": [...], "lines": [{"g": gauge index, "e": 1 if the gauge is only ESTIMATED, "v": -1 tunnel / 0 ground / 1+ elevated (OSM layer), "n": name idx or -1, "p": [x0, z0, dx1, dz1, ...]}],
         "stations": [{"x","z","n": name idx or -1, "w","d": footprint size m (0 = point only), "a": 1 if it was a polygon}]}

GAUGE: the OSM export has NO gauge / tracks / electrified / bridge tags (all empty), so the gauge is NOT in the data. It is ESTIMATED from gauge_rules.json
(keywords in the line name, then a longitude split: west of the Jamuna = broad, east = metre). Every estimated line carries "e": 1. Edit gauge_rules.json to correct it.
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_bd_admin import to_utm46
from make_bd_roads_osm import rdp

GAUGES = [{'name': 'Metre gauge', 'mm': 1000, 'tracks': 1}, {'name': 'Broad gauge', 'mm': 1676, 'tracks': 1}, {'name': 'Dual gauge', 'mm': 1676, 'tracks': 2}]
DEFAULT_RULES = {
    'westOfLon': 89.78,        # lines west of this longitude (the Jamuna) are broad gauge, east of it metre gauge, unless a keyword says otherwise
    'keywords': {              # lower-case part of the line name -> 0 metre, 1 broad, 2 dual (checked in order, first match wins)
        'পদ্মা সেতু': 2, 'padma': 2, 'kamalapur-tongi': 2, 'কমলাপুর-টঙ্গী': 2, 'dhaka tangail': 2, 'joydebpur': 2,
        'narrow gauge': 0, 'chittagong': 0, 'dohazari': 0, 'cox': 0, 'sylhet': 0, 'kulaura': 0, 'akhaura': 0, 'laksam': 0, 'chandpur': 0,
    },
}

def poly_info(coords):
    ring = np.array(coords[0]); e, n = to_utm46(ring[:, 0], ring[:, 1])
    return float(e.mean()), float(n.mean()), float(e.max() - e.min()), float(n.max() - n.min())

def main():
    gj, meta, out = sys.argv[1:4]
    rules = DEFAULT_RULES
    if len(sys.argv) > 4 and os.path.exists(sys.argv[4]): rules = json.load(open(sys.argv[4]))
    tol = float(sys.argv[5]) if len(sys.argv) > 5 else 1.5
    e0, n0 = json.load(open(meta))['originUtm46N']
    feats = json.load(open(gj))['features']
    names, nidx = [], {}
    def nm(p):
        s = p.get('name_en') or p.get('name_latin') or p.get('name')
        if not s: return -1
        if s not in nidx: nidx[s] = len(names); names.append(s)
        return nidx[s]
    lines, stations, est = [], [], 0
    for f in feats:
        p, g = f['properties'], f['geometry']
        if p.get('railway') == 'rail' and g['type'] == 'LineString':
            a = np.array(g['coordinates'])[:, :2]
            if len(a) < 2: continue
            e, n = to_utm46(a[:, 0], a[:, 1]); xy = np.stack([e - e0, n0 - n], 1)
            xy = xy[rdp(xy, tol)]
            if len(xy) < 2: continue
            low = ' '.join(str(p.get(k) or '') for k in ('name', 'name_en', 'name_latin')).lower()
            gi = None
            for k, v in rules['keywords'].items():
                if k.lower() in low: gi = v; break
            if gi is None: gi = 1 if float(a[:, 0].mean()) < rules['westOfLon'] else 0
            try: layer = int(p.get('layer') or 0)
            except ValueError: layer = 0
            q = np.round(xy, 1); d = np.round(np.diff(q, axis=0), 1)
            lines.append({'g': gi, 'e': 1, 'v': max(-1, min(3, layer)), 'n': nm(p), 'p': [float(q[0, 0]), float(q[0, 1])] + [float(v) for v in d.ravel()]}); est += 1
        elif p.get('railway') == 'station':
            if g['type'] == 'Point':
                e, n = to_utm46(np.array([g['coordinates'][0]]), np.array([g['coordinates'][1]])); x, z, w, dd, ar = float(e[0]) - e0, n0 - float(n[0]), 0, 0, 0
            elif g['type'] == 'Polygon':
                ce, cn, w, dd = poly_info(g['coordinates']); x, z, ar = ce - e0, n0 - cn, 1
            else:
                ce, cn, w, dd = poly_info(g['coordinates'][0]); x, z, ar = ce - e0, n0 - cn, 1
            stations.append({'x': round(x, 1), 'z': round(z, 1), 'n': nm(p), 'w': round(w), 'd': round(dd), 'a': ar})
    json.dump({'gauges': GAUGES, 'names': names, 'lines': lines, 'stations': stations}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
    cnt = [sum(1 for l in lines if l['g'] == i) for i in range(3)]
    print(f'{len(lines)} rail lines (metre {cnt[0]}, broad {cnt[1]}, dual {cnt[2]}), {len(stations)} stations, {os.path.getsize(out) // 1024} KB -> {out}')

if __name__ == '__main__': main()
