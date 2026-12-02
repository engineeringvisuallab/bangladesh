@echo off
REM RD-2: remake the road heights for the WHOLE country after you change a number in game\public\data\road_design.json
REM needs Python 3 with:  pip install numpy scipy pillow pyproj
cd /d "%~dp0"
python tools\preprocess\make_road_zones.py game\public\data
python tools\preprocess\make_road_profiles.py all game\public\data --block 4 --force
python tools\preprocess\make_road_profiles.py selftest game\public\data
pause
