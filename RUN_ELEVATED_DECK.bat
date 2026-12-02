@echo off
REM RC-3b: bake the elevated deck (Dhaka Elevated Expressway + its ramps). Needs python + numpy + scipy.
python tools\preprocess\make_elevated_deck.py selftest
REM 1) repair profile dips at the chain ends (safe to run twice), 2) bake, 3) check
python tools\preprocess\make_elevated_deck.py fixprof game\public\data
python tools\preprocess\make_elevated_deck.py run game\public\data --type 0
python tools\preprocess\make_elevated_deck.py check game\public\data
pause
