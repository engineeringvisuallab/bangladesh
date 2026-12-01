Put the data here (step B1 in PROJECT_STEPS.md):
- shapefile/ : Bangladesh boundary, road network, river / water-body layers (.shp .shx .dbf .prj together, plus .cpg if present)
- elevation/ : DEM / GeoTIFF / heightmap (with its georeferencing), or terrain images with their geographic extent

Do not commit files over 100 MB (GitHub refuses them): `union.shp` (124 MB) stays outside the repo; the game only needs the small
generated json files in `game/public/data/` (see PROJECT_STEPS.md, step 2c-ADMIN).
