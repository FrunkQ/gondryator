#!/bin/bash
# The whole headset path against the stand-in headset (mock/): try-mock.sh light | full
cd "$(dirname "$0")"; export XR_RUNTIME_JSON="$(cygpath -w "$PWD/mock/mock.json")"; mkdir -p shots
export EYES=shots/eyes-test.json # (not your own answers)
go() { timeout 110 node --max-semi-space-size=2 ${DIST:-dist}/app.mjs --test "$@" 2>&1 | cut -c1-500; echo "left with ${PIPESTATUS[0]}"; }
if [ "$1" = light ]; then
  export MOCK_SIZE=640 MOCK_HZ=30
  MOCK_PRESS=4 MOCK_SHOT="$(cygpath -w "$PWD/shots/headset.bmp")" MOCK_SHOT_AT=300 go --run 26
  # Choosing: the head still, the eyes on the song to the right, lost for half a second every four (a slow blink).
  MOCK_STILL=1 MOCK_STARE=-0.47,0 MOCK_BLINK=0.5 timeout 60 node --max-semi-space-size=2 ${DIST:-dist}/app.mjs --run 24 2>&1 | cut -c1-300
else
  # The whole song, then the two dearest scenes held on by themselves.
  go --run 82 --trace
  go --run 27 --trace --elements 0,5,20,49
  go --run 27 --trace --elements 9,33
  go --run 24 --trace --solo flame
  go --run 24 --trace --solo appointment
  # And as the real headset asked for it: bigger, at 90 Hz.
  MOCK_SIZE=3036 MOCK_HZ=90 go --run 60 --trace
  timeout 100 node --max-semi-space-size=2 ${DIST:-dist}/app.mjs --bench --size 2000 2>&1 | tail -15
fi
