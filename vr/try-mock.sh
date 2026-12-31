#!/bin/bash
# The whole headset path against the stand-in headset (mock/): try-mock.sh light | full
cd "$(dirname "$0")"; export XR_RUNTIME_JSON="$(cygpath -w "$PWD/mock/mock.json")"; mkdir -p shots
go() { timeout 90 node --max-semi-space-size=2 dist/app.mjs "$@" 2>&1 | cut -c1-500; echo "left with ${PIPESTATUS[0]}"; }
if [ "$1" = light ]; then
  export MOCK_SIZE=640 MOCK_HZ=30
  MOCK_PRESS=4 MOCK_SHOT="$(cygpath -w "$PWD/shots/headset.bmp")" MOCK_SHOT_AT=300 go --run 26
else
  go --run 40 --from 20 --trace
  timeout 100 node --max-semi-space-size=2 dist/app.mjs --bench --size 2000 2>&1 | tail -15
fi
