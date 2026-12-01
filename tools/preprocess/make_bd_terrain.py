#!/usr/bin/env python3
"""
Bangladesh terrain rasters (Step 1). Offline tool: shapefiles -> 2 PNGs + meta json for the game.

  python3 tools/preprocess/make_bd_terrain.py <BD_Map folder> <KWASA folder> <out folder>
  (pip install pyshp pyproj shapely scipy numpy pillow)

Game coordinates: x east, z south, metres. Origin (0,0) = centre of the Khulna ROW layer, projected in UTM 46N (all data is converted to it).
Raster cell = 250 m, north-up.

bd_a.png  R = land coverage (division polygons)   G = river / water coverage (Major_River, all polygons)
          B = playable signed distance (128 = edge, 20 m per step, > 128 inside the playable area)
bd_b.png  R = hill height, 5 m per step (APPROXIMATE zones, no elevation data yet)
          G = signed distance to the coast (128 = coast, 100 m per step, > 128 = sea side)
          B = 255 where foreign land (outside Bangladesh, shown as plain ground, walled off)
"""
import json, os, sys
import numpy as np
import shapefile
from shapely.geometry import shape, Polygon
from shapely.ops import unary_union
import shapely
from pyproj import Transformer
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

bd_dir, kw_dir, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)
CELL = 250.0
SS = 4  # supersampling for coverage
E_MIN, E_MAX, N_MIN, N_MAX = -20000.0, 485000.0, 2272000.0, 2972000.0
cols, rows = int(np.ceil((E_MAX - E_MIN) / CELL)), int(np.ceil((N_MAX - N_MIN) / CELL))
N_TOP = N_MAX

def read_geoms(path):
    return [shape(s.__geo_interface__).buffer(0) for s in shapefile.Reader(path).shapes()]

div = unary_union(read_geoms(os.path.join(bd_dir, 'Division_Boundary')))
riv = unary_union(read_geoms(os.path.join(bd_dir, 'Major_River')))
border_lines = [shape(s.__geo_interface__) for s in shapefile.Reader(os.path.join(bd_dir, 'International_Boundary')).shapes()]

# ---- Khulna origin (KWASA is UTM 45N -> 46N)
t45to46 = Transformer.from_crs(32645, 32646, always_xy=True)
row_geoms = read_geoms(os.path.join(kw_dir, 'ROW'))
rc = unary_union(row_geoms).centroid
E0, N0 = t45to46.transform(rc.x, rc.y)
print('origin UTM46N', E0, N0)

def to_px(x, y, k=SS):
    return ((x - E_MIN) / CELL * k, (N_TOP - y) / CELL * k)

def raster_polys(geom, k=SS):
    img = Image.new('L', (cols * k, rows * k), 0)
    d = ImageDraw.Draw(img)
    for poly in getattr(geom, 'geoms', [geom]):
        if poly.is_empty or poly.geom_type != 'Polygon':
            continue
        d.polygon([to_px(x, y, k) for x, y in poly.exterior.coords], fill=255)
        for ring in poly.interiors:
            d.polygon([to_px(x, y, k) for x, y in ring.coords], fill=0)
    if k > 1:
        img = img.reduce(k)
    return np.asarray(img, dtype=np.uint8)

print('rasterising land / rivers...')
land = raster_polys(div)
river = raster_polys(riv)
print('rasterising border...')
bimg = Image.new('L', (cols, rows), 0)
bd = ImageDraw.Draw(bimg)
for ln in border_lines:
    for part in getattr(ln, 'geoms', [ln]):
        bd.line([to_px(x, y, 1) for x, y in part.coords], fill=255, width=3)
border = np.asarray(bimg) > 0

L = land > 127
outside = ~L
dist_land_out = ndi.distance_transform_edt(outside) * CELL      # outside -> distance to land
dist_land_in = ndi.distance_transform_edt(L) * CELL             # inside  -> distance to coast
dist_border = ndi.distance_transform_edt(~border) * CELL
foreign = outside & (dist_border <= dist_land_out + 1000.0)
sea_band = outside & ~foreign & (dist_land_out <= 12000.0)
playable = L | sea_band
sdf = ndi.distance_transform_edt(playable) * CELL - ndi.distance_transform_edt(~playable) * CELL
signed_coast = np.where(L, -dist_land_in, dist_land_out)

# ---- approximate hills (NO elevation data: zones from general knowledge, clearly approximate)
print('hills...')
tr = Transformer.from_crs(32646, 4326, always_xy=True)
ee = E_MIN + (np.arange(cols) + 0.5) * CELL
nn = N_TOP - (np.arange(rows) + 0.5) * CELL
EE, NN = np.meshgrid(ee, nn)
LON, LAT = tr.transform(EE.ravel(), NN.ravel())
LON = LON.reshape(rows, cols); LAT = LAT.reshape(rows, cols)

rng = np.random.default_rng(20261201)
def fbm(shape_rc, wavelengths, aniso_z=2.0):
    out = np.zeros(shape_rc, dtype=np.float32); amp = 1.0; tot = 0.0
    for w in wavelengths:
        gr, gc = int(np.ceil(shape_rc[0] / (w * aniso_z))) + 3, int(np.ceil(shape_rc[1] / w)) + 3
        g = rng.standard_normal((gr, gc)).astype(np.float32)
        z = ndi.zoom(g, (shape_rc[0] / (gr - 3) , shape_rc[1] / (gc - 3)), order=3)
        z = z[:shape_rc[0], :shape_rc[1]]
        if z.shape != shape_rc:
            z = np.pad(z, ((0, shape_rc[0] - z.shape[0]), (0, shape_rc[1] - z.shape[1])), mode='edge')
        out += amp * z; tot += amp; amp *= 0.55
    return out / tot
n = fbm((rows, cols), [40, 20, 10, 5, 2.5])
n = n / (np.abs(n).max() + 1e-6)
ridged = np.clip(1.0 - np.abs(n) * 1.6, 0, 1) ** 1.3
shape_f = 0.12 + 0.88 * ridged

ZONES = [  # name, lon/lat polygon, amplitude function
    ('CHT + Cox hills', [(91.75, 23.75), (92.45, 23.75), (92.75, 21.2), (92.4, 20.7), (92.15, 20.9), (92.0, 21.5), (91.95, 22.2), (91.8, 22.9)],
     lambda lat: np.clip(250 + (23.6 - lat) * 300, 250, 850)),
    ('Sylhet border hills', [(91.6, 25.3), (92.4, 25.3), (92.4, 24.78), (91.6, 24.78)], lambda lat: 160 + 0 * lat),
    ('Sylhet tilas', [(91.55, 24.78), (92.4, 24.78), (92.4, 24.05), (91.7, 24.05)], lambda lat: 45 + 0 * lat),
    ('Chittagong city hills', [(91.7, 22.6), (91.95, 22.6), (91.95, 22.2), (91.7, 22.2)], lambda lat: 70 + 0 * lat),
]
hills = np.zeros((rows, cols), dtype=np.float32)
for name, poly, ampf in ZONES:
    m = shapely.contains_xy(Polygon(poly), LON, LAT).astype(np.float32)
    m = ndi.gaussian_filter(m, 10)
    m = np.clip(m * 1.6 - 0.1, 0, 1)
    hills += ampf(LAT) * m * shape_f
hills *= (1.0 - np.clip(river.astype(np.float32) / 255.0 * 1.5, 0, 1))
hills = ndi.gaussian_filter(hills, 1.0)
print('hill max m', float(hills.max()))

def enc(v, lo_zero, step):
    return np.clip(np.round(lo_zero + v / step), 0, 255).astype(np.uint8)
A = np.dstack([land, river, enc(sdf, 128, 20.0)])
B = np.dstack([np.clip(np.round(hills / 5.0), 0, 255).astype(np.uint8), enc(signed_coast, 128, 100.0), (foreign * 255).astype(np.uint8)])
Image.fromarray(A, 'RGB').save(os.path.join(out_dir, 'bd_a.png'), optimize=True)
Image.fromarray(B, 'RGB').save(os.path.join(out_dir, 'bd_b.png'), optimize=True)

meta = {
    'version': 1, 'cell': CELL, 'cols': cols, 'rows': rows,
    'x0': E_MIN - E0, 'z0': -(N_TOP - N0),   # game coordinates of the raster's top-left corner
    'originUtm46N': [E0, N0], 'hillStepM': 5, 'sdfStepM': 20, 'coastStepM': 100,
    'note': 'Hill zones are approximate (no DEM). Rivers from Major_River only.',
}
json.dump(meta, open(os.path.join(out_dir, 'bd_meta.json'), 'w'), indent=1)

# Khulna ROW polygons in game metres (for the Khulna step)
rows_out = []
for g in row_geoms:
    for poly in getattr(g, 'geoms', [g]):
        pts = [t45to46.transform(x, y) for x, y in poly.exterior.coords]
        rows_out.append([[round(e - E0, 2), round(-(n_ - N0), 2)] for e, n_ in pts])
json.dump(rows_out, open(os.path.join(out_dir, 'khulna_row.json'), 'w'))

# preview
pv = np.zeros((rows, cols, 3), dtype=np.uint8)
pv[:] = (40, 80, 130)                       # sea
pv[foreign] = (150, 150, 140)
pv[L] = (90, 140, 70)
pv[river > 127] = (60, 110, 200)
hh = np.clip(hills / 900.0, 0, 1)
pv = (pv * (1 - 0.6 * hh[..., None]) + np.array([150, 110, 70]) * 0.6 * hh[..., None]).astype(np.uint8)
kx, kz = int((0 - meta['x0']) / CELL), int((0 - meta['z0']) / CELL)
pv[max(0, kz - 3):kz + 4, max(0, kx - 3):kx + 4] = (255, 0, 0)
Image.fromarray(pv).reduce(3).save(os.path.join(out_dir, 'bd_preview.png'))
print('done', cols, rows, 'khulna px', kx, kz)
