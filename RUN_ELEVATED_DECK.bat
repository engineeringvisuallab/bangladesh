@echo off
REM RC-3b: bake ALL type 0 elevated decks (Dhaka, Mawa-Bhanga, Dhaka-Mawa, Bahaddarhat, Dewanhat + ramps) AND all type 1 flyovers (step 5) AND type 2 viaducts (step 6, about 2 minutes) into one file. Needs python + numpy + scipy + pillow.
python tools\preprocess\make_elevated_deck.py selftest
REM 1) repair profile dips at the chain ends (safe to run twice), 2) bake, 3) check
python tools\preprocess\make_elevated_deck.py fixprof game\public\data --type 0
python tools\preprocess\make_elevated_deck.py run game\public\data --type 0,1,2 --name ''
python tools\preprocess\make_elevated_deck.py check game\public\data
pause
