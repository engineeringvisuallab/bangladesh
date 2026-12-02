@echo off
REM RC-1: smooth roads from the raw tiles, then remake heights + widths (about 15 minutes)
cd /d "%~dp0"
python tools\preprocess\make_road_smooth.py data\roads_raw game\public\data\roads game\public\data\road_smooth.json
python tools\preprocess\make_road_profiles.py all game\public\data --block 4 --force
python tools\preprocess\make_road_widths.py run game\public\data
pause
