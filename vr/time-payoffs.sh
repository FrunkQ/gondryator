#!/bin/bash
# The rain, the atom and the cracked sky at full size against the stand-in headset, on the real card: DIST=dist-rain time-payoffs.sh
cd "$(dirname "$0")"; export XR_RUNTIME_JSON="$(cygpath -w "$PWD/mock/mock.json")" EYES=shots/eyes-test.json DETAIL=shots/detail-test.json MOCK_SIZE=3036 MOCK_HZ=90
go() { timeout 90 node --max-semi-space-size=2 ${DIST:-dist}/app.mjs --test "$@" 2>&1 | cut -c1-400 | grep "frames a second\|Rain\|Built\|Dawn\|rror"; }
go --from 68 --run 48; PAY=atom go --from 202 --run 35; PAY=crack go --from 76 --run 40
