@echo off
REM RC-3b: bake the elevated deck (Dhaka Elevated Expressway). Needs python + numpy + scipy.
python tools\preprocess\make_elevated_deck.py selftest
python tools\preprocess\make_elevated_deck.py run game\public\data --type 0
pause
